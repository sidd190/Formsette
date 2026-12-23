package app

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"net/http"
	"net/mail"
	"runtime"
	"strings"
	"sync"
	"time"

	"github.com/coreos/go-oidc/v3/oidc"
	"golang.org/x/crypto/argon2"
	"golang.org/x/oauth2"
)

type User struct {
	ID            string `json:"id"`
	Email         string `json:"email"`
	Name          string `json:"name"`
	InstanceAdmin bool   `json:"instanceAdmin"`
	HasPassword   bool   `json:"hasPassword"`
}

const sessionCookie = "fs_session"

// argon2 uses 64 MB per hash, so bound how many run at once.
var argonSlots = make(chan struct{}, min(4, runtime.NumCPU()))

func argonKey(pw string, salt []byte) []byte {
	argonSlots <- struct{}{}
	defer func() { <-argonSlots }()
	return argon2.IDKey([]byte(pw), salt, 1, 64*1024, 4, 32)
}

func hashPassword(pw string) string {
	salt := make([]byte, 16)
	rand.Read(salt)
	b := base64.RawStdEncoding
	return fmt.Sprintf("argon2id$%s$%s", b.EncodeToString(salt), b.EncodeToString(argonKey(pw, salt)))
}

func checkPassword(hash, pw string) bool {
	p := strings.Split(hash, "$")
	if len(p) != 3 {
		return false
	}
	salt, err1 := base64.RawStdEncoding.DecodeString(p[1])
	want, err2 := base64.RawStdEncoding.DecodeString(p[2])
	if err1 != nil || err2 != nil {
		return false
	}
	return subtle.ConstantTimeCompare(argonKey(pw, salt), want) == 1
}

var dummyHash = sync.OnceValue(func() string { return hashPassword("no such user") })

func tokenHash(t string) string {
	h := sha256.Sum256([]byte(t))
	return hex.EncodeToString(h[:])
}

func normEmail(e string) (string, error) {
	e = strings.ToLower(strings.TrimSpace(e))
	a, err := mail.ParseAddress(e)
	if err != nil || a.Address != e || len(e) > 200 {
		return "", fail(400, "Enter a valid email address")
	}
	return e, nil
}

const userCols = "id,email,name,instance_admin,password_hash<>''"

func scanUser(row *sql.Row) (*User, error) {
	u := &User{}
	err := row.Scan(&u.ID, &u.Email, &u.Name, &u.InstanceAdmin, &u.HasPassword)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return u, err
}

// currentUser reads the session cookie or an API bearer token (which also names its org).
func (s *Server) currentUser(r *http.Request) (*User, string, error) {
	if tok, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer "); ok {
		var uid, org string
		err := s.db.R.QueryRow("SELECT user_id,org_id FROM api_tokens WHERE token_hash=?", tokenHash(tok)).Scan(&uid, &org)
		if errors.Is(err, sql.ErrNoRows) {
			return nil, "", nil
		} else if err != nil {
			return nil, "", err
		}
		u, err := scanUser(s.db.R.QueryRow("SELECT "+userCols+" FROM users WHERE id=?", uid))
		return u, org, err
	}
	ck, err := r.Cookie(sessionCookie)
	if err != nil {
		return nil, "", nil
	}
	u, err := scanUser(s.db.R.QueryRow("SELECT "+userCols+" FROM users WHERE id=(SELECT user_id FROM sessions WHERE token_hash=? AND expires_at>?)", tokenHash(ck.Value), now()))
	return u, "", err
}

func (s *Server) cookie(name, value string, maxAge int) *http.Cookie {
	return &http.Cookie{Name: name, Value: value, Path: "/", HttpOnly: true, SameSite: http.SameSiteLaxMode, MaxAge: maxAge, Secure: strings.HasPrefix(s.cfg.BaseURL, "https://")}
}

func (s *Server) startSession(w http.ResponseWriter, userID string) error {
	tok := newID()
	const ttl = 30 * 24 * 3600
	if _, err := s.db.W.Exec("INSERT INTO sessions VALUES(?,?,?)", tokenHash(tok), userID, now()+ttl); err != nil {
		return err
	}
	http.SetCookie(w, s.cookie(sessionCookie, tok, ttl))
	return nil
}

// ensureUser returns the id for an email that has been proven, creating the account if needed.
func ensureUser(tx *sql.Tx, email, name string) (string, error) {
	_, err := tx.Exec("INSERT INTO users(id,email,name,created_at) VALUES(?,?,?,?) ON CONFLICT(email) DO NOTHING", newID(), email, name, now())
	if err != nil {
		return "", err
	}
	var id string
	err = tx.QueryRow("SELECT id FROM users WHERE email=?", email).Scan(&id)
	return id, err
}

// LoginLink issues a one-time sign-in URL. Also the operator's recovery path without SMTP.
func (s *Server) LoginLink(email string, admin bool) (string, error) {
	email, err := normEmail(email)
	if err != nil {
		return "", err
	}
	var link string
	err = s.db.Tx(context.Background(), func(tx *sql.Tx) error {
		if _, err := ensureUser(tx, email, ""); err != nil {
			return err
		}
		if admin {
			if _, err := tx.Exec("UPDATE users SET instance_admin=1 WHERE email=?", email); err != nil {
				return err
			}
		}
		link, err = s.newLoginToken(tx, email)
		return err
	})
	return link, err
}

func (s *Server) newLoginToken(q execer, email string) (string, error) {
	tok := newID()
	_, err := q.Exec("INSERT INTO login_tokens VALUES(?,?,?)", tokenHash(tok), email, now()+1800)
	return s.cfg.BaseURL + "/login#" + tok, err
}

func (s *Server) handleMe(c *Ctx) (any, error) {
	u, tokenOrg, err := s.currentUser(c.R)
	if err != nil {
		return nil, err
	}
	out := map[string]any{"user": u, "oidc": s.cfg.OIDCIssuer != "", "mail": s.cfg.SMTPAddr != ""}
	if u != nil {
		out["orgs"], err = rows(s.db.R, "SELECT o.id,o.name,o.slug,m.role FROM orgs o JOIN members m ON m.org_id=o.id WHERE m.user_id=?1 AND ?2 IN ('',o.id) ORDER BY o.name", u.ID, tokenOrg)
		if err != nil {
			return nil, err
		}
	}
	return out, nil
}

// handleRequestLink always answers the same way, so it does not reveal who has an account.
func (s *Server) handleRequestLink(c *Ctx) (any, error) {
	var in struct{ Email string }
	if err := c.decode(&in); err != nil {
		return nil, err
	}
	email, err := normEmail(in.Email)
	if err != nil {
		return nil, err
	}
	if !s.lim.allow("link-ip:"+s.clientIP(c.R), 60) || !s.lim.allow("link:"+email, 3) {
		return nil, fail(429, "Too many requests, try again in a minute")
	}
	err = s.db.Tx(c.R.Context(), func(tx *sql.Tx) error {
		var n int
		if err := tx.QueryRow("SELECT count(*) FROM users WHERE email=?", email).Scan(&n); err != nil || n == 0 {
			return err
		}
		link, err := s.newLoginToken(tx, email)
		if err != nil {
			return err
		}
		return queueMail(tx, mailMsg{To: email, Subject: "Your Formsette sign-in link", Body: "Sign in with this link. It works once and expires in 30 minutes.\n\n" + link})
	})
	if err != nil {
		return nil, err
	}
	s.wake()
	return nil, nil
}

func (s *Server) handleUseLink(c *Ctx) (any, error) {
	var in struct{ Token string }
	if err := c.decode(&in); err != nil {
		return nil, err
	}
	var uid string
	err := s.db.Tx(c.R.Context(), func(tx *sql.Tx) error {
		var email string
		err := tx.QueryRow("DELETE FROM login_tokens WHERE token_hash=? AND expires_at>? RETURNING email", tokenHash(in.Token), now()).Scan(&email)
		if errors.Is(err, sql.ErrNoRows) {
			return fail(400, "That link is used up or expired. Ask for a new one.")
		} else if err != nil {
			return err
		}
		uid, err = ensureUser(tx, email, "")
		return err
	})
	if err != nil {
		return nil, err
	}
	return nil, s.startSession(c.W, uid)
}

func (s *Server) handleLogin(c *Ctx) (any, error) {
	var in struct{ Email, Password string }
	if err := c.decode(&in); err != nil {
		return nil, err
	}
	email, err := normEmail(in.Email)
	if err != nil {
		return nil, err
	}
	if !s.lim.allow("pw-ip:"+s.clientIP(c.R), 60) || !s.lim.allow("pw:"+email, 8) {
		return nil, fail(429, "Too many attempts, wait a minute")
	}
	var id, hash string
	err = s.db.R.QueryRow("SELECT id,password_hash FROM users WHERE email=?", email).Scan(&id, &hash)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}
	if hash == "" {
		checkPassword(dummyHash(), in.Password) // same timing for unknown accounts
		id = ""
	} else if !checkPassword(hash, in.Password) {
		id = ""
	}
	if id == "" {
		return nil, fail(401, "Wrong email or password")
	}
	return nil, s.startSession(c.W, id)
}

func (s *Server) handleLogout(c *Ctx) (any, error) {
	if ck, err := c.R.Cookie(sessionCookie); err == nil {
		if _, err := s.db.W.Exec("DELETE FROM sessions WHERE token_hash=?", tokenHash(ck.Value)); err != nil {
			return nil, err
		}
	}
	http.SetCookie(c.W, s.cookie(sessionCookie, "", -1))
	return nil, nil
}

func (s *Server) handleSetProfile(c *Ctx) (any, error) {
	var in struct{ Name, Password string }
	if err := c.decode(&in); err != nil {
		return nil, err
	}
	if len(in.Name) > 120 {
		return nil, fail(400, "Name is too long")
	}
	// An API token must not be able to take over the account behind it.
	if c.R.Header.Get("Authorization") != "" {
		return nil, fail(403, "Sign in with a browser to change your account")
	}
	if in.Password == "" {
		_, err := s.db.W.Exec("UPDATE users SET name=? WHERE id=?", in.Name, c.User.ID)
		return nil, err
	}
	if len(in.Password) < 10 || len(in.Password) > 200 {
		return nil, fail(400, "Use a password of at least 10 characters")
	}
	hash := hashPassword(in.Password)
	err := s.db.Tx(c.R.Context(), func(tx *sql.Tx) error {
		if _, err := tx.Exec("UPDATE users SET name=?,password_hash=? WHERE id=?", in.Name, hash, c.User.ID); err != nil {
			return err
		}
		_, err := tx.Exec("DELETE FROM sessions WHERE user_id=?", c.User.ID)
		return err
	})
	if err != nil {
		return nil, err
	}
	return nil, s.startSession(c.W, c.User.ID)
}

type oidcState struct {
	mu       sync.Mutex
	provider *oidc.Provider
}

// oidcConfig discovers lazily so an unreachable provider does not stop the server.
func (s *Server) oidcConfig(ctx context.Context) (*oauth2.Config, *oidc.IDTokenVerifier, error) {
	if s.cfg.OIDCIssuer == "" {
		return nil, nil, errNotFound
	}
	s.oidc.mu.Lock()
	defer s.oidc.mu.Unlock()
	if s.oidc.provider == nil {
		// The provider keeps this context for key refreshes, so it cannot be the request's.
		p, err := oidc.NewProvider(oidc.ClientContext(context.Background(), &http.Client{Timeout: 10 * time.Second}), s.cfg.OIDCIssuer)
		if err != nil {
			return nil, nil, err
		}
		s.oidc.provider = p
	}
	return &oauth2.Config{
		ClientID: s.cfg.OIDCClient, ClientSecret: s.cfg.OIDCSecret, Endpoint: s.oidc.provider.Endpoint(),
		RedirectURL: s.cfg.BaseURL + "/api/auth/oidc/callback", Scopes: []string{oidc.ScopeOpenID, "email", "profile"},
	}, s.oidc.provider.Verifier(&oidc.Config{ClientID: s.cfg.OIDCClient}), nil
}

func (s *Server) handleOIDCStart(c *Ctx) (any, error) {
	cfg, _, err := s.oidcConfig(c.R.Context())
	if err != nil {
		return nil, err
	}
	state, nonce, verifier := newID(), newID(), oauth2.GenerateVerifier()
	http.SetCookie(c.W, s.cookie("fs_oidc", state+"."+nonce+"."+verifier, 600))
	http.Redirect(c.W, c.R, cfg.AuthCodeURL(state, oidc.Nonce(nonce), oauth2.S256ChallengeOption(verifier)), http.StatusFound)
	return raw, nil
}

func (s *Server) handleOIDCCallback(c *Ctx) (any, error) {
	cfg, verifier, err := s.oidcConfig(c.R.Context())
	if err != nil {
		return nil, err
	}
	ck, err := c.R.Cookie("fs_oidc")
	if err != nil {
		return nil, fail(400, "Sign-in expired, start again")
	}
	p := strings.SplitN(ck.Value, ".", 3)
	if len(p) != 3 || subtle.ConstantTimeCompare([]byte(c.R.URL.Query().Get("state")), []byte(p[0])) != 1 {
		return nil, fail(400, "Sign-in state did not match, start again")
	}
	http.SetCookie(c.W, s.cookie("fs_oidc", "", -1))
	tok, err := cfg.Exchange(c.R.Context(), c.R.URL.Query().Get("code"), oauth2.VerifierOption(p[2]))
	if err != nil {
		return nil, fail(400, "The identity provider refused the sign-in")
	}
	rawID, _ := tok.Extra("id_token").(string)
	id, err := verifier.Verify(c.R.Context(), rawID)
	if err != nil || id.Nonce != p[1] {
		return nil, fail(400, "The identity token is not valid")
	}
	var claims struct {
		Email    string `json:"email"`
		Verified bool   `json:"email_verified"`
		Name     string `json:"name"`
	}
	if err := id.Claims(&claims); err != nil {
		return nil, err
	}
	var uid string
	err = s.db.Tx(c.R.Context(), func(tx *sql.Tx) error {
		err := tx.QueryRow("SELECT user_id FROM identities WHERE issuer=? AND subject=?", id.Issuer, id.Subject).Scan(&uid)
		if !errors.Is(err, sql.ErrNoRows) {
			return err
		}
		email, err := normEmail(claims.Email)
		if err != nil || !claims.Verified {
			return fail(403, "Your identity provider has not verified your email address")
		}
		if uid, err = ensureUser(tx, email, claims.Name); err != nil {
			return err
		}
		_, err = tx.Exec("INSERT INTO identities VALUES(?,?,?)", id.Issuer, id.Subject, uid)
		return err
	})
	if err != nil {
		return nil, err
	}
	if err := s.startSession(c.W, uid); err != nil {
		return nil, err
	}
	http.Redirect(c.W, c.R, "/app", http.StatusFound)
	return raw, nil
}
