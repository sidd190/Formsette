package app

import "testing"

func TestReviewShortlistAndBlind(t *testing.T) {
	e := newEnv(t)
	o, org := e.org("o@a.edu", "Club")
	p, slug := e.event(o, org, map[string]any{"settings": map[string]any{"shortlisting": true, "blindReview": true,
		"rubric": []any{map[string]any{"name": "Skill", "max": 10}}}})
	a := e.register(slug, "a@x.in")["id"].(string)
	e.register(slug, "b@x.in")
	rv := e.member(o, org, "rv@a.edu", "reviewer")
	list := rv.ok("GET", p+"/responses", nil)["responses"].([]any)
	first := list[0].(map[string]any)
	if first["name"] != "Applicant 1" || first["email"] != "" {
		t.Fatal("identity leaked", first)
	}
	if h := rv.ok("GET", p+"/responses/"+a, nil)["history"].([]any); len(h) != 0 {
		t.Fatal("history leaked")
	}
	rv.status(400, "PUT", p+"/responses/"+a+"/review", map[string]any{"scores": map[string]any{"Skill": 11}})
	rv.ok("PUT", p+"/responses/"+a+"/review", map[string]any{"scores": map[string]any{"Skill": 7}, "recommend": "yes"})
	rv.status(403, "POST", p+"/states", map[string]any{"ids": []string{a}, "state": "accepted"})
	for _, f := range rv.ok("GET", p+"/stats", nil)["crowd"].([]any) {
		if f.(map[string]any)["name"] != "" {
			t.Fatal("stats leaked a name", f)
		}
	}
	rv.ok("POST", p+"/states", map[string]any{"ids": []string{a}, "state": "shortlisted"})
	o.ok("POST", p+"/states", map[string]any{"ids": []string{a}, "state": "accepted"})
	if got := rv.ok("POST", p+"/states", map[string]any{"ids": []string{a}, "state": "submitted"}); got["changed"] != 0.0 {
		t.Fatal("reviewer undid an acceptance")
	}
	full := o.ok("GET", p+"/responses", nil)["responses"].([]any)[0].(map[string]any)
	if full["score"] != 70.0 || full["name"] != "Ravi" || len(full["duplicates"].([]any)) == 0 {
		t.Fatal(full)
	}
	o.ok("DELETE", p+"/responses/"+a, nil)
	if e.count("SELECT count(*) FROM registrations WHERE email='a@x.in'") != 0 || e.count("SELECT count(*) FROM reviews") != 0 {
		t.Fatal("not erased")
	}
}
