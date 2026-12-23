package app

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log"
	"regexp"
	"slices"
	"strings"
	"time"
)

type mailMsg struct {
	OrgID, EventID, RegID, To, Subject, Body, ICS string
}

func queueMail(q execer, m mailMsg) error {
	var reg any
	if m.RegID != "" {
		reg = m.RegID
	}
	_, err := q.Exec("INSERT INTO outbox(id,kind,org_id,event_id,reg_id,target,subject,body,ics,next_at,created_at) VALUES(?,'mail',?,?,?,?,?,?,?,?,?)",
		newID(), m.OrgID, m.EventID, reg, m.To, m.Subject, m.Body, m.ICS, now(), now())
	return err
}

const maxAttempts = 10

type outboxRow struct {
	id, kind, target, subject, body, ics, secret string
	attempts                                     int
}

// drainOutbox sends what is due. Delivery is at-least-once.
func (s *Server) drainOutbox(ctx context.Context) {
	for _, kind := range []string{"hook", "mail"} {
		if kind == "mail" && s.cfg.SMTPAddr == "" {
			continue // stays queued until SMTP is configured
		}
		rs, err := s.db.R.Query("SELECT id,kind,target,subject,body,ics,secret,attempts FROM outbox WHERE state='queued' AND kind=? AND next_at<=? ORDER BY next_at LIMIT 32", kind, now())
		if err != nil {
			log.Printf("outbox: %v", err)
			return
		}
		var due []outboxRow
		for rs.Next() {
			var r outboxRow
			if err := rs.Scan(&r.id, &r.kind, &r.target, &r.subject, &r.body, &r.ics, &r.secret, &r.attempts); err != nil {
				log.Printf("outbox: %v", err)
				break
			}
			due = append(due, r)
		}
		rs.Close()
		slots := make(chan struct{}, 8)
		for _, r := range due {
			if ctx.Err() != nil {
				break // shutting down: the rest stays queued
			}
			slots <- struct{}{}
			go func() {
				defer func() { <-slots }()
				s.deliver(ctx, r)
			}()
		}
		for range cap(slots) {
			slots <- struct{}{}
		}
		if len(due) == 32 {
			s.wake()
		}
	}
}

func (s *Server) deliver(ctx context.Context, r outboxRow) {
	var err error
	if r.kind == "hook" {
		err = s.sendHook(context.WithoutCancel(ctx), r) // the client has its own timeout
	} else {
		err = s.sendMail(r)
	}
	if err == nil {
		// Bodies hold sign-in links, so they are dropped once delivered.
		_, err = s.db.W.Exec("UPDATE outbox SET state='sent',sent_at=?,attempts=attempts+1,body='',ics='',last_error='' WHERE id=?", now(), r.id)
	} else {
		state, delay := "queued", min(30*time.Second<<r.attempts, time.Hour)
		if r.attempts+1 >= maxAttempts {
			state = "failed"
		}
		_, err = s.db.W.Exec("UPDATE outbox SET state=?,attempts=attempts+1,next_at=?,last_error=? WHERE id=?", state, now()+int64(delay.Seconds()), truncate(err.Error(), 300), r.id)
	}
	if err != nil {
		log.Printf("outbox %s: %v", r.id, err)
	}
}

func truncate(s string, n int) string {
	if len(s) > n {
		return strings.ToValidUTF8(s[:n], "")
	}
	return s
}

var mergeRe = regexp.MustCompile(`\{\{\s*(\w+)\s*\}\}`)

var mergeFields = []string{"name", "event", "venue", "date", "state", "link"}

func checkTemplate(subject, body string) error {
	if strings.TrimSpace(subject) == "" || strings.TrimSpace(body) == "" {
		return fail(400, "Write a subject and a message")
	}
	if len(subject) > 200 || len(body) > 10000 {
		return fail(400, "That message is too long")
	}
	for _, m := range mergeRe.FindAllStringSubmatch(subject+body, -1) {
		if !slices.Contains(mergeFields, m[1]) {
			return fail(400, "Unknown merge field {{"+m[1]+"}}. Use one of: "+strings.Join(mergeFields, ", "))
		}
	}
	return nil
}

func merge(text string, v map[string]string) string {
	return mergeRe.ReplaceAllStringFunc(text, func(m string) string { return v[mergeRe.FindStringSubmatch(m)[1]] })
}

var ist = time.FixedZone("IST", 5*3600+1800)

type recipient struct{ id, name, email, phone, state string }

func (s *Server) recipients(q interface {
	QueryRow(string, ...any) *sql.Row
}, eventID string, ids []string) ([]recipient, error) {
	if len(ids) == 0 || len(ids) > 5000 {
		return nil, fail(400, "Choose who gets this")
	}
	out := make([]recipient, 0, len(ids))
	for _, id := range ids {
		r := recipient{id: id}
		err := q.QueryRow("SELECT name,email,phone,state FROM registrations WHERE id=? AND event_id=?", id, eventID).Scan(&r.name, &r.email, &r.phone, &r.state)
		if errors.Is(err, sql.ErrNoRows) {
			return nil, errNotFound
		} else if err != nil {
			return nil, err
		}
		if r.email != "" || r.phone != "" {
			out = append(out, r)
		}
	}
	return out, nil
}

func (s *Server) fill(ev *Event, r recipient, subject, body string) (string, string) {
	date := ""
	if ev.StartsAt > 0 {
		date = time.Unix(ev.StartsAt, 0).In(ist).Format("Mon 2 Jan, 3:04 PM")
	}
	link := ""
	if r.email != "" {
		link = s.manageLink(r.id, r.email)
	}
	v := map[string]string{"name": r.name, "event": ev.Title, "venue": ev.Venue, "date": date, "state": r.state, "link": link}
	return merge(subject, v), merge(body, v)
}

type compose struct {
	IDs           []string
	Subject, Body string
	Calendar      bool
}

// handlePreview renders each message without sending. The UI also builds wa.me links from it.
func (s *Server) handlePreview(c *Ctx) (any, error) {
	var in compose
	if err := c.decode(&in); err != nil {
		return nil, err
	}
	if err := checkTemplate(in.Subject, in.Body); err != nil {
		return nil, err
	}
	rs, err := s.recipients(s.db.R, c.Event.ID, in.IDs)
	if err != nil {
		return nil, err
	}
	out := []map[string]string{}
	for _, r := range rs {
		subject, body := s.fill(c.Event, r, in.Subject, in.Body)
		out = append(out, map[string]string{"id": r.id, "name": r.name, "email": r.email, "phone": r.phone, "subject": subject, "body": body})
	}
	return map[string]any{"messages": out}, nil
}

func (s *Server) handleSend(c *Ctx) (any, error) {
	var in compose
	if err := c.decode(&in); err != nil {
		return nil, err
	}
	if err := checkTemplate(in.Subject, in.Body); err != nil {
		return nil, err
	}
	queued := 0
	err := s.db.Tx(c.R.Context(), func(tx *sql.Tx) error {
		rs, err := s.recipients(tx, c.Event.ID, in.IDs)
		if err != nil {
			return err
		}
		for _, r := range rs {
			if r.email == "" {
				continue
			}
			subject, body := s.fill(c.Event, r, in.Subject, in.Body)
			ics := ""
			if in.Calendar {
				ics = icsFor(c.Event, r.id, "")
			}
			if err := queueMail(tx, mailMsg{OrgID: c.OrgID, EventID: c.Event.ID, RegID: r.id, To: r.email, Subject: subject, Body: body, ICS: ics}); err != nil {
				return err
			}
			queued++
		}
		return c.audit(tx, "message.send", c.Event.ID, fmt.Sprintf("%d: %s", queued, in.Subject))
	})
	s.wake()
	return map[string]any{"queued": queued, "mail": s.cfg.SMTPAddr != ""}, err
}

// handleOutbox lists delivery state per recipient. Bodies stay private: they carry personal links.
func (s *Server) handleOutbox(c *Ctx) (any, error) {
	m, err := rows(s.db.R, "SELECT id,reg_id,target,subject,state,attempts,last_error,created_at,sent_at FROM outbox WHERE event_id=? AND kind='mail' ORDER BY created_at DESC, rowid DESC LIMIT 2000", c.Event.ID)
	return map[string]any{"messages": m, "mail": s.cfg.SMTPAddr != ""}, err
}

func (s *Server) handleRetry(c *Ctx) (any, error) {
	_, err := s.db.W.Exec("UPDATE outbox SET state='queued',attempts=0,next_at=? WHERE event_id=? AND state<>'sent'", now(), c.Event.ID)
	s.wake()
	return nil, err
}

type template struct{ Name, Subject, Body string }

func (s *Server) handleTemplates(c *Ctx) (any, error) {
	t, err := rows(s.db.R, "SELECT id,name,subject,body FROM templates WHERE event_id=? ORDER BY name", c.Event.ID)
	return map[string]any{"templates": t}, err
}

func (s *Server) handleSaveTemplate(c *Ctx) (any, error) {
	var in template
	if err := c.decode(&in); err != nil {
		return nil, err
	}
	name, err := checkName(in.Name, "Name")
	if err != nil {
		return nil, err
	}
	if err := checkTemplate(in.Subject, in.Body); err != nil {
		return nil, err
	}
	id := newID()
	_, err = s.db.W.Exec("INSERT INTO templates VALUES(?,?,?,?,?)", id, c.Event.ID, name, in.Subject, in.Body)
	return map[string]string{"id": id}, err
}

func (s *Server) handleDeleteTemplate(c *Ctx) (any, error) {
	return nil, s.deleteOwned(c, "DELETE FROM templates WHERE id=? AND event_id=?", c.R.PathValue("template"), c.Event.ID)
}
