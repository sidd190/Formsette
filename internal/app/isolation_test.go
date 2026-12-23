package app

import (
	"strings"
	"testing"
)

// TestCrossOrganizationDeniedOnEveryRoute walks the route table, so new routes are covered.
func TestCrossOrganizationDeniedOnEveryRoute(t *testing.T) {
	e := newEnv(t)
	a, orgA := e.org("a@a.edu", "A")
	b := e.login("b@b.edu", true)
	orgB := b.ok("POST", "/api/orgs", map[string]any{"name": "B"})["id"].(string)
	pa, slug := e.event(a, orgA, nil)
	pb, _ := e.event(b, orgB, nil)
	reg := e.register(slug, "s@x.in")["id"].(string)
	evA, evB := pa[strings.LastIndex(pa, "/")+1:], pb[strings.LastIndex(pb, "/")+1:]
	tmpl := a.ok("POST", pa+"/templates", map[string]any{"name": "n", "subject": "s", "body": "b"})["id"].(string)
	hook := a.ok("POST", "/api/orgs/"+orgA+"/webhooks", map[string]any{"url": "https://example.org/h"})["id"].(string)
	a.ok("POST", "/api/orgs/"+orgA+"/tokens", map[string]any{"name": "t"})
	var file, tok, user string
	e.s.db.W.Exec("INSERT INTO files VALUES('f1',?,?,'cv','cv.pdf','application/pdf',x'00',0)", evA, reg)
	file = "f1"
	e.s.db.R.QueryRow("SELECT id FROM api_tokens").Scan(&tok)
	e.s.db.R.QueryRow("SELECT id FROM users WHERE email='a@a.edu'").Scan(&user)
	snapshot := func() int {
		return e.count(`SELECT (SELECT count(*) FROM events)+(SELECT count(*) FROM registrations WHERE state='accepted' AND name='Ravi')+
			(SELECT count(*) FROM templates)+(SELECT count(*) FROM webhooks)+(SELECT count(*) FROM api_tokens)+(SELECT count(*) FROM members)`)
	}
	before := snapshot()
	checked := 0
	for _, rt := range e.s.routes() {
		if _, ok := routeDocs[rt.Pattern]; !ok {
			t.Error("undocumented route", rt.Pattern)
		}
		method, p, _ := strings.Cut(rt.Pattern, " ")
		if !strings.Contains(p, "{org}") {
			if rt.Perm != pPublic && rt.Perm != pUser {
				t.Error("protected route outside an organization:", rt.Pattern)
			}
			continue
		}
		var body any
		if method == "POST" || method == "PUT" {
			body = map[string]any{}
		}
		ids := strings.NewReplacer("{reg}", reg, "{template}", tmpl, "{hook}", hook, "{token}", tok, "{user}", user, "{file}", file)
		// B using A's organization in the URL.
		b.status(404, method, ids.Replace(strings.NewReplacer("{org}", orgA, "{event}", evA).Replace(p)), body)
		e.anon().status(401, method, ids.Replace(strings.NewReplacer("{org}", orgA, "{event}", evA).Replace(p)), body)
		checked++
		// B using its own organization with A's ids.
		mixed := ids.Replace(strings.NewReplacer("{org}", orgB, "{event}", evA).Replace(p))
		if strings.Contains(p, "{event}") {
			b.status(404, method, mixed, body)
		}
		inner := strings.ContainsAny(strings.NewReplacer("{org}", "", "{event}", "").Replace(p), "{")
		if inner {
			path := ids.Replace(strings.NewReplacer("{org}", orgB, "{event}", evB).Replace(p))
			switch {
			case strings.HasSuffix(p, "/review"):
				body = map[string]any{"note": "x"}
			case strings.Contains(p, "/attendance/"):
				body = map[string]any{"override": "present", "reason": "x"}
			}
			b.status(404, method, path, body)
		}
	}
	// Bodies that carry ids of another organization.
	b.status(404, "POST", pb+"/states", map[string]any{"ids": []string{reg}, "state": "rejected"})
	b.status(404, "POST", pb+"/messages", map[string]any{"ids": []string{reg}, "subject": "s", "body": "b"})
	b.status(404, "POST", pb+"/messages/preview", map[string]any{"ids": []string{reg}, "subject": "s", "body": "b"})
	b.status(400, "PUT", "/api/orgs/"+orgB+"/members", map[string]any{"email": "z@b.edu", "role": "volunteer", "events": []string{evA}})
	r := b.sync(pb, "A", op("x", "in", reg, now(), nil))[0]
	if r["result"] != "unknown" || r["name"] != nil {
		t.Fatal(r)
	}
	if checked < 30 || snapshot() != before {
		t.Fatal("checked", checked, "before", before, "after", snapshot())
	}
}

func TestOwnDataExportEraseAndRetention(t *testing.T) {
	e := newEnv(t)
	o, org := e.org("o@a.edu", "Club")
	p, slug := e.event(o, org, nil)
	mine := e.anon()
	mine.token = e.register(slug, "a@x.in")["token"].(string)
	if _, _, b := mine.do("GET", "/api/r/export", nil); !strings.Contains(string(b), "a@x.in") {
		t.Fatal(string(b))
	}
	mine.ok("POST", "/api/r/erase", nil)
	mine.status(404, "GET", "/api/r", nil)
	if e.count("SELECT count(*) FROM registrations WHERE email='a@x.in' OR answers<>'{}'") != 0 || e.count("SELECT count(*) FROM outbox WHERE target='a@x.in'") != 0 {
		t.Fatal("left behind")
	}
	e.register(slug, "b@x.in")
	o.ok("PUT", p, map[string]any{"title": "Night", "startsAt": now() - 3*86400, "settings": map[string]any{"retentionDays": 2}})
	if err := e.s.sweep(t.Context()); err != nil {
		t.Fatal(err)
	}
	if e.count("SELECT count(*) FROM registrations WHERE name<>'Erased'") != 0 {
		t.Fatal("retention did not apply")
	}
}
