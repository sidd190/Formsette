package app

import (
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/http"
	"path/filepath"
	"slices"
	"strings"
)

const (
	maxFile  = 5 << 20
	maxFiles = 3
)

// holdsSeat lists states that count against capacity.
const holdsSeat = "('submitted','shortlisted','accepted')"

type person struct {
	Name       string         `json:"name"`
	Email      string         `json:"email"`
	Enrollment string         `json:"enrollment"`
	Phone      string         `json:"phone"`
	Answers    map[string]any `json:"answers"`
}

func (p *person) check() (err error) {
	if p.Name, err = checkName(p.Name, "Your name"); err != nil {
		return &apiError{Code: 422, Msg: "Check the highlighted answers", Fields: map[string]string{"name": "Enter your name"}}
	}
	if p.Email, err = normEmail(p.Email); err != nil {
		return &apiError{Code: 422, Msg: "Check the highlighted answers", Fields: map[string]string{"email": "Enter a valid email address"}}
	}
	return p.checkNumbers()
}

func (p *person) checkNumbers() error {
	p.Enrollment = strings.ToUpper(strings.TrimSpace(p.Enrollment))
	p.Phone = strings.TrimSpace(p.Phone)
	if len(p.Enrollment) > 30 || len(p.Phone) > 20 || strings.Trim(p.Phone, "+0123456789 -()") != "" {
		return &apiError{Code: 422, Msg: "Check the highlighted answers", Fields: map[string]string{"phone": "Check the number"}}
	}
	return nil
}

type upload struct {
	field, name, mime string
	data              []byte
}

// readSubmission accepts JSON, or multipart with a "data" JSON part plus one part per file question.
func readSubmission(c *Ctx, v any) ([]upload, error) {
	ct, _, _ := mime.ParseMediaType(c.R.Header.Get("Content-Type"))
	if ct != "multipart/form-data" {
		return nil, c.decode(v)
	}
	if err := c.R.ParseMultipartForm(8 << 20); err != nil {
		var tooBig *http.MaxBytesError
		if errors.As(err, &tooBig) {
			return nil, err
		}
		return nil, fail(400, "Could not read the upload")
	}
	d := json.NewDecoder(strings.NewReader(c.R.FormValue("data")))
	d.DisallowUnknownFields()
	if err := d.Decode(v); err != nil {
		return nil, fail(400, "Invalid request body")
	}
	var out []upload
	for field, hs := range c.R.MultipartForm.File {
		if len(out) == maxFiles {
			return nil, fail(400, "Too many files")
		}
		f, err := hs[0].Open()
		if err != nil {
			return nil, err
		}
		data, err := io.ReadAll(io.LimitReader(f, maxFile+1))
		f.Close()
		if err != nil {
			return nil, err
		}
		if len(data) > maxFile {
			return nil, &apiError{Code: 422, Msg: "Check the highlighted answers", Fields: map[string]string{field: "Keep files under 5 MB"}}
		}
		kind := http.DetectContentType(data)
		if !slices.Contains([]string{"application/pdf", "image/png", "image/jpeg", "image/webp", "application/zip"}, kind) {
			return nil, &apiError{Code: 422, Msg: "Check the highlighted answers", Fields: map[string]string{field: "Upload a PDF, image or zipped document"}}
		}
		out = append(out, upload{field, filepath.Base(hs[0].Filename), kind, data})
	}
	return out, nil
}

// handlePublicClub lists what a club has open to the public, so people can find events without a direct link.
func (s *Server) handlePublicClub(c *Ctx) (any, error) {
	var id, name string
	err := s.db.R.QueryRow("SELECT id,name FROM orgs WHERE slug=?", c.R.PathValue("slug")).Scan(&id, &name)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, errNotFound
	} else if err != nil {
		return nil, err
	}
	events, err := rows(s.db.R, `SELECT slug,title,venue,starts_at AS startsAt FROM events
		WHERE org_id=? AND status='published' AND max(starts_at,ends_at)>? ORDER BY starts_at`, id, now()-86400)
	return map[string]any{"name": name, "events": events}, err
}

func (s *Server) publicEvent(c *Ctx) (*Event, error) {
	ev, err := s.loadEvent("slug=?", c.R.PathValue("slug"))
	if err != nil {
		return nil, err
	}
	if ev.Status == "draft" {
		return nil, errNotFound
	}
	return ev, nil
}

func (s *Server) latestForm(q querier, ev *Event) (Form, error) {
	f := Form{Sections: []Section{}}
	var raw string
	err := q.QueryRow("SELECT schema FROM form_versions WHERE event_id=? AND version=?", ev.ID, ev.FormVersion).Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return f, nil
	} else if err != nil {
		return f, err
	}
	return f, json.Unmarshal([]byte(raw), &f)
}

func (s *Server) handlePublicEvent(c *Ctx) (any, error) {
	ev, err := s.publicEvent(c)
	if err != nil {
		return nil, err
	}
	form, err := s.latestForm(s.db.R, ev)
	if err != nil {
		return nil, err
	}
	var taken int
	var org string
	if err := s.db.R.QueryRow("SELECT (SELECT count(*) FROM registrations WHERE event_id=? AND state IN "+holdsSeat+"), name FROM orgs WHERE id=?", ev.ID, ev.OrgID).Scan(&taken, &org); err != nil {
		return nil, err
	}
	left := -1
	if ev.Capacity > 0 {
		left = max(0, ev.Capacity-taken)
	}
	open := ev.Status == "published" && (ev.Deadline == 0 || now() <= ev.Deadline) && (left != 0 || ev.Settings.Waitlist)
	return map[string]any{"slug": ev.Slug, "org": org, "title": ev.Title, "description": ev.Description, "venue": ev.Venue,
		"startsAt": ev.StartsAt, "endsAt": ev.EndsAt, "deadline": ev.Deadline, "seatsLeft": left, "open": open,
		"waitlist": ev.Settings.Waitlist, "shortlisting": ev.Settings.Shortlisting, "form": form}, nil
}

type regResult struct {
	ID    string `json:"id"`
	State string `json:"state"`
	Token string `json:"token"`
}

func addHistory(q execer, regID, actor, what, note string) error {
	_, err := q.Exec("INSERT INTO history(reg_id,actor,what,note,at) VALUES(?,?,?,?,?)", regID, actor, what, note, now())
	return err
}

func saveFiles(tx *sql.Tx, eventID, regID string, files []upload, keep map[string]any) error {
	for _, f := range files {
		if _, ok := keep[f.field]; !ok {
			continue
		}
		if _, err := tx.Exec("DELETE FROM files WHERE reg_id=? AND field=?", regID, f.field); err != nil {
			return err
		}
		if _, err := tx.Exec("INSERT INTO files VALUES(?,?,?,?,?,?,?,?)", newID(), eventID, regID, f.field, f.name, f.mime, f.data, now()); err != nil {
			return err
		}
	}
	return nil
}

var stateLine = map[string]string{
	"submitted":  "We have your registration. The organizers will write after they go through the list.",
	"accepted":   "Your place is confirmed. Your ticket is behind the link below.",
	"waitlisted": "The event is full, so you are on the waitlist. We will mail you if a place opens.",
}

func (s *Server) confirmation(tx *sql.Tx, ev *Event, regID, name, email, state string) error {
	link := s.manageLink(regID, email)
	ics := ""
	if state == "accepted" {
		ics = icsFor(ev, regID, "")
	}
	return queueMail(tx, mailMsg{OrgID: ev.OrgID, EventID: ev.ID, RegID: regID, To: email, Subject: "Registered: " + ev.Title, ICS: ics,
		Body: "Hi " + name + ",\n\n" + stateLine[state] + "\n\nSee, change or cancel your registration:\n" + link + "\n\nDo not forward this link."})
}

func (s *Server) handleRegister(c *Ctx) (any, error) {
	ev, err := s.publicEvent(c)
	if err != nil {
		return nil, err
	}
	// Generous per-address limit: a whole campus can sit behind one NAT.
	if !s.lim.allow("reg:"+s.clientIP(c.R), 600) {
		return nil, fail(429, "Too many registrations from this network, try again in a minute")
	}
	var in struct {
		person
		Key string `json:"idempotencyKey"`
	}
	files, err := readSubmission(c, &in)
	if err != nil {
		return nil, err
	}
	if len(in.Key) < 16 || len(in.Key) > 80 {
		return nil, fail(400, "Missing idempotency key")
	}
	if err := in.person.check(); err != nil {
		return nil, err
	}
	var res regResult
	var duplicate bool
	err = s.db.Tx(c.R.Context(), func(tx *sql.Tx) error {
		// Re-read inside the write lock so capacity and status cannot race.
		ev, err := scanEvent(tx.QueryRow("SELECT "+eventCols+" FROM events WHERE id=?", ev.ID))
		if err != nil {
			return err
		}
		var email string
		err = tx.QueryRow("SELECT id,state,email FROM registrations WHERE event_id=? AND idem=?", ev.ID, in.Key).Scan(&res.ID, &res.State, &email)
		if err == nil {
			res.Token = s.manageToken(res.ID, email)
			return nil
		} else if !errors.Is(err, sql.ErrNoRows) {
			return err
		}
		if ev.Status != "published" || (ev.Deadline != 0 && now() > ev.Deadline) {
			return fail(409, "Registration for this event is closed")
		}
		var oldID, oldState, oldName string
		err = tx.QueryRow("SELECT id,state,name FROM registrations WHERE event_id=? AND email=?", ev.ID, in.Email).Scan(&oldID, &oldState, &oldName)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return err
		}
		if oldID != "" && oldState != "cancelled" {
			duplicate = true
			// Someone repeating a stranger's address must not be able to flood it.
			if !s.lim.allow("again:"+in.Email, 3) {
				return nil
			}
			return s.confirmation(tx, ev, oldID, oldName, in.Email, mailState(oldState))
		}
		form, err := s.latestForm(tx, ev)
		if err != nil {
			return err
		}
		names := map[string]string{}
		for _, f := range files {
			names[f.field] = f.name
		}
		answers, bad := form.Validate(in.Answers, names)
		if len(bad) > 0 {
			return &apiError{Code: 422, Msg: "Check the highlighted answers", Fields: bad}
		}
		again, err := matchesRejected(tx, ev.ID, in.Enrollment, in.Phone)
		if err != nil {
			return err
		}
		note := ""
		if again {
			note = rejectedMatch
		}
		res.State = "accepted"
		if ev.Settings.Shortlisting || again { // an organizer decides, not the form
			res.State = "submitted"
		}
		if ev.Capacity > 0 {
			var taken int
			if err := tx.QueryRow("SELECT count(*) FROM registrations WHERE event_id=? AND state IN "+holdsSeat, ev.ID).Scan(&taken); err != nil {
				return err
			}
			if taken >= ev.Capacity {
				if !ev.Settings.Waitlist {
					return fail(409, "This event is full")
				}
				res.State = "waitlisted"
			}
		}
		b, _ := json.Marshal(answers)
		if oldID != "" {
			res.ID = oldID
			if _, err := tx.Exec("DELETE FROM files WHERE reg_id=?", oldID); err != nil {
				return err
			}
			_, err = tx.Exec("UPDATE registrations SET name=?,enrollment=?,phone=?,answers=?,form_version=?,state=?,rsvp='',idem=?,updated_at=? WHERE id=?",
				in.Name, in.Enrollment, in.Phone, string(b), ev.FormVersion, res.State, in.Key, now(), oldID)
		} else {
			res.ID = newID()
			_, err = tx.Exec("INSERT INTO registrations(id,org_id,event_id,name,email,enrollment,phone,answers,form_version,state,idem,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
				res.ID, ev.OrgID, ev.ID, in.Name, in.Email, in.Enrollment, in.Phone, string(b), ev.FormVersion, res.State, in.Key, now(), now())
		}
		if err != nil {
			return err
		}
		res.Token = s.manageToken(res.ID, in.Email)
		if err := saveFiles(tx, ev.ID, res.ID, files, answers); err != nil {
			return err
		}
		if err := addHistory(tx, res.ID, "registrant", res.State, note); err != nil {
			return err
		}
		if err := queueHooks(tx, ev.OrgID, ev.ID, "registration.created", map[string]any{"registration": res.ID, "state": res.State}); err != nil {
			return err
		}
		return s.confirmation(tx, ev, res.ID, in.Name, in.Email, res.State)
	})
	if err != nil {
		return nil, err
	}
	s.wake()
	if duplicate {
		return nil, fail(409, "This email is already registered. We sent its link again.")
	}
	return res, nil
}

const rejectedMatch = "same enrollment or phone number as someone not selected"

// matchesRejected reports whether the enrollment or phone number belongs to someone turned down for this event.
// The public answer must not say so: anyone could type a classmate's number to learn their result.
func matchesRejected(tx *sql.Tx, eventID, enrollment, phone string) (bool, error) {
	mine := dupKeys(&Response{Enrollment: enrollment, Phone: phone})
	if len(mine) == 0 {
		return false, nil
	}
	rs, err := tx.Query("SELECT enrollment,phone FROM registrations WHERE event_id=? AND state='rejected'", eventID)
	if err != nil {
		return false, err
	}
	defer rs.Close()
	for rs.Next() {
		var r Response
		if err := rs.Scan(&r.Enrollment, &r.Phone); err != nil {
			return false, err
		}
		for _, k := range dupKeys(&r) {
			if slices.Contains(mine, k) {
				return true, nil
			}
		}
	}
	return false, rs.Err()
}

func mailState(state string) string {
	if _, ok := stateLine[state]; ok {
		return state
	}
	return "submitted"
}

// promote moves the oldest waitlisted people into free seats.
func (s *Server) promote(tx *sql.Tx, eventID string) error {
	ev, err := scanEvent(tx.QueryRow("SELECT "+eventCols+" FROM events WHERE id=?", eventID))
	if err != nil || ev.Status == "closed" || !ev.Settings.Waitlist {
		return err
	}
	for {
		var taken int
		if err := tx.QueryRow("SELECT count(*) FROM registrations WHERE event_id=? AND state IN "+holdsSeat, ev.ID).Scan(&taken); err != nil {
			return err
		}
		if ev.Capacity > 0 && taken >= ev.Capacity {
			return nil
		}
		var id, name, email, enrollment, phone string
		err := tx.QueryRow("SELECT id,name,email,enrollment,phone FROM registrations WHERE event_id=? AND state='waitlisted' ORDER BY created_at, rowid LIMIT 1", ev.ID).Scan(&id, &name, &email, &enrollment, &phone)
		if errors.Is(err, sql.ErrNoRows) {
			return nil
		} else if err != nil {
			return err
		}
		again, err := matchesRejected(tx, ev.ID, enrollment, phone)
		if err != nil {
			return err
		}
		state := "accepted"
		if ev.Settings.Shortlisting || again {
			state = "submitted"
		}
		if _, err := tx.Exec("UPDATE registrations SET state=?,updated_at=? WHERE id=?", state, now(), id); err != nil {
			return err
		}
		if err := addHistory(tx, id, "system", state, "a seat opened"); err != nil {
			return err
		}
		if err := queueHooks(tx, ev.OrgID, ev.ID, "registration.state", map[string]any{"registration": id, "state": state}); err != nil {
			return err
		}
		if email != "" {
			if err := s.confirmation(tx, ev, id, name, email, state); err != nil {
				return err
			}
		}
	}
}
