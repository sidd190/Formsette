package app

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"mime"
	"slices"
	"strings"
)

var states = []string{"submitted", "waitlisted", "shortlisted", "accepted", "rejected", "cancelled"}

// blind reports whether this caller must not see who the applicants are.
func (c *Ctx) blind() bool { return c.Role == "reviewer" && c.Event.Settings.BlindReview }

type Response struct {
	ID          string          `json:"id"`
	Name        string          `json:"name"`
	Email       string          `json:"email"`
	Enrollment  string          `json:"enrollment"`
	Phone       string          `json:"phone"`
	State       string          `json:"state"`
	RSVP        string          `json:"rsvp"`
	WalkIn      bool            `json:"walkIn"`
	Version     int             `json:"version"`
	Answers     json.RawMessage `json:"answers"`
	CreatedAt   int64           `json:"createdAt"`
	Score       *float64        `json:"score"`
	Reviews     int             `json:"reviews"`
	MyRecommend string          `json:"myRecommend"`
	Duplicates  []string        `json:"duplicates"` // what else matches another registration
}

func (s *Server) responses(eventID, userID string) ([]*Response, error) {
	rs, err := s.db.R.Query(`SELECT r.id,r.name,r.email,r.enrollment,r.phone,r.state,r.rsvp,r.walk_in,r.form_version,r.answers,r.created_at,
		(SELECT avg(total) FROM reviews v WHERE v.reg_id=r.id), (SELECT count(*) FROM reviews v WHERE v.reg_id=r.id),
		coalesce((SELECT recommend FROM reviews v WHERE v.reg_id=r.id AND v.user_id=?),'')
		FROM registrations r WHERE r.event_id=? ORDER BY r.created_at, r.rowid`, userID, eventID)
	if err != nil {
		return nil, err
	}
	defer rs.Close()
	out := []*Response{}
	seen := map[string][]*Response{}
	for rs.Next() {
		r := &Response{Duplicates: []string{}}
		var answers string
		if err := rs.Scan(&r.ID, &r.Name, &r.Email, &r.Enrollment, &r.Phone, &r.State, &r.RSVP, &r.WalkIn, &r.Version, &answers, &r.CreatedAt, &r.Score, &r.Reviews, &r.MyRecommend); err != nil {
			return nil, err
		}
		r.Answers = json.RawMessage(answers)
		out = append(out, r)
		for _, k := range dupKeys(r) {
			seen[k] = append(seen[k], r)
		}
	}
	for key, group := range seen {
		if len(group) < 2 {
			continue
		}
		what, _, _ := strings.Cut(key, ":")
		for _, r := range group {
			if !slices.Contains(r.Duplicates, what) {
				r.Duplicates = append(r.Duplicates, what)
			}
		}
	}
	return out, rs.Err()
}

func dupKeys(r *Response) []string {
	var keys []string
	if r.State == "cancelled" {
		return nil
	}
	if r.Enrollment != "" {
		keys = append(keys, "enrollment:"+strings.Join(strings.Fields(r.Enrollment), ""))
	}
	digits := strings.Map(func(c rune) rune {
		if c >= '0' && c <= '9' {
			return c
		}
		return -1
	}, r.Phone)
	if len(digits) >= 10 {
		keys = append(keys, "phone:"+digits[len(digits)-10:])
	}
	if n := strings.Join(strings.Fields(strings.ToLower(r.Name)), " "); n != "" {
		keys = append(keys, "name:"+n)
	}
	return keys
}

// redact strips identity from a response for blind review.
func redact(r *Response, n int, forms map[int]Form) {
	r.Name, r.Email, r.Enrollment, r.Phone, r.Duplicates = fmt.Sprintf("Applicant %d", n), "", "", "", []string{}
	var a map[string]any
	json.Unmarshal(r.Answers, &a)
	for _, sec := range forms[r.Version].Sections {
		for _, q := range sec.Fields {
			if q.Identifying || q.Type == "file" {
				delete(a, q.ID)
			}
		}
	}
	r.Answers, _ = json.Marshal(a)
}

func (s *Server) handleResponses(c *Ctx) (any, error) {
	list, err := s.responses(c.Event.ID, c.User.ID)
	if err != nil {
		return nil, err
	}
	forms, err := formVersions(s.db.R, c.Event.ID)
	if err != nil {
		return nil, err
	}
	if c.blind() {
		for i, r := range list {
			redact(r, i+1, forms)
			r.Score = nil // no anchoring on other reviewers
		}
	}
	return map[string]any{"responses": list, "forms": forms, "blind": c.blind()}, nil
}

// regInEvent guards every per-registration route against ids from elsewhere.
func regInEvent(q querier, c *Ctx) (id, state string, err error) {
	id = c.R.PathValue("reg")
	err = q.QueryRow("SELECT state FROM registrations WHERE id=? AND event_id=?", id, c.Event.ID).Scan(&state)
	if errors.Is(err, sql.ErrNoRows) {
		err = errNotFound
	}
	return
}

func (s *Server) handleResponseDetail(c *Ctx) (any, error) {
	id, _, err := regInEvent(s.db.R, c)
	if err != nil {
		return nil, err
	}
	reviews, err := rows(s.db.R, "SELECT v.user_id,u.email,v.scores,v.total,v.note,v.recommend,v.updated_at FROM reviews v JOIN users u ON u.id=v.user_id WHERE v.reg_id=? AND (?<>'reviewer' OR v.user_id=?)", id, c.Role, c.User.ID)
	if err != nil {
		return nil, err
	}
	out := map[string]any{"reviews": reviews, "history": []any{}, "files": []any{}}
	if c.blind() {
		return out, nil
	}
	if out["history"], err = rows(s.db.R, "SELECT actor,what,note,at FROM history WHERE reg_id=? ORDER BY id", id); err != nil {
		return nil, err
	}
	out["files"], err = rows(s.db.R, "SELECT id,field,name FROM files WHERE reg_id=?", id)
	return out, err
}

func (s *Server) handleFile(c *Ctx) (any, error) {
	if c.blind() {
		return nil, fail(403, "Files are hidden during blind review")
	}
	var name string
	var data []byte
	err := s.db.R.QueryRow("SELECT name,data FROM files WHERE id=? AND event_id=?", c.R.PathValue("file"), c.Event.ID).Scan(&name, &data)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, errNotFound
	} else if err != nil {
		return nil, err
	}
	// Always a download: uploaded content never renders on this origin.
	c.W.Header().Set("Content-Type", "application/octet-stream")
	c.W.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": name}))
	_, err = c.W.Write(data)
	return raw, err
}

func (s *Server) handleReview(c *Ctx) (any, error) {
	var in struct {
		Scores          map[string]int
		Note, Recommend string
	}
	if err := c.decode(&in); err != nil {
		return nil, err
	}
	if len(in.Note) > 4000 || !slices.Contains([]string{"", "yes", "no", "maybe"}, in.Recommend) {
		return nil, fail(400, "Check the review")
	}
	total, maxTotal := 0, 0
	clean := map[string]int{}
	for _, cr := range c.Event.Settings.Rubric {
		maxTotal += cr.Max
		if v, ok := in.Scores[cr.Name]; ok {
			if v < 0 || v > cr.Max {
				return nil, fail(400, fmt.Sprintf("%s is scored out of %d", cr.Name, cr.Max))
			}
			clean[cr.Name] = v
			total += v
		}
	}
	// Totals are a percentage so averages stay comparable when the rubric changes.
	pct := 0.0
	if maxTotal > 0 {
		pct = float64(total) * 100 / float64(maxTotal)
	}
	b, _ := json.Marshal(clean)
	return nil, s.db.Tx(c.R.Context(), func(tx *sql.Tx) error {
		id, _, err := regInEvent(tx, c)
		if err != nil {
			return err
		}
		_, err = tx.Exec(`INSERT INTO reviews VALUES(?,?,?,?,?,?,?) ON CONFLICT(reg_id,user_id) DO UPDATE SET scores=excluded.scores,total=excluded.total,note=excluded.note,recommend=excluded.recommend,updated_at=excluded.updated_at`,
			id, c.User.ID, string(b), pct, in.Note, in.Recommend, now())
		return err
	})
}

// handleBulkState moves many registrations at once. Reviewers may only shortlist or undo that.
func (s *Server) handleBulkState(c *Ctx) (any, error) {
	var in struct {
		IDs         []string
		State, Note string
	}
	if err := c.decode(&in); err != nil {
		return nil, err
	}
	if !slices.Contains(states, in.State) || len(in.IDs) > 5000 || len(in.Note) > 500 {
		return nil, fail(400, "Check the selection")
	}
	reviewer := c.Role == "reviewer"
	if reviewer && in.State != "shortlisted" && in.State != "submitted" {
		return nil, fail(403, "Reviewers can shortlist, not accept or reject")
	}
	changed, skipped := 0, 0
	err := s.db.Tx(c.R.Context(), func(tx *sql.Tx) error {
		for _, id := range in.IDs {
			var old, email string
			err := tx.QueryRow("SELECT state,email FROM registrations WHERE id=? AND event_id=?", id, c.Event.ID).Scan(&old, &email)
			if errors.Is(err, sql.ErrNoRows) {
				return errNotFound
			} else if err != nil {
				return err
			}
			// Erased rows stay cancelled.
			if old == in.State || email == "" && in.State != "cancelled" || reviewer && old != "submitted" && old != "shortlisted" {
				skipped++
				continue
			}
			if _, err := tx.Exec("UPDATE registrations SET state=?,updated_at=? WHERE id=?", in.State, now(), id); err != nil {
				return err
			}
			if err := addHistory(tx, id, c.User.Email, in.State, in.Note); err != nil {
				return err
			}
			if err := queueHooks(tx, c.OrgID, c.Event.ID, "registration.state", map[string]any{"registration": id, "state": in.State}); err != nil {
				return err
			}
			changed++
		}
		if in.State == "rejected" || in.State == "cancelled" {
			if err := s.promote(tx, c.Event.ID); err != nil {
				return err
			}
		}
		return c.audit(tx, "response.state", c.Event.ID, fmt.Sprintf("%d to %s", changed, in.State))
	})
	s.wake()
	return map[string]int{"changed": changed, "skipped": skipped}, err
}

// handleEditResponse lets an organizer correct what a registrant entered. The email stays: their link is tied to it.
func (s *Server) handleEditResponse(c *Ctx) (any, error) {
	var in struct {
		Name, Enrollment, Phone, Reason string
		Answers                         map[string]any
	}
	if err := c.decode(&in); err != nil {
		return nil, err
	}
	return nil, s.db.Tx(c.R.Context(), func(tx *sql.Tx) error {
		id, _, err := regInEvent(tx, c)
		if err != nil {
			return err
		}
		reason := strings.TrimSpace(in.Reason)
		if reason == "" || len(reason) > 300 {
			return fail(400, "A correction needs a reason")
		}
		var name, email, oldAnswers string
		var version int
		if err := tx.QueryRow("SELECT name,email,answers,form_version FROM registrations WHERE id=?", id).Scan(&name, &email, &oldAnswers, &version); err != nil {
			return err
		}
		if name == "Erased" && email == "" {
			return fail(409, "This person's data was erased")
		}
		p := person{Enrollment: in.Enrollment, Phone: in.Phone}
		if p.Name, err = checkName(in.Name, "Name"); err != nil {
			return err
		}
		if err := p.checkNumbers(); err != nil {
			return err
		}
		var old map[string]any
		if err := json.Unmarshal([]byte(oldAnswers), &old); err != nil {
			return err
		}
		if in.Answers == nil {
			in.Answers = old
		}
		// Answers are checked against the version they were given under.
		forms, err := formVersions(tx, c.Event.ID)
		if err != nil {
			return err
		}
		files, err := rows(tx, "SELECT field,name FROM files WHERE reg_id=?", id)
		if err != nil {
			return err
		}
		names := map[string]string{}
		for _, f := range files {
			names[f["field"].(string)] = f["name"].(string)
		}
		answers, bad := forms[version].Validate(in.Answers, names)
		// A walk-in never answered the form: do not demand it now.
		for q, msg := range bad {
			if msg == requiredMsg && old[q] == nil {
				delete(bad, q)
			}
		}
		if len(bad) > 0 {
			return &apiError{Code: 422, Msg: "Check the highlighted answers", Fields: bad}
		}
		b, _ := json.Marshal(answers)
		if _, err := tx.Exec("UPDATE registrations SET name=?,enrollment=?,phone=?,answers=?,updated_at=? WHERE id=?", p.Name, p.Enrollment, p.Phone, string(b), now(), id); err != nil {
			return err
		}
		if err := addHistory(tx, id, c.User.Email, "corrected", reason); err != nil {
			return err
		}
		return c.audit(tx, "response.edit", id, reason)
	})
}

func (s *Server) handleDeleteResponse(c *Ctx) (any, error) {
	err := s.db.Tx(c.R.Context(), func(tx *sql.Tx) error {
		id, _, err := regInEvent(tx, c)
		if err != nil {
			return err
		}
		if err := erase(tx, id); err != nil {
			return err
		}
		if err := s.promote(tx, c.Event.ID); err != nil {
			return err
		}
		return c.audit(tx, "response.erase", id, "")
	})
	s.wake()
	return nil, err
}
