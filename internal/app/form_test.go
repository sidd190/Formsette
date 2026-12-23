package app

import (
	"encoding/json"
	"testing"
)

func TestValidateConditionsAndRules(t *testing.T) {
	lo := 3.0
	f := Form{Sections: []Section{
		{ID: "s1", Fields: []Field{
			{ID: "team", Type: "choice", Label: "Team?", Options: []string{"yes", "no"}, Required: true},
			{ID: "tname", Type: "short", Label: "Team name", Required: true, Min: &lo, ShowIf: &Cond{Field: "team", Op: "eq", Value: "yes"}},
		}},
		{ID: "s2", ShowIf: &Cond{Field: "tname", Op: "filled"}, Fields: []Field{{ID: "size", Type: "number", Label: "Size", Required: true}}},
	}}
	if err := f.check(true); err != nil {
		t.Fatal(err)
	}
	out, bad := f.Validate(map[string]any{"team": "no", "tname": "sneaky", "size": "x"}, nil)
	if len(bad) != 0 || len(out) != 1 {
		t.Fatal("hidden answers must be dropped", out, bad)
	}
	_, bad = f.Validate(map[string]any{"team": "yes", "tname": "ab"}, nil)
	if bad["tname"] == "" || bad["size"] != "" {
		t.Fatal(bad)
	}
	_, bad = f.Validate(map[string]any{"team": "maybe"}, nil)
	if bad["team"] == "" {
		t.Fatal("option not enforced")
	}
}

func TestImportGoogleForm(t *testing.T) {
	var in map[string]any
	json.Unmarshal([]byte(`{"items":[{"title":"Branch","questionItem":{"question":{"required":true,"choiceQuestion":{"type":"RADIO","options":[{"value":"CSE"},{"isOther":true}]}}}},{"title":"Part 2","pageBreakItem":{}},{"title":"Why","questionItem":{"question":{"textQuestion":{"paragraph":true}}}},{"title":"Grid","questionGroupItem":{}}]}`), &in)
	out, err := importGoogleForm(in)
	if err != nil {
		t.Fatal(err)
	}
	f := out["form"].(Form)
	if len(f.Sections) != 2 || f.Sections[0].Fields[0].Type != "choice" || len(f.Sections[0].Fields[0].Options) != 1 || f.Sections[1].Fields[0].Type != "long" || len(out["skipped"].([]string)) != 1 {
		t.Fatal(out)
	}
}

func TestEventsAndFormVersions(t *testing.T) {
	e := newEnv(t)
	o, org := e.org("o@a.edu", "Club")
	base := "/api/orgs/" + org + "/events"
	id := o.ok("POST", base, map[string]any{"title": "Demo Night"})["id"].(string)
	ev := base + "/" + id
	form := func(label string) map[string]any {
		return map[string]any{"sections": []any{map[string]any{"id": "s1", "title": "", "fields": []any{map[string]any{"id": "q1", "type": "short", "label": label}}}}}
	}
	o.ok("PUT", ev+"/draft", form(""))
	o.status(400, "POST", ev+"/publish-form", nil) // unlabeled question cannot go live
	o.ok("PUT", ev+"/draft", form("A"))
	o.ok("PUT", ev, map[string]any{"title": "Demo Night", "status": "published", "startsAt": now() + 3600})
	o.ok("POST", ev+"/publish-form", nil) // unchanged, no new version
	o.ok("PUT", ev+"/draft", form("B"))
	o.ok("POST", ev+"/publish-form", nil)
	vs, err := formVersions(e.s.db.R, id)
	if err != nil || len(vs) != 2 || vs[1].Sections[0].Fields[0].Label != "A" || vs[2].Sections[0].Fields[0].Label != "B" {
		t.Fatal(vs, err)
	}
	v := e.member(o, org, "v@a.edu", "volunteer")
	v.status(403, "PUT", ev+"/draft", form("C"))
}
