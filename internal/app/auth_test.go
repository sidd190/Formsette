package app

import (
	"strings"
	"testing"
)

func TestSignInPaths(t *testing.T) {
	e := newEnv(t)
	link, _ := e.s.LoginLink("Asha@Example.edu", true)
	tok := link[strings.Index(link, "#")+1:]
	c := e.anon()
	c.ok("POST", "/api/auth/use", map[string]any{"token": tok})
	e.anon().status(400, "POST", "/api/auth/use", map[string]any{"token": tok}) // single use

	c.status(400, "POST", "/api/me", map[string]any{"password": "short"})
	c.ok("POST", "/api/me", map[string]any{"name": "Asha", "password": "correct horse battery"})
	p := e.anon()
	p.status(401, "POST", "/api/auth/login", map[string]any{"email": "asha@example.edu", "password": "wrong"})
	p.status(401, "POST", "/api/auth/login", map[string]any{"email": "nobody@example.edu", "password": "wrong"})
	p.ok("POST", "/api/auth/login", map[string]any{"email": "asha@example.edu", "password": "correct horse battery"})
	if u := p.ok("GET", "/api/me", nil)["user"].(map[string]any); u["name"] != "Asha" {
		t.Fatal(u)
	}
	p.ok("POST", "/api/auth/logout", nil)
	if p.ok("GET", "/api/me", nil)["user"] != nil {
		t.Fatal("still signed in")
	}
	// Asking for a link never says whether the account exists, and creates none.
	e.anon().ok("POST", "/api/auth/link", map[string]any{"email": "stranger@example.edu"})
	var n int
	e.s.db.R.QueryRow("SELECT count(*) FROM users").Scan(&n)
	if n != 1 {
		t.Fatal("accounts", n)
	}
}

func TestMemberRoles(t *testing.T) {
	e := newEnv(t)
	owner, org := e.org("owner@a.edu", "Robotics")
	admin := e.member(owner, org, "admin@a.edu", "admin")
	org2 := e.member(owner, org, "org@a.edu", "organizer")
	p := "/api/orgs/" + org + "/members"
	org2.status(403, "GET", p, nil)
	org2.status(403, "POST", "/api/orgs", map[string]any{"name": "x"})
	admin.status(403, "PUT", p, map[string]any{"email": "admin@a.edu", "role": "owner"})
	admin.status(403, "PUT", p, map[string]any{"email": "owner@a.edu", "role": "volunteer"})
	admin.ok("PUT", p, map[string]any{"email": "v@a.edu", "role": "volunteer"})
	owner.status(409, "PUT", p, map[string]any{"email": "owner@a.edu", "role": "admin"})
	tok := admin.ok("POST", "/api/orgs/"+org+"/tokens", map[string]any{"name": "ci"})["token"].(string)
	_, other := e.org("owner@a.edu", "Other")
	for path, want := range map[string]int{"/api/orgs/" + org: 200, "/api/orgs/" + other: 404} {
		req := e.anon()
		req.http.Transport = bearer(tok)
		req.status(want, "GET", path, nil)
	}
}
