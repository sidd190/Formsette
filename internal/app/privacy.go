package app

import (
	"context"
	"database/sql"
	"os"
)

// erase removes everything personal and leaves an anonymous row so counts stay right.
func erase(tx *sql.Tx, regID string) error {
	for _, q := range []string{
		"DELETE FROM files WHERE reg_id=?",
		"DELETE FROM reviews WHERE reg_id=?",
		"DELETE FROM history WHERE reg_id=?",
		"DELETE FROM outbox WHERE reg_id=?",
		"UPDATE attendance SET reason='' WHERE reg_id=?",
		// A replayed gate operation must not give the name back.
		`UPDATE ops SET result=json_remove(result,'$.name') WHERE event_id=(SELECT event_id FROM registrations WHERE id=?1) AND json_extract(result,'$.reg')=?1`,
		"UPDATE registrations SET name='Erased',email='',enrollment='',phone='',answers='{}',idem=NULL,state=CASE WHEN EXISTS(SELECT 1 FROM attendance a WHERE a.reg_id=registrations.id AND a.in_at>0) THEN state ELSE 'cancelled' END WHERE id=?",
	} {
		if _, err := tx.Exec(q, regID); err != nil {
			return err
		}
	}
	return nil
}

// handleMineExport gives a person everything held about them for this event.
func (s *Server) handleMineExport(c *Ctx) (any, error) {
	m, err := s.registrant(c)
	if err != nil {
		return nil, err
	}
	out := map[string]any{"event": m.ev.Title}
	for key, q := range map[string]string{
		"registration": "SELECT name,email,enrollment,phone,answers,state,rsvp,walk_in,created_at,updated_at FROM registrations WHERE id=?",
		"history":      "SELECT what,at FROM history WHERE reg_id=? ORDER BY id",
		"attendance":   "SELECT in_at,out_at,gate,override,reason FROM attendance WHERE reg_id=?",
		"files":        "SELECT field,name,created_at FROM files WHERE reg_id=?",
		"messages":     "SELECT subject,state,created_at,sent_at FROM outbox WHERE reg_id=?",
	} {
		if out[key], err = rows(s.db.R, q, m.id); err != nil {
			return nil, err
		}
	}
	c.W.Header().Set("Content-Disposition", `attachment; filename="my-data.json"`)
	return out, nil
}

func (s *Server) handleMineErase(c *Ctx) (any, error) {
	m, err := s.registrant(c)
	if err != nil {
		return nil, err
	}
	err = s.db.Tx(c.R.Context(), func(tx *sql.Tx) error {
		if err := erase(tx, m.id); err != nil {
			return err
		}
		c.OrgID = m.ev.OrgID
		if err := c.audit(tx, "registrant.erase", m.id, ""); err != nil {
			return err
		}
		return s.promote(tx, m.eventID)
	})
	s.wake()
	return nil, err
}

// sweep applies each event's retention period and drops expired sessions and links.
func (s *Server) sweep(ctx context.Context) error {
	due, err := rows(s.db.R, `SELECT r.id FROM registrations r JOIN events e ON e.id=r.event_id
		WHERE r.name<>'Erased' AND json_extract(e.settings,'$.retentionDays')>0
		AND max(e.ends_at,e.starts_at)>0 AND max(e.ends_at,e.starts_at)+json_extract(e.settings,'$.retentionDays')*86400<?`, now())
	if err != nil {
		return err
	}
	return s.db.Tx(ctx, func(tx *sql.Tx) error {
		for _, r := range due {
			if err := erase(tx, r["id"].(string)); err != nil {
				return err
			}
		}
		for _, q := range []string{"DELETE FROM sessions WHERE expires_at<?", "DELETE FROM login_tokens WHERE expires_at<?"} {
			if _, err := tx.Exec(q, now()); err != nil {
				return err
			}
		}
		_, err := tx.Exec("DELETE FROM outbox WHERE state<>'queued' AND created_at<?", now()-90*86400)
		return err
	})
}

// Backup writes a consistent copy while the server is running.
func Backup(dbPath, out string) error {
	if _, err := os.Stat(dbPath); err != nil {
		return err // never "back up" a database that openDB would have to invent
	}
	db, err := openDB(dbPath)
	if err != nil {
		return err
	}
	defer db.Close()
	_, err = db.W.Exec("VACUUM INTO ?", out)
	return err
}
