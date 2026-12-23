package app

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/url"
	"syscall"
	"time"
)

func queueHooks(tx *sql.Tx, orgID, eventID, kind string, data map[string]any) error {
	hooks, err := rows(tx, "SELECT url,secret FROM webhooks WHERE org_id=?", orgID)
	if err != nil || len(hooks) == 0 {
		return err
	}
	body, err := json.Marshal(map[string]any{"type": kind, "event": eventID, "at": now(), "data": data})
	if err != nil {
		return err
	}
	for _, h := range hooks {
		if _, err := tx.Exec("INSERT INTO outbox(id,kind,org_id,event_id,target,body,secret,next_at,created_at) VALUES(?,'hook',?,?,?,?,?,?,?)",
			newID(), orgID, eventID, h["url"], string(body), h["secret"], now(), now()); err != nil {
			return err
		}
	}
	return nil
}

var errPrivate = errors.New("webhook address is private or local")

// hookClient refuses private addresses at dial time, so DNS tricks and redirects cannot reach them.
func (s *Server) hookClient() *http.Client {
	d := &net.Dialer{Timeout: 5 * time.Second}
	if !s.cfg.AllowPrivateHooks {
		d.Control = func(_, address string, _ syscall.RawConn) error {
			host, _, _ := net.SplitHostPort(address)
			ip := net.ParseIP(host)
			if ip == nil || !ip.IsGlobalUnicast() || ip.IsPrivate() {
				return errPrivate
			}
			return nil
		}
	}
	return &http.Client{Timeout: 10 * time.Second, Transport: &http.Transport{DialContext: d.DialContext, DisableKeepAlives: true},
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
}

func (s *Server) sendHook(ctx context.Context, r outboxRow) error {
	req, err := http.NewRequestWithContext(ctx, "POST", r.target, bytes.NewReader([]byte(r.body)))
	if err != nil {
		return err
	}
	m := hmac.New(sha256.New, []byte(r.secret))
	m.Write([]byte(r.body))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Formsette-Delivery", r.id)
	req.Header.Set("X-Formsette-Signature", "sha256="+hex.EncodeToString(m.Sum(nil)))
	res, err := s.hookClient().Do(req)
	if err != nil {
		return err
	}
	res.Body.Close()
	if res.StatusCode >= 300 {
		return fmt.Errorf("receiver answered %d", res.StatusCode)
	}
	return nil
}

func (s *Server) handleHooks(c *Ctx) (any, error) {
	h, err := rows(s.db.R, `SELECT w.id,w.url,w.created_at,
		(SELECT last_error FROM outbox o WHERE o.kind='hook' AND o.org_id=w.org_id AND o.target=w.url ORDER BY o.created_at DESC, o.rowid DESC LIMIT 1) AS last_error
		FROM webhooks w WHERE w.org_id=?`, c.OrgID)
	return map[string]any{"webhooks": h}, err
}

func (s *Server) handleCreateHook(c *Ctx) (any, error) {
	var in struct{ URL string }
	if err := c.decode(&in); err != nil {
		return nil, err
	}
	u, err := url.Parse(in.URL)
	if err != nil || (u.Scheme != "https" && u.Scheme != "http") || u.Host == "" || len(in.URL) > 500 {
		return nil, fail(400, "Enter a full webhook address starting with https://")
	}
	id, secret := newID(), "whs_"+newID()
	if _, err := s.db.W.Exec("INSERT INTO webhooks VALUES(?,?,?,?,?)", id, c.OrgID, in.URL, secret, now()); err != nil {
		return nil, err
	}
	return map[string]string{"id": id, "secret": secret}, c.audit(s.db.W, "webhook.create", in.URL, "")
}

func (s *Server) handleDeleteHook(c *Ctx) (any, error) {
	id := c.R.PathValue("hook")
	return nil, s.db.Tx(c.R.Context(), func(tx *sql.Tx) error {
		// Queued retries carry their own address and secret, so they would outlive the webhook.
		if _, err := tx.Exec("DELETE FROM outbox WHERE kind='hook' AND state<>'sent' AND org_id=?2 AND secret=(SELECT secret FROM webhooks WHERE id=?1 AND org_id=?2)", id, c.OrgID); err != nil {
			return err
		}
		res, err := tx.Exec("DELETE FROM webhooks WHERE id=? AND org_id=?", id, c.OrgID)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return errNotFound
		}
		return c.audit(tx, "delete", id, "")
	})
}
