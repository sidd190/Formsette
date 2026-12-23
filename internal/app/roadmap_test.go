package app

import (
	"strings"
	"testing"
)

func TestOrganizerCorrectsAnswers(t *testing.T) {
	e := newEnv(t)
	o, org := e.org("o@a.edu", "Club")
	p, slug := e.event(o, org, map[string]any{"settings": map[string]any{"walkIns": true}})
	reg := e.register(slug, "a@x.in")["id"].(string)
	body := map[string]any{"name": "Ravi Menon", "enrollment": "0401", "answers": map[string]any{"why": "robots"}}
	o.status(400, "PUT", p+"/responses/"+reg, body) // no reason
	body["reason"] = "typed it wrong, showed ID"
	e.member(o, org, "r@a.edu", "reviewer").status(403, "PUT", p+"/responses/"+reg, body)
	o.ok("PUT", p+"/responses/"+reg, body)
	if e.count(`SELECT count(*) FROM registrations WHERE name='Ravi Menon' AND answers='{"why":"robots"}'`) != 1 ||
		e.count("SELECT count(*) FROM audit WHERE action='response.edit' AND detail<>''") != 1 ||
		e.count("SELECT count(*) FROM history WHERE what='corrected'") != 1 {
		t.Fatal("correction not applied or not recorded")
	}
	// A walk-in has no email and no answers, and can still be corrected.
	walk := o.sync(p, "A", op("walk", "walkin", "", now(), map[string]any{"name": "Meen"}))[0]["reg"].(string)
	o.ok("PUT", p+"/responses/"+walk, map[string]any{"name": "Meena", "reason": "spelling"})
	o.ok("DELETE", p+"/responses/"+reg, nil)
	o.status(409, "PUT", p+"/responses/"+reg, body)
}

func TestRejectionCannotBeDodged(t *testing.T) {
	e := newEnv(t)
	o, org := e.org("o@a.edu", "Club")
	p, slug := e.event(o, org, map[string]any{"settings": map[string]any{"walkIns": true, "shortlisting": true}})
	body := regBody("a@x.in", "a@x.in")
	body["enrollment"] = "0401"
	got := e.anon().ok("POST", "/api/public/events/"+slug+"/register", body)
	o.ok("POST", p+"/states", map[string]any{"ids": []string{got["id"].(string)}, "state": "rejected"})
	mine := e.anon()
	mine.token = got["token"].(string)
	mine.status(409, "POST", "/api/r/cancel", nil)
	e.anon().status(409, "POST", "/api/public/events/"+slug+"/register", regBody("a@x.in", "second-try"))
	for i, extra := range []map[string]any{{"name": "Ravi", "enrollment": "0401"}, {"name": "Ravi", "email": "a@x.in"}} {
		r := o.sync(p, "A", op("walk"+string(rune('a'+i)), "walkin", "", now(), extra))[0]
		if r["result"] != "rejected" || r["name"] != "Ravi" || !strings.Contains(r["message"].(string), "organizer") {
			t.Fatal(r)
		}
	}
	if e.count("SELECT count(*) FROM registrations WHERE state='rejected'") != 1 || e.count("SELECT count(*) FROM attendance") != 0 {
		t.Fatal("rejected person got in")
	}
}

func TestDeletedWebhookStopsRetrying(t *testing.T) {
	e := newEnv(t)
	o, org := e.org("o@a.edu", "Club")
	hooks := "/api/orgs/" + org + "/webhooks"
	gone := o.ok("POST", hooks, map[string]any{"url": "https://example.org/h"})["id"].(string)
	o.ok("POST", hooks, map[string]any{"url": "https://example.org/h"}) // same address, stays
	p, slug := e.event(o, org, nil)
	mine := e.anon()
	mine.token = e.register(slug, "a@x.in")["token"].(string)
	mine.ok("POST", "/api/r/cancel", nil)
	if n := e.count("SELECT count(*) FROM outbox WHERE kind='hook' AND body LIKE '%cancelled%'"); n != 2 {
		t.Fatal("cancelling did not reach the webhooks", n)
	}
	o.ok("DELETE", hooks+"/"+gone, nil)
	o.ok("POST", p+"/messages/retry", nil)
	if n := e.count("SELECT count(*) FROM outbox WHERE kind='hook'"); n != 2 {
		t.Fatal("deliveries for the deleted webhook remain", n)
	}
}

func TestPublicClubListsOnlyPublishedEvents(t *testing.T) {
	e := newEnv(t)
	o, org := e.org("o@a.edu", "Club")
	e.event(o, org, nil)
	e.event(o, org, map[string]any{"status": "draft"})
	club := o.ok("GET", "/api/orgs/"+org, nil)["slug"].(string)
	got := e.anon().ok("GET", "/api/public/clubs/"+club, nil)
	if got["name"] != "Club" || len(got["events"].([]any)) != 1 {
		t.Fatal(got)
	}
	e.anon().status(404, "GET", "/api/public/clubs/nope", nil)
}
