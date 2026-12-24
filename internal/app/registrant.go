package app

import (
	"crypto/hmac"
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"slices"
	"strings"
)

type myReg struct {
	id, eventID, email, name, state, rsvp, enrollment, phone, answers string
	version                                                           int
	ev                                                                *Event
}

var errBadLink = fail(404, "This link does not open a registration. It may have been deleted.")

// registrant resolves the signed link sent in the X-Ticket header.
func (s *Server) registrant(c *Ctx) (*myReg, error) {
	tok := c.R.Header.Get("X-Ticket")
	id, _, ok := strings.Cut(tok, ".")
	if !ok {
		return nil, errBadLink
	}
	m := &myReg{id: id}
	err := s.db.R.QueryRow("SELECT event_id,email,name,state,rsvp,enrollment,phone,answers,form_version FROM registrations WHERE id=?", id).
		Scan(&m.eventID, &m.email, &m.name, &m.state, &m.rsvp, &m.enrollment, &m.phone, &m.answers, &m.version)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, errBadLink
	} else if err != nil {
		return nil, err
	}
	if m.email == "" || !hmac.Equal([]byte(tok), []byte(s.manageToken(id, m.email))) {
		return nil, errBadLink
	}
	m.ev, err = s.loadEvent("id=?", m.eventID)
	return m, err
}

func (m *myReg) editable() bool {
	ev := m.ev
	return ev.Status == "published" && (ev.Deadline == 0 || now() <= ev.Deadline) && (m.state == "submitted" || m.state == "waitlisted" || (m.state == "accepted" && !ev.Settings.Shortlisting))
}

func (s *Server) handleMine(c *Ctx) (any, error) {
	m, err := s.registrant(c)
	if err != nil {
		return nil, err
	}
	var form Form = Form{Sections: []Section{}}
	var raw string
	err = s.db.R.QueryRow("SELECT schema FROM form_versions WHERE event_id=? AND version=?", m.eventID, m.version).Scan(&raw)
	if err == nil {
		err = json.Unmarshal([]byte(raw), &form)
	}
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}
	files, err := rows(s.db.R, "SELECT field,name FROM files WHERE reg_id=?", m.id)
	if err != nil {
		return nil, err
	}
	var inAt int64
	if err := s.db.R.QueryRow("SELECT coalesce(max(in_at),0) FROM attendance WHERE event_id=? AND reg_id=?", m.eventID, m.id).Scan(&inAt); err != nil {
		return nil, err
	}
	ev := m.ev
	out := map[string]any{
		"id": m.id, "name": m.name, "email": m.email, "enrollment": m.enrollment, "phone": m.phone, "answers": json.RawMessage(m.answers),
		"state": m.state, "rsvp": m.rsvp, "arrivedAt": inAt, "form": form, "files": files, "editable": m.editable(),
		"event": map[string]any{"id": ev.ID, "slug": ev.Slug, "title": ev.Title, "venue": ev.Venue, "startsAt": ev.StartsAt, "endsAt": ev.EndsAt,
			"rsvp": ev.Settings.RSVP, "ticketMode": ev.Settings.TicketMode},
	}
	if m.state == "accepted" {
		out["ticket"] = map[string]any{"secret": s.ticketSecret(m.id), "fixed": ticketCode(s.ticketSecret(m.id), ev.ID, m.id, 0), "serverTime": now()}
	}
	return out, nil
}

func (s *Server) handleMineUpdate(c *Ctx) (any, error) {
	m, err := s.registrant(c)
	if err != nil {
		return nil, err
	}
	var in struct {
		Name, Enrollment, Phone string
		Answers                 map[string]any
	}
	files, err := readSubmission(c, &in)
	if err != nil {
		return nil, err
	}
	p := person{Name: in.Name, Email: m.email, Enrollment: in.Enrollment, Phone: in.Phone}
	if err := p.check(); err != nil {
		return nil, err
	}
	if !m.editable() {
		return nil, fail(409, "This registration can no longer be changed")
	}
	return nil, s.db.Tx(c.R.Context(), func(tx *sql.Tx) error {
		// The upload can be slow: an erasure or a decision may have landed since the first read.
		var email, enrollment, phone string
		if err := tx.QueryRow("SELECT email,state,enrollment,phone FROM registrations WHERE id=?", m.id).Scan(&email, &m.state, &enrollment, &phone); err != nil {
			return err
		}
		if email != m.email || !m.editable() {
			return fail(409, "This registration can no longer be changed")
		}
		// An edit moves the answers to the current form version.
		form, err := s.latestForm(tx, m.ev)
		if err != nil {
			return err
		}
		names := map[string]string{}
		rs, err := rows(tx, "SELECT field,name FROM files WHERE reg_id=?", m.id)
		if err != nil {
			return err
		}
		for _, r := range rs {
			names[r["field"].(string)] = r["name"].(string)
		}
		for _, f := range files {
			names[f.field] = f.name
		}
		answers, bad := form.Validate(in.Answers, names)
		if len(bad) > 0 {
			return &apiError{Code: 422, Msg: "Check the highlighted answers", Fields: bad}
		}
		b, _ := json.Marshal(answers)
		if _, err := tx.Exec("UPDATE registrations SET name=?,enrollment=?,phone=?,answers=?,form_version=?,updated_at=? WHERE id=?",
			p.Name, p.Enrollment, p.Phone, string(b), m.ev.FormVersion, now(), m.id); err != nil {
			return err
		}
		if err := saveFiles(tx, m.eventID, m.id, files, answers); err != nil {
			return err
		}
		if err := addHistory(tx, m.id, "registrant", "edited", ""); err != nil {
			return err
		}
		// Registering with a made-up number and correcting it afterwards must not keep the place.
		// Only a changed number counts: someone already accepted may share a phone with a person turned down later.
		if m.state != "accepted" || (slices.Equal(dupKeys(&Response{Enrollment: p.Enrollment, Phone: p.Phone}), dupKeys(&Response{Enrollment: enrollment, Phone: phone}))) {
			return nil
		}
		again, err := matchesRejected(tx, m.eventID, p.Enrollment, p.Phone)
		if err != nil || !again {
			return err
		}
		if _, err := tx.Exec("UPDATE registrations SET state='submitted' WHERE id=?", m.id); err != nil {
			return err
		}
		if err := queueHooks(tx, m.ev.OrgID, m.eventID, "registration.state", map[string]any{"registration": m.id, "state": "submitted"}); err != nil {
			return err
		}
		return addHistory(tx, m.id, "system", "submitted", rejectedMatch)
	})
}

func (s *Server) handleMineRSVP(c *Ctx) (any, error) {
	m, err := s.registrant(c)
	if err != nil {
		return nil, err
	}
	var in struct{ RSVP string }
	if err := c.decode(&in); err != nil {
		return nil, err
	}
	if !m.ev.Settings.RSVP || m.state != "accepted" || (in.RSVP != "yes" && in.RSVP != "no") {
		return nil, fail(409, "There is nothing to answer for this registration")
	}
	return nil, s.db.Tx(c.R.Context(), func(tx *sql.Tx) error {
		if _, err := tx.Exec("UPDATE registrations SET rsvp=?,updated_at=? WHERE id=?", in.RSVP, now(), m.id); err != nil {
			return err
		}
		return addHistory(tx, m.id, "registrant", "rsvp "+in.RSVP, "")
	})
}

func (s *Server) handleMineCancel(c *Ctx) (any, error) {
	m, err := s.registrant(c)
	if err != nil {
		return nil, err
	}
	if m.state == "cancelled" {
		return nil, nil
	}
	err = s.db.Tx(c.R.Context(), func(tx *sql.Tx) error {
		// A cancelled row can register again, so cancelling must not wipe out a rejection.
		res, err := tx.Exec("UPDATE registrations SET state='cancelled',updated_at=? WHERE id=? AND state<>'rejected'", now(), m.id)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return fail(409, "This registration was not selected, so there is no place to cancel")
		}
		if err := queueHooks(tx, m.ev.OrgID, m.eventID, "registration.state", map[string]any{"registration": m.id, "state": "cancelled"}); err != nil {
			return err
		}
		if err := addHistory(tx, m.id, "registrant", "cancelled", ""); err != nil {
			return err
		}
		return s.promote(tx, m.eventID)
	})
	s.wake()
	return nil, err
}

func (s *Server) handleMineICS(c *Ctx) (any, error) {
	m, err := s.registrant(c)
	if err != nil {
		return nil, err
	}
	c.W.Header().Set("Content-Type", "text/calendar; charset=utf-8")
	c.W.Header().Set("Content-Disposition", `attachment; filename="event.ics"`)
	_, err = io.WriteString(c.W, icsFor(m.ev, m.id, ""))
	return raw, err
}
