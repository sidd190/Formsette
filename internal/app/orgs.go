package app

import (
	"database/sql"
	"encoding/json"
	"errors"
	"regexp"
	"slices"
	"strings"
)

var roles = allowed[pMember]

var slugJunk = regexp.MustCompile(`[^a-z0-9]+`)

func slugify(s string) string {
	s = strings.Trim(slugJunk.ReplaceAllString(strings.ToLower(s), "-"), "-")
	if len(s) > 40 {
		s = strings.Trim(s[:40], "-")
	}
	if s == "" {
		s = "x"
	}
	return s + "-" + strings.ToLower(newID()[:5])
}

func checkName(s string, what string) (string, error) {
	s = strings.TrimSpace(s)
	if s == "" || len(s) > 160 {
		return "", fail(400, what+" is required, up to 160 characters")
	}
	return s, nil
}

func (s *Server) handleCreateOrg(c *Ctx) (any, error) {
	if !c.User.InstanceAdmin {
		return nil, fail(403, "Only the server admin can create organizations")
	}
	var in struct{ Name string }
	if err := c.decode(&in); err != nil {
		return nil, err
	}
	name, err := checkName(in.Name, "Name")
	if err != nil {
		return nil, err
	}
	id := newID()
	err = s.db.Tx(c.R.Context(), func(tx *sql.Tx) error {
		if _, err := tx.Exec("INSERT INTO orgs(id,name,slug,created_at) VALUES(?,?,?,?)", id, name, slugify(name), now()); err != nil {
			return err
		}
		if _, err := tx.Exec("INSERT INTO members VALUES(?,?,'owner')", id, c.User.ID); err != nil {
			return err
		}
		c.OrgID = id
		return c.audit(tx, "org.create", id, name)
	})
	return map[string]string{"id": id}, err
}

func (s *Server) handleGetOrg(c *Ctx) (any, error) {
	var name, slug, defaults string
	if err := s.db.R.QueryRow("SELECT name,slug,defaults FROM orgs WHERE id=?", c.OrgID).Scan(&name, &slug, &defaults); err != nil {
		return nil, err
	}
	return map[string]any{"id": c.OrgID, "name": name, "slug": slug, "role": c.Role, "defaults": json.RawMessage(defaults)}, nil
}

func (s *Server) handleUpdateOrg(c *Ctx) (any, error) {
	var in struct {
		Name     string
		Defaults Settings
	}
	if err := c.decode(&in); err != nil {
		return nil, err
	}
	name, err := checkName(in.Name, "Name")
	if err != nil {
		return nil, err
	}
	if err := in.Defaults.check(); err != nil {
		return nil, err
	}
	b, _ := json.Marshal(in.Defaults)
	if _, err := s.db.W.Exec("UPDATE orgs SET name=?,defaults=? WHERE id=?", name, string(b), c.OrgID); err != nil {
		return nil, err
	}
	return nil, c.audit(s.db.W, "org.update", c.OrgID, name)
}

func (s *Server) handleListMembers(c *Ctx) (any, error) {
	ms, err := rows(s.db.R, `SELECT u.id, u.email, u.name, m.role,
		(SELECT group_concat(event_id) FROM member_events e WHERE e.org_id=m.org_id AND e.user_id=m.user_id) AS events
		FROM members m JOIN users u ON u.id=m.user_id WHERE m.org_id=? ORDER BY u.email`, c.OrgID)
	return map[string]any{"members": ms}, err
}

func privileged(role string) bool { return role == "owner" || role == "admin" }

// handlePutMember adds or changes a member. Only owners may touch owners and admins.
func (s *Server) handlePutMember(c *Ctx) (any, error) {
	var in struct {
		Email, Role string
		Events      []string
	}
	if err := c.decode(&in); err != nil {
		return nil, err
	}
	email, err := normEmail(in.Email)
	if err != nil {
		return nil, err
	}
	if !slices.Contains(roles, in.Role) {
		return nil, fail(400, "Unknown role")
	}
	err = s.db.Tx(c.R.Context(), func(tx *sql.Tx) error {
		uid, err := ensureUser(tx, email, "")
		if err != nil {
			return err
		}
		var old string
		err = tx.QueryRow("SELECT role FROM members WHERE org_id=? AND user_id=?", c.OrgID, uid).Scan(&old)
		isNew := errors.Is(err, sql.ErrNoRows)
		if err != nil && !isNew {
			return err
		}
		if c.Role != "owner" && (privileged(in.Role) || privileged(old)) {
			return fail(403, "Only an owner can grant or change owner and admin roles")
		}
		if old == "owner" && in.Role != "owner" {
			if err := keepOneOwner(tx, c.OrgID); err != nil {
				return err
			}
		}
		if _, err := tx.Exec("INSERT INTO members VALUES(?,?,?) ON CONFLICT(org_id,user_id) DO UPDATE SET role=excluded.role", c.OrgID, uid, in.Role); err != nil {
			return err
		}
		if _, err := tx.Exec("DELETE FROM member_events WHERE org_id=? AND user_id=?", c.OrgID, uid); err != nil {
			return err
		}
		slices.Sort(in.Events)
		for _, ev := range slices.Compact(in.Events) {
			res, err := tx.Exec("INSERT INTO member_events SELECT ?,?,id FROM events WHERE id=? AND org_id=?", c.OrgID, uid, ev, c.OrgID)
			if err != nil {
				return err
			}
			if n, _ := res.RowsAffected(); n == 0 {
				return fail(400, "Unknown event")
			}
		}
		if isNew {
			link, err := s.newLoginToken(tx, email)
			if err != nil {
				return err
			}
			var org string
			if err := tx.QueryRow("SELECT name FROM orgs WHERE id=?", c.OrgID).Scan(&org); err != nil {
				return err
			}
			body := "You were added to " + org + " as " + in.Role + ".\n\nSign in (works once, for 30 minutes):\n" + link +
				"\n\nAfter that, ask for a new link at " + s.cfg.BaseURL + "/login"
			if err := queueMail(tx, mailMsg{OrgID: c.OrgID, To: email, Subject: "You were added to " + org, Body: body}); err != nil {
				return err
			}
		}
		return c.audit(tx, "member.set", email, in.Role)
	})
	s.wake()
	return nil, err
}

func keepOneOwner(tx *sql.Tx, org string) error {
	var n int
	if err := tx.QueryRow("SELECT count(*) FROM members WHERE org_id=? AND role='owner'", org).Scan(&n); err != nil {
		return err
	}
	if n <= 1 {
		return fail(409, "An organization needs at least one owner")
	}
	return nil
}

func (s *Server) handleRemoveMember(c *Ctx) (any, error) {
	uid := c.R.PathValue("user")
	return nil, s.db.Tx(c.R.Context(), func(tx *sql.Tx) error {
		var role string
		err := tx.QueryRow("SELECT role FROM members WHERE org_id=? AND user_id=?", c.OrgID, uid).Scan(&role)
		if errors.Is(err, sql.ErrNoRows) {
			return errNotFound
		} else if err != nil {
			return err
		}
		if c.Role != "owner" && privileged(role) {
			return fail(403, "Only an owner can remove owners and admins")
		}
		if role == "owner" {
			if err := keepOneOwner(tx, c.OrgID); err != nil {
				return err
			}
		}
		for _, q := range []string{"DELETE FROM members WHERE org_id=? AND user_id=?", "DELETE FROM member_events WHERE org_id=? AND user_id=?", "DELETE FROM api_tokens WHERE org_id=? AND user_id=?"} {
			if _, err := tx.Exec(q, c.OrgID, uid); err != nil {
				return err
			}
		}
		return c.audit(tx, "member.remove", uid, role)
	})
}

func (s *Server) handleListTokens(c *Ctx) (any, error) {
	ts, err := rows(s.db.R, "SELECT t.id,t.name,t.created_at,u.email FROM api_tokens t JOIN users u ON u.id=t.user_id WHERE t.org_id=?", c.OrgID)
	return map[string]any{"tokens": ts}, err
}

// handleCreateToken makes a token that acts as the caller, inside this organization only.
func (s *Server) handleCreateToken(c *Ctx) (any, error) {
	var in struct{ Name string }
	if err := c.decode(&in); err != nil {
		return nil, err
	}
	name, err := checkName(in.Name, "Name")
	if err != nil {
		return nil, err
	}
	tok := "fst_" + newID()
	if _, err := s.db.W.Exec("INSERT INTO api_tokens VALUES(?,?,?,?,?,?)", newID(), c.OrgID, c.User.ID, name, tokenHash(tok), now()); err != nil {
		return nil, err
	}
	return map[string]string{"token": tok}, c.audit(s.db.W, "token.create", name, "")
}

func (s *Server) handleDeleteToken(c *Ctx) (any, error) {
	return nil, s.deleteOwned(c, "DELETE FROM api_tokens WHERE id=? AND org_id=?", c.R.PathValue("token"), c.OrgID)
}

// deleteOwned runs a scoped delete and reports 404 when nothing in scope matched.
func (s *Server) deleteOwned(c *Ctx, q, id, scope string) error {
	res, err := s.db.W.Exec(q, id, scope)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return errNotFound
	}
	return c.audit(s.db.W, "delete", id, "")
}

func (s *Server) handleAudit(c *Ctx) (any, error) {
	a, err := rows(s.db.R, "SELECT actor,action,target,detail,at FROM audit WHERE org_id=? ORDER BY id DESC LIMIT 500", c.OrgID)
	return map[string]any{"audit": a}, err
}
