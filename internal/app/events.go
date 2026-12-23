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

type eventInput struct {
	Title, Description, Venue  string
	StartsAt, EndsAt, Deadline int64
	Capacity                   int
	Status                     string
	Settings                   Settings
}

func (in *eventInput) check() (err error) {
	if in.Title, err = checkName(in.Title, "Title"); err != nil {
		return err
	}
	if len(in.Description) > 10000 || len(in.Venue) > 300 {
		return fail(400, "Description or venue is too long")
	}
	if in.Capacity < 0 || in.StartsAt < 0 || in.Deadline < 0 || in.EndsAt < 0 || (in.EndsAt > 0 && in.EndsAt < in.StartsAt) {
		return fail(400, "Check the dates and capacity")
	}
	if in.Status == "" {
		in.Status = "draft"
	}
	if in.Status != "draft" && in.Status != "published" && in.Status != "closed" {
		return fail(400, "Unknown status")
	}
	return in.Settings.check()
}

func (s *Server) handleListEvents(c *Ctx) (any, error) {
	ev, err := rows(s.db.R, `SELECT e.id,e.slug,e.title,e.venue,e.starts_at,e.status,e.capacity,
		(SELECT count(*) FROM registrations r WHERE r.event_id=e.id AND r.state<>'cancelled') AS registrations,
		(SELECT count(*) FROM attendance a WHERE a.event_id=e.id AND a.in_at>0) AS arrived
		FROM events e WHERE e.org_id=?1 AND (?3 OR NOT EXISTS(SELECT 1 FROM member_events WHERE org_id=?1 AND user_id=?2)
		  OR e.id IN (SELECT event_id FROM member_events WHERE org_id=?1 AND user_id=?2)) ORDER BY e.created_at DESC`,
		c.OrgID, c.User.ID, c.Role != "reviewer" && c.Role != "volunteer")
	return map[string]any{"events": ev}, err
}

func (s *Server) handleCreateEvent(c *Ctx) (any, error) {
	var in eventInput
	if err := c.decode(&in); err != nil {
		return nil, err
	}
	var defaults string
	if err := s.db.R.QueryRow("SELECT defaults FROM orgs WHERE id=?", c.OrgID).Scan(&defaults); err != nil {
		return nil, err
	}
	if defaults != "{}" && in.Settings.TicketMode == "" {
		if err := json.Unmarshal([]byte(defaults), &in.Settings); err != nil {
			return nil, err
		}
	}
	if err := in.check(); err != nil {
		return nil, err
	}
	id := newID()
	set, _ := json.Marshal(in.Settings)
	err := s.db.Tx(c.R.Context(), func(tx *sql.Tx) error {
		_, err := tx.Exec(`INSERT INTO events(id,org_id,slug,title,description,venue,starts_at,ends_at,deadline,capacity,status,settings,created_at)
			VALUES(?,?,?,?,?,?,?,?,?,?,'draft',?,?)`, id, c.OrgID, slugify(in.Title), in.Title, in.Description, in.Venue, in.StartsAt, in.EndsAt, in.Deadline, in.Capacity, string(set), now())
		if err != nil {
			return err
		}
		return c.audit(tx, "event.create", id, in.Title)
	})
	return map[string]string{"id": id}, err
}

func (s *Server) handleGetEvent(c *Ctx) (any, error) {
	if c.Role == "volunteer" || c.Role == "reviewer" {
		ev := *c.Event
		ev.Draft = Form{Sections: []Section{}}
		return ev, nil
	}
	return c.Event, nil
}

func (s *Server) handleUpdateEvent(c *Ctx) (any, error) {
	var in eventInput
	if err := c.decode(&in); err != nil {
		return nil, err
	}
	if err := in.check(); err != nil {
		return nil, err
	}
	set, _ := json.Marshal(in.Settings)
	err := s.db.Tx(c.R.Context(), func(tx *sql.Tx) error {
		if in.Status == "published" {
			if in.StartsAt == 0 {
				return fail(400, "Set a start time before publishing")
			}
			var n int
			if err := tx.QueryRow("SELECT count(*) FROM form_versions WHERE event_id=?", c.Event.ID).Scan(&n); err != nil {
				return err
			}
			if n == 0 {
				if err := publishForm(tx, c.Event.ID); err != nil {
					return err
				}
			}
		}
		if _, err := tx.Exec(`UPDATE events SET title=?,description=?,venue=?,starts_at=?,ends_at=?,deadline=?,capacity=?,status=?,settings=? WHERE id=?`,
			in.Title, in.Description, in.Venue, in.StartsAt, in.EndsAt, in.Deadline, in.Capacity, in.Status, string(set), c.Event.ID); err != nil {
			return err
		}
		if err := s.promote(tx, c.Event.ID); err != nil {
			return err
		}
		return c.audit(tx, "event.update", c.Event.ID, in.Status)
	})
	s.wake()
	return nil, err
}

func (s *Server) handleDeleteEvent(c *Ctx) (any, error) {
	return nil, s.db.Tx(c.R.Context(), func(tx *sql.Tx) error {
		if _, err := tx.Exec("DELETE FROM outbox WHERE event_id=?", c.Event.ID); err != nil {
			return err
		}
		if _, err := tx.Exec("DELETE FROM events WHERE id=?", c.Event.ID); err != nil {
			return err
		}
		return c.audit(tx, "event.delete", c.Event.ID, c.Event.Title)
	})
}

// handleSaveDraft is the builder's autosave. Nothing public changes until publish.
func (s *Server) handleSaveDraft(c *Ctx) (any, error) {
	var f Form
	if err := c.decode(&f); err != nil {
		return nil, err
	}
	if err := f.check(false); err != nil {
		return nil, err
	}
	b, _ := json.Marshal(f)
	_, err := s.db.W.Exec("UPDATE events SET draft=? WHERE id=?", string(b), c.Event.ID)
	return nil, err
}

// publishForm copies the draft into a new immutable version if it changed.
func publishForm(tx *sql.Tx, eventID string) error {
	var draft, last string
	var version int
	if err := tx.QueryRow("SELECT draft,form_version FROM events WHERE id=?", eventID).Scan(&draft, &version); err != nil {
		return err
	}
	var f Form
	if err := json.Unmarshal([]byte(draft), &f); err != nil {
		return err
	}
	if err := f.check(true); err != nil {
		return err
	}
	err := tx.QueryRow("SELECT schema FROM form_versions WHERE event_id=? AND version=?", eventID, version).Scan(&last)
	switch {
	case errors.Is(err, sql.ErrNoRows):
	case err != nil:
		return err
	case last == draft:
		return nil
	default:
		version++
	}
	if _, err := tx.Exec("INSERT INTO form_versions VALUES(?,?,?,?)", eventID, version, draft, now()); err != nil {
		return err
	}
	_, err = tx.Exec("UPDATE events SET form_version=? WHERE id=?", version, eventID)
	return err
}

func (s *Server) handlePublishForm(c *Ctx) (any, error) {
	err := s.db.Tx(c.R.Context(), func(tx *sql.Tx) error {
		if err := publishForm(tx, c.Event.ID); err != nil {
			return err
		}
		return c.audit(tx, "form.publish", c.Event.ID, "")
	})
	return nil, err
}

func formVersions(q interface {
	Query(string, ...any) (*sql.Rows, error)
}, eventID string) (map[int]Form, error) {
	rs, err := q.Query("SELECT version,schema FROM form_versions WHERE event_id=?", eventID)
	if err != nil {
		return nil, err
	}
	defer rs.Close()
	out := map[int]Form{}
	for rs.Next() {
		var v int
		var raw string
		var f Form
		if err := rs.Scan(&v, &raw); err != nil {
			return nil, err
		}
		if err := json.Unmarshal([]byte(raw), &f); err != nil {
			return nil, err
		}
		out[v] = f
	}
	return out, rs.Err()
}

func (s *Server) handleImportGForm(c *Ctx) (any, error) {
	var in map[string]any
	d := json.NewDecoder(c.R.Body)
	if err := d.Decode(&in); err != nil {
		return nil, fail(400, "That file is not JSON")
	}
	return importGoogleForm(in)
}
