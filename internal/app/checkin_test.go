package app

import (
	"archive/zip"
	"bytes"
	"encoding/xml"
	"io"
	"strings"
	"sync"
	"testing"
)

func op(id, kind, reg string, at int64, extra map[string]any) map[string]any {
	m := map[string]any{"id": id + "-0123456789abcdef", "kind": kind, "reg": reg, "at": at}
	for k, v := range extra {
		m[k] = v
	}
	return m
}

func (c *client) sync(p, gate string, ops ...map[string]any) []map[string]any {
	c.e.t.Helper()
	res := c.ok("POST", p+"/checkin/sync", map[string]any{"gate": gate, "ops": ops})["results"].([]any)
	out := []map[string]any{}
	for _, r := range res {
		out = append(out, r.(map[string]any))
	}
	return out
}

func TestDoubleScanAndOfflineGatesMerge(t *testing.T) {
	e := newEnv(t)
	o, org := e.org("o@a.edu", "Club")
	p, slug := e.event(o, org, map[string]any{"settings": map[string]any{"walkIns": true}})
	reg := e.register(slug, "a@x.in")["id"].(string)
	v := e.member(o, org, "v@a.edu", "volunteer")
	v.status(403, "GET", p+"/export", nil)
	v.status(403, "PUT", p, map[string]any{"title": "x"})
	v.status(403, "GET", p+"/responses", nil)
	v.status(403, "GET", p+"/attendance", nil)

	t0 := now() - 600
	code := ticketCode(e.s.ticketSecret(reg), v.ok("GET", p, nil)["id"].(string), reg, t0/30)
	// The same scan sent many times at once creates one record.
	var wg sync.WaitGroup
	for range 10 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if r := v.sync(p, "A", op("scan1", "in", "", t0, map[string]any{"code": code}))[0]; r["result"] != "ok" {
				t.Error(r)
			}
		}()
	}
	wg.Wait()
	// A second gate that was offline and saw them earlier: one record, earliest time.
	r := o.sync(p, "B", op("scan2", "in", reg, t0-60, nil))[0]
	if r["result"] != "duplicate" || r["gate"] != "B" || r["inAt"] != float64(t0-60) {
		t.Fatal(r)
	}
	if n := e.count("SELECT count(*) FROM attendance"); n != 1 {
		t.Fatal(n)
	}
	// Two offline gates add the same walk-in.
	w := map[string]any{"name": "Meena", "enrollment": "09ab"}
	a := v.sync(p, "A", op("walkA", "walkin", "", t0, w))[0]
	b := o.sync(p, "B", op("walkB", "walkin", "", t0+5, w))[0]
	if a["result"] != "ok" || b["result"] != "duplicate" || a["reg"] != b["reg"] {
		t.Fatal(a, b)
	}

	if r := v.sync(p, "A", op("undo0", "undo", reg, now(), map[string]any{"reason": "wrong person"}))[0]; r["result"] != "rejected" {
		t.Fatal("volunteer undid another gate", r)
	}
	if r := o.sync(p, "B", op("undo1", "undo", reg, now(), nil))[0]; r["result"] != "rejected" {
		t.Fatal("undo without reason", r)
	}
	o.sync(p, "B", op("undo2", "undo", reg, now(), map[string]any{"reason": "wrong person"}))
	// A stale offline scan from before the undo must not bring it back.
	if r := v.sync(p, "A", op("late", "in", reg, t0, nil))[0]; r["result"] != "rejected" {
		t.Fatal(r)
	}
}

func TestTickets(t *testing.T) {
	e := newEnv(t)
	o, org := e.org("o@a.edu", "Club")
	p, slug := e.event(o, org, nil)
	p2, slug2 := e.event(o, org, nil)
	reg := e.register(slug, "a@x.in")["id"].(string)
	other := e.register(slug2, "a@x.in")["id"].(string)
	ev := o.ok("GET", p, nil)["id"].(string)
	ev2 := o.ok("GET", p2, nil)["id"].(string)
	sec := e.s.ticketSecret(reg)
	for name, tc := range map[string]struct{ code, want string }{
		"old screenshot": {ticketCode(sec, ev, reg, now()/30-10), "stale"},
		"forged":         {ticketCode("guess", ev, reg, now()/30), "bad_ticket"},
		"other event":    {ticketCode(e.s.ticketSecret(other), ev2, other, now()/30), "wrong_event"},
		"junk":           {"hello", "bad_ticket"},
		"printed":        {ticketCode(sec, ev, reg, 0), "ok"},
	} {
		r := o.sync(p, "A", op(strings.ReplaceAll(name, " ", ""), "in", "", now(), map[string]any{"code": tc.code}))[0]
		if r["result"] != tc.want {
			t.Fatal(name, r)
		}
		if name == "printed" && r["idCheck"] != true {
			t.Fatal("fixed code must ask for ID", r)
		}
	}
}

func TestAttendanceRuleCorrectionAndExport(t *testing.T) {
	e := newEnv(t)
	o, org := e.org("o@a.edu", "Club")
	start := now() - 3600
	p, slug := e.event(o, org, map[string]any{"startsAt": start, "settings": map[string]any{
		"attendance": map[string]any{"requireCheckout": true, "minMinutes": 30, "hours": 2},
		"columns":    []any{map[string]any{"key": "name", "header": "Student"}, map[string]any{"key": "answer:why", "header": "Why"}, map[string]any{"key": "hours", "header": "Hours"}}}})
	ids := []string{}
	for i, mail := range []string{"a@x.in", "b@x.in"} {
		body := regBody(mail, mail)
		body["answers"] = map[string]any{"why": []string{"=HYPERLINK(1)", "<b>&"}[i]}
		ids = append(ids, e.anon().ok("POST", "/api/public/events/"+slug+"/register", body)["id"].(string))
	}
	o.sync(p, "A", op("in1", "in", ids[0], start, nil), op("out1", "out", ids[0], start+2400, nil), op("in2", "in", ids[1], start, nil))
	att := o.ok("GET", p+"/attendance", nil)["attendees"].([]any)
	if att[0].(map[string]any)["counted"] != true || att[1].(map[string]any)["why"] != "no check-out" {
		t.Fatal(att)
	}
	o.status(400, "PUT", p+"/attendance/"+ids[1], map[string]any{"override": "present"})
	o.ok("PUT", p+"/attendance/"+ids[1], map[string]any{"override": "present", "reason": "stayed back to pack up"})

	_, _, csv := o.do("GET", p+"/export?scope=attendance&format=csv", nil)
	if !strings.Contains(string(csv), "Student,Why,Hours") || !strings.Contains(string(csv), "'=HYPERLINK(1),2") {
		t.Fatal(string(csv))
	}
	_, _, x := o.do("GET", p+"/export?scope=attendance&format=xlsx", nil)
	z, err := zip.NewReader(bytes.NewReader(x), int64(len(x)))
	if err != nil {
		t.Fatal(err)
	}
	for _, f := range z.File {
		r, _ := f.Open()
		b, _ := io.ReadAll(r)
		d := xml.NewDecoder(bytes.NewReader(b))
		for {
			if _, err := d.Token(); err == io.EOF {
				break
			} else if err != nil {
				t.Fatal(f.Name, err)
			}
		}
		if f.Name == "xl/worksheets/sheet1.xml" && !strings.Contains(string(b), "&lt;b&gt;&amp;") {
			t.Fatal(string(b))
		}
	}
	stats := o.ok("GET", p+"/stats", nil)
	if stats["counted"] != 2.0 || len(stats["crowd"].([]any)) != 2 {
		t.Fatal(stats)
	}
}

// The browser computes ticket codes too; web/src/lib/gate.test.ts holds the same vector.
func TestTicketVector(t *testing.T) {
	if got := ticketCode("s3cret", "EV", "REG", 7); got != "F1.EV.REG.7.RNgZlEqYc4vj7DqZ" {
		t.Fatal(got)
	}
}

func TestColumnName(t *testing.T) {
	for i, want := range map[int]string{0: "A", 25: "Z", 26: "AA", 27: "AB", 52: "BA", 701: "ZZ", 702: "AAA"} {
		if got := columnName(i); got != want {
			t.Fatal(i, got, want)
		}
	}
}
