// Package app is the Formsette server.
package app

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"io/fs"
	"log"
	"net"
	"net/http"
	"path"
	"slices"
	"strings"
	"sync"
	"time"
)

type Config struct {
	DBPath     string
	BaseURL    string // public origin, used in mailed links
	SMTPAddr   string // host:port, empty keeps mail queued
	SMTPUser   string
	SMTPPass   string
	SMTPFrom   string
	OIDCIssuer string
	OIDCClient string
	OIDCSecret string
	TrustProxy bool // read client IP from X-Forwarded-For
	// AllowPrivateHooks lets webhooks reach private addresses (tests, LAN receivers).
	AllowPrivateHooks bool
}

type Server struct {
	cfg  Config
	db   *DB
	key  []byte // signs registrant links and tickets
	web  fs.FS
	lim  limiter
	kick chan struct{} // wakes the outbox worker
	oidc oidcState
}

func New(cfg Config, web fs.FS) (*Server, error) {
	db, err := openDB(cfg.DBPath)
	if err != nil {
		return nil, err
	}
	s := &Server{cfg: cfg, db: db, web: web, kick: make(chan struct{}, 1)}
	s.cfg.BaseURL = strings.TrimRight(cfg.BaseURL, "/")
	if s.key, err = s.loadKey(); err != nil {
		return nil, err
	}
	return s, nil
}

func (s *Server) Close() { s.db.Close() }

// Run drains the outbox and applies retention until ctx ends.
func (s *Server) Run(ctx context.Context) {
	tick := time.NewTicker(2 * time.Second)
	defer tick.Stop()
	var swept time.Time
	for {
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		case <-s.kick:
		}
		s.drainOutbox(ctx)
		if time.Since(swept) > time.Hour {
			if err := s.sweep(ctx); err != nil {
				log.Printf("sweep: %v", err)
			}
			swept = time.Now()
		}
	}
}

func (s *Server) wake() {
	select {
	case s.kick <- struct{}{}:
	default:
	}
}

// Ctx is one request after authentication and tenancy checks.
type Ctx struct {
	W     http.ResponseWriter
	R     *http.Request
	S     *Server
	User  *User
	OrgID string
	Role  string
	Event *Event
}

type apiError struct {
	Code   int
	Msg    string
	Fields map[string]string
}

func (e *apiError) Error() string { return e.Msg }

func fail(code int, msg string) error { return &apiError{Code: code, Msg: msg} }

var errNotFound = fail(404, "Not found")

// raw tells the dispatcher the handler already wrote the response.
type rawResponse struct{}

var raw = rawResponse{}

type handler func(*Ctx) (any, error)

type perm int

const (
	pPublic  perm = iota // no session
	pUser                // any signed-in user
	pMember              // any role in the org
	pRead                // read responses
	pEdit                // events, forms, decisions, messages, export
	pCheckin             // door
	pManage              // members, webhooks, audit
)

var allowed = map[perm][]string{
	pMember:  {"owner", "admin", "organizer", "reviewer", "volunteer"},
	pRead:    {"owner", "admin", "organizer", "reviewer"},
	pEdit:    {"owner", "admin", "organizer"},
	pCheckin: {"owner", "admin", "organizer", "volunteer"},
	pManage:  {"owner", "admin"},
}

type route struct {
	Pattern string
	Perm    perm
	H       handler
}

func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	for _, rt := range s.routes() {
		mux.HandleFunc(rt.Pattern, s.dispatch(rt))
	}
	mux.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) { writeErr(w, errNotFound) })
	mux.HandleFunc("/", s.static)
	cop := http.NewCrossOriginProtection()
	return secureHeaders(cop.Handler(mux))
}

func secureHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("X-Frame-Options", "DENY")
		h.Set("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'")
		next.ServeHTTP(w, r)
	})
}

func (s *Server) dispatch(rt route) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		r.Body = http.MaxBytesReader(w, r.Body, 8<<20)
		w.Header().Set("Cache-Control", "no-store")
		c := &Ctx{W: w, R: r, S: s}
		out, err := func() (any, error) {
			if err := s.authorize(c, rt.Perm); err != nil {
				return nil, err
			}
			return rt.H(c)
		}()
		if err != nil {
			writeErr(w, err)
			return
		}
		if out == raw {
			return
		}
		if out == nil {
			out = map[string]bool{"ok": true}
		}
		writeJSON(w, 200, out)
	}
}

// authorize is the only place tenancy is decided. Outsiders get 404 so ids cannot be probed.
func (s *Server) authorize(c *Ctx, p perm) error {
	if p == pPublic {
		return nil
	}
	orgID := c.R.PathValue("org")
	u, tokenOrg, err := s.currentUser(c.R)
	if err != nil {
		return err
	}
	if u == nil {
		return fail(401, "Sign in first")
	}
	c.User = u
	// An API token is bound to one organization.
	if tokenOrg != "" && tokenOrg != orgID {
		return errNotFound
	}
	if p == pUser {
		return nil
	}
	err = s.db.R.QueryRow("SELECT role FROM members WHERE org_id=? AND user_id=?", orgID, u.ID).Scan(&c.Role)
	if errors.Is(err, sql.ErrNoRows) {
		return errNotFound
	} else if err != nil {
		return err
	}
	c.OrgID = orgID
	if !slices.Contains(allowed[p], c.Role) {
		return fail(403, "Your role does not allow this")
	}
	if eid := c.R.PathValue("event"); eid != "" {
		ev, err := s.loadEvent("id=? AND org_id=?", eid, orgID)
		if err != nil {
			return err
		}
		ok, err := s.eventInScope(orgID, u.ID, c.Role, ev.ID)
		if err != nil {
			return err
		}
		if !ok {
			return errNotFound
		}
		c.Event = ev
	}
	return nil
}

// eventInScope limits reviewers and volunteers to their listed events, if any are listed.
func (s *Server) eventInScope(orgID, userID, role, eventID string) (bool, error) {
	if role != "reviewer" && role != "volunteer" {
		return true, nil
	}
	var total, match int
	err := s.db.R.QueryRow("SELECT count(*), count(CASE WHEN event_id=? THEN 1 END) FROM member_events WHERE org_id=? AND user_id=?", eventID, orgID, userID).Scan(&total, &match)
	return total == 0 || match > 0, err
}

func (c *Ctx) audit(q execer, action, target, detail string) error {
	actor := "system"
	if c.User != nil {
		actor = c.User.Email
	}
	_, err := q.Exec("INSERT INTO audit(org_id,actor,action,target,detail,at) VALUES(?,?,?,?,?,?)", c.OrgID, actor, action, target, detail, now())
	return err
}

type execer interface {
	Exec(string, ...any) (sql.Result, error)
}

func (c *Ctx) decode(v any) error {
	if ct := c.R.Header.Get("Content-Type"); !strings.HasPrefix(ct, "application/json") {
		return fail(415, "Send application/json")
	}
	d := json.NewDecoder(c.R.Body)
	d.DisallowUnknownFields()
	if err := d.Decode(v); err != nil {
		return fail(400, "Invalid request body: "+err.Error())
	}
	return nil
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	json.NewEncoder(w).Encode(v)
}

func writeErr(w http.ResponseWriter, err error) {
	var ae *apiError
	var tooBig *http.MaxBytesError
	switch {
	case errors.As(err, &ae):
	case errors.As(err, &tooBig):
		ae = &apiError{Code: 413, Msg: "Upload too large"}
	default:
		log.Printf("error: %v", err)
		ae = &apiError{Code: 500, Msg: "Something broke on the server"}
	}
	writeJSON(w, ae.Code, map[string]any{"error": ae.Msg, "fields": ae.Fields})
}

func (s *Server) static(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		http.Error(w, "method not allowed", 405)
		return
	}
	name := strings.TrimPrefix(path.Clean(r.URL.Path), "/")
	if name == "" {
		name = "index.html"
	}
	if st, err := fs.Stat(s.web, name); err != nil || st.IsDir() {
		name = "index.html" // client-side route
	}
	if strings.HasPrefix(name, "assets/") {
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	} else {
		w.Header().Set("Cache-Control", "no-cache")
	}
	http.ServeFileFS(w, r, s.web, name)
}

// limiter is a fixed-window counter. shortcut: per process, fine for one binary.
type limiter struct {
	mu    sync.Mutex
	reset time.Time
	n     map[string]int
}

func (l *limiter) allow(key string, max int) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	if t := time.Now(); t.After(l.reset) {
		l.n, l.reset = map[string]int{}, t.Add(time.Minute)
	}
	l.n[key]++
	return l.n[key] <= max
}

func (s *Server) clientIP(r *http.Request) string {
	if s.cfg.TrustProxy {
		if xf := r.Header.Get("X-Forwarded-For"); xf != "" {
			parts := strings.Split(xf, ",")
			return strings.TrimSpace(parts[len(parts)-1])
		}
	}
	h, _, _ := net.SplitHostPort(r.RemoteAddr)
	return h
}
