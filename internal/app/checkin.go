package app

import (
	"database/sql"
	"encoding/json"
	"errors"
	"regexp"
	"strings"
)

type rosterPerson struct {
	ID         string `json:"id"`
	Name       string `json:"name"`
	Enrollment string `json:"enrollment"`
	State      string `json:"state"`
	RSVP       string `json:"rsvp"`
	Secret     string `json:"secret,omitempty"`
	InAt       int64  `json:"inAt"`
	OutAt      int64  `json:"outAt"`
	Gate       string `json:"gate"`
}

func (s *Server) roster(eventID string) ([]rosterPerson, error) {
	rs, err := s.db.R.Query(`SELECT r.id,r.name,r.enrollment,r.state,r.rsvp,coalesce(a.in_at,0),coalesce(a.out_at,0),coalesce(a.gate,'')
		FROM registrations r LEFT JOIN attendance a ON a.event_id=r.event_id AND a.reg_id=r.id
		WHERE r.event_id=? AND r.email||r.name<>'Erased' ORDER BY r.name`, eventID)
	if err != nil {
		return nil, err
	}
	defer rs.Close()
	out := []rosterPerson{}
	for rs.Next() {
		var p rosterPerson
		if err := rs.Scan(&p.ID, &p.Name, &p.Enrollment, &p.State, &p.RSVP, &p.InAt, &p.OutAt, &p.Gate); err != nil {
			return nil, err
		}
		if p.State == "accepted" {
			p.Secret = s.ticketSecret(p.ID)
		}
		out = append(out, p)
	}
	return out, rs.Err()
}

// handleRoster is what a gate phone keeps for offline work: no contacts, no answers.
func (s *Server) handleRoster(c *Ctx) (any, error) {
	people, err := s.roster(c.Event.ID)
	ev := c.Event
	return map[string]any{"event": map[string]any{"id": ev.ID, "title": ev.Title, "venue": ev.Venue, "startsAt": ev.StartsAt,
		"walkIns": ev.Settings.WalkIns, "ticketMode": ev.Settings.TicketMode, "checkout": ev.Settings.Attendance.RequireCheckout},
		"people": people, "serverTime": now()}, err
}

// Op is one thing a gate did, possibly offline. ID makes retries harmless.
type Op struct {
	ID         string `json:"id"`
	Kind       string `json:"kind"` // in, out, undo, walkin
	Reg        string `json:"reg"`
	Code       string `json:"code"` // scanned ticket; empty for a manual mark
	At         int64  `json:"at"`
	Reason     string `json:"reason"`
	Name       string `json:"name"`
	Email      string `json:"email"`
	Enrollment string `json:"enrollment"`
	Phone      string `json:"phone"`
}

type OpResult struct {
	ID      string `json:"id"`
	Result  string `json:"result"` // ok, duplicate, not_accepted, unknown, wrong_event, bad_ticket, stale, rejected
	Reg     string `json:"reg,omitempty"`
	Name    string `json:"name,omitempty"`
	InAt    int64  `json:"inAt,omitempty"`
	Gate    string `json:"gate,omitempty"`
	IDCheck bool   `json:"idCheck,omitempty"`
	Message string `json:"message,omitempty"`
}

var opID = regexp.MustCompile(`^[A-Za-z0-9-]{16,64}$`)

func (s *Server) handleSync(c *Ctx) (any, error) {
	var in struct {
		Gate string
		Ops  []Op
	}
	if err := c.decode(&in); err != nil {
		return nil, err
	}
	in.Gate = truncate(strings.TrimSpace(in.Gate), 40)
	if len(in.Ops) > 2000 {
		return nil, fail(400, "Send fewer operations at once")
	}
	results := make([]OpResult, 0, len(in.Ops))
	// One transaction per operation: a bad one cannot hold back the rest of the queue.
	for _, op := range in.Ops {
		if !opID.MatchString(op.ID) {
			return nil, fail(400, "Bad operation id")
		}
		var r OpResult
		err := s.db.Tx(c.R.Context(), func(tx *sql.Tx) error {
			var prev string
			err := tx.QueryRow("SELECT result FROM ops WHERE event_id=? AND id=?", c.Event.ID, op.ID).Scan(&prev)
			if err == nil {
				return json.Unmarshal([]byte(prev), &r)
			} else if !errors.Is(err, sql.ErrNoRows) {
				return err
			}
			if r, err = s.apply(tx, c, in.Gate, op); err != nil {
				return err
			}
			b, _ := json.Marshal(r)
			_, err = tx.Exec("INSERT INTO ops VALUES(?,?,?,?)", op.ID, c.Event.ID, string(b), now())
			return err
		})
		if err != nil {
			return nil, err
		}
		results = append(results, r)
	}
	s.wake()
	people, err := s.roster(c.Event.ID)
	return map[string]any{"results": results, "people": people, "serverTime": now()}, err
}

func (s *Server) apply(tx *sql.Tx, c *Ctx, gate string, op Op) (OpResult, error) {
	res := OpResult{ID: op.ID, Result: "ok"}
	ev := c.Event
	no := func(code, msg string) (OpResult, error) {
		res.Result, res.Message = code, msg
		return res, nil
	}
	// A phone clock may drift; never accept the future or last month.
	if op.At > now()+120 || op.At <= 0 {
		op.At = now()
	}
	if op.At < now()-7*86400 {
		return no("rejected", "This scan is more than a week old")
	}
	regID := op.Reg
	switch {
	case op.Kind == "walkin":
		id, err := s.walkIn(tx, c, op)
		if err != nil {
			var ae *apiError
			if errors.As(err, &ae) {
				res.Name = strings.TrimSpace(op.Name)
				return no("rejected", ae.Msg)
			}
			return res, err
		}
		regID = id
	case op.Code != "":
		t, verdict := s.verifyTicket(ev, op.Code, op.At)
		res.IDCheck, regID = t.IDCheck, t.RegID
		if verdict != "ok" {
			return no(verdict, "")
		}
	}
	var state string
	err := tx.QueryRow("SELECT state,name FROM registrations WHERE id=? AND event_id=?", regID, ev.ID).Scan(&state, &res.Name)
	if errors.Is(err, sql.ErrNoRows) {
		return no("unknown", "Not on this event's list")
	} else if err != nil {
		return res, err
	}
	res.Reg = regID
	var inAt, outAt, undoneAt int64
	var atGate, by string
	err = tx.QueryRow("SELECT in_at,out_at,undone_at,gate,by_user FROM attendance WHERE event_id=? AND reg_id=?", ev.ID, regID).Scan(&inAt, &outAt, &undoneAt, &atGate, &by)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return res, err
	}
	res.InAt, res.Gate = inAt, atGate
	method := "scan"
	if op.Code == "" {
		method = "manual"
	}
	if op.Kind == "walkin" {
		method = "walkin"
	}
	switch op.Kind {
	case "in", "walkin":
		if state != "accepted" {
			return no("not_accepted", "Status: "+state)
		}
		if inAt > 0 {
			// Two gates, possibly offline: keep the earliest arrival.
			if op.At < inAt {
				if _, err := tx.Exec("UPDATE attendance SET in_at=?,gate=?,by_user=?,method=? WHERE event_id=? AND reg_id=?", op.At, gate, c.User.ID, method, ev.ID, regID); err != nil {
					return res, err
				}
				res.InAt, res.Gate = op.At, gate
			}
			res.Result = "duplicate"
			return res, nil
		}
		if op.At <= undoneAt {
			return no("rejected", "This entry was undone after this scan")
		}
		_, err = tx.Exec(`INSERT INTO attendance(event_id,reg_id,in_at,gate,by_user,method) VALUES(?,?,?,?,?,?)
			ON CONFLICT(event_id,reg_id) DO UPDATE SET in_at=excluded.in_at,gate=excluded.gate,by_user=excluded.by_user,method=excluded.method`,
			ev.ID, regID, op.At, gate, c.User.ID, method)
		if err != nil {
			return res, err
		}
		res.InAt, res.Gate = op.At, gate
		return res, queueHooks(tx, c.OrgID, ev.ID, "attendance.checked_in", map[string]any{"registration": regID, "gate": gate})
	case "out":
		if inAt == 0 {
			return no("rejected", "Never checked in")
		}
		if outAt > 0 {
			res.Result = "duplicate"
		}
		_, err = tx.Exec("UPDATE attendance SET out_at=max(out_at,?) WHERE event_id=? AND reg_id=?", op.At, ev.ID, regID)
		return res, err
	case "undo":
		reason := strings.TrimSpace(op.Reason)
		if reason == "" || len(reason) > 300 {
			return no("rejected", "Write why you are undoing this")
		}
		if inAt == 0 || op.At < inAt {
			return no("rejected", "Nothing to undo")
		}
		if c.Role == "volunteer" && by != c.User.ID {
			return no("rejected", "Another volunteer checked this person in. Ask an organizer.")
		}
		if _, err := tx.Exec("UPDATE attendance SET in_at=0,out_at=0,undone_at=?,reason=? WHERE event_id=? AND reg_id=?", op.At, reason, ev.ID, regID); err != nil {
			return res, err
		}
		res.InAt = 0
		return res, c.audit(tx, "attendance.undo", regID, reason)
	}
	return no("rejected", "Unknown operation")
}

// walkIn finds the person by email or enrollment, or adds them.
func (s *Server) walkIn(tx *sql.Tx, c *Ctx, op Op) (string, error) {
	ev := c.Event
	if !ev.Settings.WalkIns {
		return "", fail(409, "Walk-ins are off for this event")
	}
	p := person{Name: op.Name, Email: op.Email, Enrollment: op.Enrollment, Phone: op.Phone}
	var err error
	if p.Name, err = checkName(p.Name, "Name"); err != nil {
		return "", err
	}
	if p.Email != "" {
		if p.Email, err = normEmail(p.Email); err != nil {
			return "", err
		}
	}
	p.Enrollment = truncate(strings.ToUpper(strings.TrimSpace(p.Enrollment)), 30)
	p.Phone = truncate(strings.TrimSpace(p.Phone), 20)
	// Walking in must not quietly overturn a decision: an organizer changes the state first.
	var rejected bool
	if err := tx.QueryRow(`SELECT EXISTS(SELECT 1 FROM registrations WHERE event_id=?1 AND state='rejected' AND ((?2<>'' AND email=?2) OR (?3<>'' AND enrollment=?3)))`,
		ev.ID, p.Email, p.Enrollment).Scan(&rejected); err != nil {
		return "", err
	}
	if rejected {
		return "", fail(409, "Not selected for this event. An organizer has to confirm them first.")
	}
	var id, state string
	err = tx.QueryRow(`SELECT id,state FROM registrations WHERE event_id=?1 AND ((?2<>'' AND email=?2) OR (?3<>'' AND enrollment=?3)) ORDER BY (email=?2) DESC LIMIT 1`,
		ev.ID, p.Email, p.Enrollment).Scan(&id, &state)
	if errors.Is(err, sql.ErrNoRows) {
		id = op.ID // the gate phone already refers to this person by it
		if _, err := tx.Exec("INSERT INTO registrations(id,org_id,event_id,name,email,enrollment,phone,form_version,state,walk_in,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,'accepted',1,?,?)",
			id, c.OrgID, ev.ID, p.Name, p.Email, p.Enrollment, p.Phone, ev.FormVersion, now(), now()); err != nil {
			return "", err
		}
		return id, addHistory(tx, id, c.User.Email, "accepted", "walk-in")
	} else if err != nil {
		return "", err
	}
	if state != "accepted" {
		if _, err := tx.Exec("UPDATE registrations SET state='accepted',updated_at=? WHERE id=?", now(), id); err != nil {
			return "", err
		}
		return id, addHistory(tx, id, c.User.Email, "accepted", "walk-in, was "+state)
	}
	return id, nil
}
