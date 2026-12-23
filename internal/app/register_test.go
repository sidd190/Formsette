package app

import (
	"bytes"
	"io"
	"mime/multipart"
	"net/http"
	"sync"
	"testing"
	"time"
)

// event publishes an event with the given settings and returns its admin path and slug.
func (e *env) event(o *client, org string, extra map[string]any) (string, string) {
	e.t.Helper()
	base := "/api/orgs/" + org + "/events"
	id := o.ok("POST", base, map[string]any{"title": "Night"})["id"].(string)
	p := base + "/" + id
	o.ok("PUT", p+"/draft", map[string]any{"sections": []any{map[string]any{"id": "s1", "title": "", "fields": []any{
		map[string]any{"id": "why", "type": "short", "label": "Why"},
		map[string]any{"id": "cv", "type": "file", "label": "CV"}}}}})
	body := map[string]any{"title": "Night", "status": "published", "startsAt": now() + 3600}
	for k, v := range extra {
		body[k] = v
	}
	o.ok("PUT", p, body)
	return p, o.ok("GET", p, nil)["slug"].(string)
}

func regBody(email, key string) map[string]any {
	return map[string]any{"name": "Ravi", "email": email, "idempotencyKey": key + "-0123456789abcdef", "answers": map[string]any{"why": "fun"}}
}

func (e *env) register(slug, email string) map[string]any {
	e.t.Helper()
	return e.anon().ok("POST", "/api/public/events/"+slug+"/register", regBody(email, email))
}

func (e *env) count(q string, args ...any) (n int) {
	e.t.Helper()
	if err := e.s.db.R.QueryRow(q, args...).Scan(&n); err != nil {
		e.t.Fatal(err)
	}
	return n
}

func TestRegisterIsIdempotentAndUniquePerEmail(t *testing.T) {
	e := newEnv(t)
	o, org := e.org("o@a.edu", "Club")
	_, slug := e.event(o, org, nil)
	url := "/api/public/events/" + slug + "/register"
	first := e.register(slug, "r@x.in")
	var wg sync.WaitGroup
	for range 20 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if got := e.register(slug, "r@x.in"); got["id"] != first["id"] {
				t.Error("retry made a new registration")
			}
		}()
	}
	wg.Wait()
	e.anon().status(409, "POST", url, regBody("R@x.in ", "another-key"))
	if n := e.count("SELECT count(*) FROM registrations"); n != 1 {
		t.Fatal("registrations", n)
	}
	e.anon().status(422, "POST", url, map[string]any{"name": "", "email": "a@b.in", "idempotencyKey": "0123456789abcdefgh"})
}

func TestCapacityWaitlistAndPromotion(t *testing.T) {
	e := newEnv(t)
	o, org := e.org("o@a.edu", "Club")
	_, slug := e.event(o, org, map[string]any{"capacity": 1, "settings": map[string]any{"waitlist": true}})
	a := e.register(slug, "a@x.in")
	b := e.register(slug, "b@x.in")
	if a["state"] != "accepted" || b["state"] != "waitlisted" {
		t.Fatal(a, b)
	}
	ca, cb := e.anon(), e.anon()
	ca.token, cb.token = a["token"].(string), b["token"].(string)
	if cb.ok("GET", "/api/r", nil)["ticket"] != nil {
		t.Fatal("waitlisted got a ticket")
	}
	ca.ok("POST", "/api/r/cancel", nil)
	if got := cb.ok("GET", "/api/r", nil); got["state"] != "accepted" || got["ticket"] == nil {
		t.Fatal("not promoted", got)
	}
	bad := e.anon()
	bad.token = a["id"].(string) + ".forged"
	bad.status(404, "GET", "/api/r", nil)

	_, full := e.event(o, org, map[string]any{"capacity": 1})
	e.register(full, "a@x.in")
	e.anon().status(409, "POST", "/api/public/events/"+full+"/register", regBody("b@x.in", "bbbb"))
}

func TestClosedAndDraftEvents(t *testing.T) {
	e := newEnv(t)
	o, org := e.org("o@a.edu", "Club")
	_, slug := e.event(o, org, map[string]any{"deadline": now() - 10})
	e.anon().status(409, "POST", "/api/public/events/"+slug+"/register", regBody("a@x.in", "aaaa"))
	p, draft := e.event(o, org, nil)
	o.ok("PUT", p, map[string]any{"title": "Night", "status": "draft"})
	e.anon().status(404, "GET", "/api/public/events/"+draft, nil)
}

func TestFileUpload(t *testing.T) {
	e := newEnv(t)
	o, org := e.org("o@a.edu", "Club")
	_, slug := e.event(o, org, nil)
	send := func(content, email string) int {
		var b bytes.Buffer
		w := multipart.NewWriter(&b)
		w.WriteField("data", `{"name":"A","email":"`+email+`","idempotencyKey":"0123456789`+email+`"}`)
		f, _ := w.CreateFormFile("cv", "cv.pdf")
		f.Write([]byte(content))
		w.Close()
		res, err := http.Post(e.url+"/api/public/events/"+slug+"/register", w.FormDataContentType(), &b)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		return res.StatusCode
	}
	if got := send("<script>alert(1)</script>", "h@x.in"); got != 422 {
		t.Fatal("html accepted", got)
	}
	if got := send("%PDF-1.4 hi", "p@x.in"); got != 200 || e.count("SELECT count(*) FROM files") != 1 {
		t.Fatal("pdf rejected", got)
	}
}

func TestCrossSiteBlocked(t *testing.T) {
	e := newEnv(t)
	req, _ := http.NewRequest("POST", e.url+"/api/auth/logout", nil)
	req.Header.Set("Sec-Fetch-Site", "cross-site")
	res, err := http.DefaultClient.Do(req)
	if err != nil || res.StatusCode != 403 {
		t.Fatal(res.StatusCode, err)
	}
}

func TestEditCannotOutliveErasure(t *testing.T) {
	e := newEnv(t)
	o, org := e.org("o@a.edu", "Club")
	p, slug := e.event(o, org, nil)
	res := e.register(slug, "a@x.in")
	body, send := io.Pipe()
	req, _ := http.NewRequest("PUT", e.url+"/api/r", body)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Ticket", res["token"].(string))
	code := make(chan int, 1)
	go func() {
		r, err := http.DefaultClient.Do(req)
		if err != nil {
			code <- 0
			return
		}
		r.Body.Close()
		code <- r.StatusCode
	}()
	io.WriteString(send, `{"name":"Ravi",`)
	time.Sleep(200 * time.Millisecond) // the link is accepted while the body is still arriving
	o.ok("DELETE", p+"/responses/"+res["id"].(string), nil)
	io.WriteString(send, `"phone":"9999999999","answers":{}}`)
	send.Close()
	if got := <-code; got != 409 {
		t.Fatal("edit accepted after erasure", got)
	}
	if e.count("SELECT count(*) FROM registrations WHERE name<>'Erased' OR phone<>''") != 0 {
		t.Fatal("personal data came back")
	}
}
