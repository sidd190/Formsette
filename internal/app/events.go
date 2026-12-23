package app

import (
	"database/sql"
	"encoding/json"
	"errors"
)

type Criterion struct {
	Name string `json:"name"`
	Max  int    `json:"max"`
}

// Rule decides what counts as attending.
type Rule struct {
	OpensBefore     int     `json:"opensBefore"` // minutes before start; with ClosesAfter 0 there is no window
	ClosesAfter     int     `json:"closesAfter"` // minutes after start
	RequireCheckout bool    `json:"requireCheckout"`
	MinMinutes      int     `json:"minMinutes"`
	Hours           float64 `json:"hours"`
}

type Column struct {
	Key    string `json:"key"`
	Header string `json:"header"`
}

type Settings struct {
	Shortlisting  bool        `json:"shortlisting"`
	Waitlist      bool        `json:"waitlist"`
	WalkIns       bool        `json:"walkIns"`
	RSVP          bool        `json:"rsvp"`
	BlindReview   bool        `json:"blindReview"`
	Rubric        []Criterion `json:"rubric"`
	TicketMode    string      `json:"ticketMode"` // rotating or static
	Attendance    Rule        `json:"attendance"`
	RetentionDays int         `json:"retentionDays"` // 0 keeps personal data
	Columns       []Column    `json:"columns"`
	SheetTitle    string      `json:"sheetTitle"`
}

func (s *Settings) check() error {
	if s.TicketMode == "" {
		s.TicketMode = "rotating"
	}
	if s.TicketMode != "rotating" && s.TicketMode != "static" {
		return fail(400, "Unknown ticket mode")
	}
	a := s.Attendance
	if a.OpensBefore < 0 || a.ClosesAfter < 0 || a.MinMinutes < 0 || a.Hours < 0 || a.Hours > 1000 || s.RetentionDays < 0 || s.RetentionDays > 36500 {
		return fail(400, "Attendance and retention numbers must be zero or more")
	}
	if len(s.Rubric) > 12 || len(s.Columns) > 80 || len(s.SheetTitle) > 200 {
		return fail(400, "Too many rubric rows or export columns")
	}
	for _, c := range s.Rubric {
		if c.Name == "" || len(c.Name) > 80 || c.Max < 1 || c.Max > 100 {
			return fail(400, "Each rubric row needs a name and a maximum from 1 to 100")
		}
	}
	for _, c := range s.Columns {
		if c.Key == "" || len(c.Header) > 120 {
			return fail(400, "Each export column needs a field")
		}
	}
	return nil
}

type Event struct {
	ID          string   `json:"id"`
	OrgID       string   `json:"orgId"`
	Slug        string   `json:"slug"`
	Title       string   `json:"title"`
	Description string   `json:"description"`
	Venue       string   `json:"venue"`
	StartsAt    int64    `json:"startsAt"`
	EndsAt      int64    `json:"endsAt"`
	Status      string   `json:"status"` // draft, published, closed
	Deadline    int64    `json:"deadline"`
	Capacity    int      `json:"capacity"`
	Settings    Settings `json:"settings"`
	FormVersion int      `json:"formVersion"`
	Draft       Form     `json:"draft"`
}

type querier interface {
	QueryRow(string, ...any) *sql.Row
}

const eventCols = "id,org_id,slug,title,description,venue,starts_at,ends_at,status,deadline,capacity,settings,form_version,draft"

func scanEvent(row interface{ Scan(...any) error }) (*Event, error) {
	e := &Event{}
	var settings, draft string
	err := row.Scan(&e.ID, &e.OrgID, &e.Slug, &e.Title, &e.Description, &e.Venue, &e.StartsAt, &e.EndsAt, &e.Status, &e.Deadline, &e.Capacity, &settings, &e.FormVersion, &draft)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, errNotFound
	} else if err != nil {
		return nil, err
	}
	if err := json.Unmarshal([]byte(settings), &e.Settings); err != nil {
		return nil, err
	}
	return e, json.Unmarshal([]byte(draft), &e.Draft)
}

func (s *Server) loadEvent(where string, args ...any) (*Event, error) {
	return scanEvent(s.db.R.QueryRow("SELECT "+eventCols+" FROM events WHERE "+where, args...))
}
