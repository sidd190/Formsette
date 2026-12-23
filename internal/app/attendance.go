package app

import (
	"database/sql"
	"slices"
	"strings"
)

type Attendee struct {
	Response
	InAt     int64   `json:"inAt"`
	OutAt    int64   `json:"outAt"`
	Gate     string  `json:"gate"`
	Method   string  `json:"method"`
	Override string  `json:"override"`
	Reason   string  `json:"reason"`
	Counted  bool    `json:"counted"`
	Why      string  `json:"why"` // why it does not count
	Hours    float64 `json:"hours"`
}

// judge applies the event's attendance rule.
func judge(ev *Event, a *Attendee) {
	rule := ev.Settings.Attendance
	switch {
	case a.Override == "present":
		a.Counted = true
	case a.Override == "absent":
		a.Why = "marked absent"
	case a.InAt == 0:
		a.Why = "did not arrive"
	case rule.ClosesAfter > 0 && ev.StartsAt > 0 && (a.InAt < ev.StartsAt-int64(rule.OpensBefore)*60 || a.InAt > ev.StartsAt+int64(rule.ClosesAfter)*60):
		a.Why = "outside the check-in window"
	case rule.RequireCheckout && a.OutAt == 0:
		a.Why = "no check-out"
	case rule.RequireCheckout && a.OutAt-a.InAt < int64(rule.MinMinutes)*60:
		a.Why = "left too early"
	default:
		a.Counted = true
	}
	if a.Counted {
		a.Hours = rule.Hours
	}
}

func (s *Server) attendees(ev *Event) ([]*Attendee, error) {
	regs, err := s.responses(ev.ID, "")
	if err != nil {
		return nil, err
	}
	marks := map[string]Attendee{}
	rs, err := s.db.R.Query("SELECT reg_id,in_at,out_at,gate,method,override,reason FROM attendance WHERE event_id=?", ev.ID)
	if err != nil {
		return nil, err
	}
	defer rs.Close()
	for rs.Next() {
		var id string
		var a Attendee
		if err := rs.Scan(&id, &a.InAt, &a.OutAt, &a.Gate, &a.Method, &a.Override, &a.Reason); err != nil {
			return nil, err
		}
		marks[id] = a
	}
	out := []*Attendee{}
	for _, r := range regs {
		a := marks[r.ID]
		a.Response = *r
		if r.State == "accepted" || a.InAt > 0 || a.Override != "" {
			judge(ev, &a)
			out = append(out, &a)
		}
	}
	return out, rs.Err()
}

func (s *Server) handleAttendance(c *Ctx) (any, error) {
	list, err := s.attendees(c.Event)
	return map[string]any{"attendees": list, "rule": c.Event.Settings.Attendance}, err
}

func (s *Server) handleCorrect(c *Ctx) (any, error) {
	var in struct{ Override, Reason string }
	if err := c.decode(&in); err != nil {
		return nil, err
	}
	in.Reason = strings.TrimSpace(in.Reason)
	if !slices.Contains([]string{"", "present", "absent"}, in.Override) {
		return nil, fail(400, "Mark present, absent or clear the correction")
	}
	if in.Reason == "" || len(in.Reason) > 300 {
		return nil, fail(400, "A correction needs a reason")
	}
	return nil, s.db.Tx(c.R.Context(), func(tx *sql.Tx) error {
		id, _, err := regInEvent(tx, c)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(`INSERT INTO attendance(event_id,reg_id,override,reason) VALUES(?,?,?,?)
			ON CONFLICT(event_id,reg_id) DO UPDATE SET override=excluded.override,reason=excluded.reason`, c.Event.ID, id, in.Override, in.Reason); err != nil {
			return err
		}
		if err := addHistory(tx, id, c.User.Email, "attendance "+in.Override, in.Reason); err != nil {
			return err
		}
		return c.audit(tx, "attendance.correct", id, in.Override+": "+in.Reason)
	})
}

// handleStats feeds the door dashboard and the event report.
func (s *Server) handleStats(c *Ctx) (any, error) {
	list, err := s.responses(c.Event.ID, "")
	if err != nil {
		return nil, err
	}
	people, err := s.roster(c.Event.ID)
	if err != nil {
		return nil, err
	}
	att, err := s.attendees(c.Event)
	if err != nil {
		return nil, err
	}
	states, gates := map[string]int{}, map[string]int{}
	arrivals := []int64{}
	walkIns, counted, rsvpYes := 0, 0, 0
	for _, r := range list {
		states[r.State]++
		if r.WalkIn {
			walkIns++
		}
		if r.RSVP == "yes" {
			rsvpYes++
		}
	}
	for _, a := range att {
		if a.Counted {
			counted++
		}
		if a.InAt > 0 {
			gates[a.Gate]++
			arrivals = append(arrivals, a.InAt)
		}
	}
	slices.Sort(arrivals)
	// The crowd on screen needs a figure per person, not their details.
	crowd := make([]map[string]any, 0, len(people))
	for _, p := range people {
		if p.State == "cancelled" || p.State == "rejected" {
			continue
		}
		first, _, _ := strings.Cut(p.Name, " ")
		if c.blind() {
			first = ""
		}
		crowd = append(crowd, map[string]any{"id": p.ID, "name": first, "state": p.State, "rsvp": p.RSVP, "inAt": p.InAt})
	}
	return map[string]any{"total": len(list), "states": states, "gates": gates, "arrivals": arrivals, "walkIns": walkIns,
		"counted": counted, "rsvpYes": rsvpYes, "capacity": c.Event.Capacity, "crowd": crowd}, nil
}
