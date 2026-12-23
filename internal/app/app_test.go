package app

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"
)

type env struct {
	t   *testing.T
	s   *Server
	url string
}

func newEnv(t *testing.T) *env {
	t.Helper()
	s, err := New(Config{DBPath: filepath.Join(t.TempDir(), "t.db")}, fstest.MapFS{"index.html": {Data: []byte("app")}})
	if err != nil {
		t.Fatal(err)
	}
	ts := httptest.NewServer(s.Handler())
	s.cfg.BaseURL = ts.URL
	t.Cleanup(func() { ts.Close(); s.Close() })
	return &env{t, s, ts.URL}
}

type client struct {
	e     *env
	http  *http.Client
	token string // X-Ticket
}

func (e *env) anon() *client {
	jar, _ := cookiejar.New(nil)
	return &client{e: e, http: &http.Client{Jar: jar}}
}

// login signs in through the same one-time link a mailed user would follow.
func (e *env) login(email string, admin bool) *client {
	e.t.Helper()
	link, err := e.s.LoginLink(email, admin)
	if err != nil {
		e.t.Fatal(err)
	}
	c := e.anon()
	c.ok("POST", "/api/auth/use", map[string]any{"token": link[strings.Index(link, "#")+1:]})
	return c
}

func (c *client) do(method, path string, body any) (int, map[string]any, []byte) {
	c.e.t.Helper()
	var r io.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		r = bytes.NewReader(b)
	}
	req, _ := http.NewRequest(method, c.e.url+path, r)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if c.token != "" {
		req.Header.Set("X-Ticket", c.token)
	}
	res, err := c.http.Do(req)
	if err != nil {
		c.e.t.Fatal(err)
	}
	defer res.Body.Close()
	b, _ := io.ReadAll(res.Body)
	var out map[string]any
	json.Unmarshal(b, &out)
	return res.StatusCode, out, b
}

func (c *client) ok(method, path string, body any) map[string]any {
	c.e.t.Helper()
	code, out, raw := c.do(method, path, body)
	if code != 200 {
		c.e.t.Fatalf("%s %s: %d %s", method, path, code, raw)
	}
	return out
}

func (c *client) status(want int, method, path string, body any) {
	c.e.t.Helper()
	if code, _, raw := c.do(method, path, body); code != want {
		c.e.t.Fatalf("%s %s: got %d want %d: %s", method, path, code, want, raw)
	}
}

// org creates an organization owned by the given admin email and returns its client and id.
func (e *env) org(owner, name string) (*client, string) {
	e.t.Helper()
	c := e.login(owner, true)
	return c, c.ok("POST", "/api/orgs", map[string]any{"name": name})["id"].(string)
}

func (e *env) member(owner *client, org, email, role string) *client {
	e.t.Helper()
	owner.ok("PUT", "/api/orgs/"+org+"/members", map[string]any{"email": email, "role": role})
	return e.login(email, false)
}

type bearer string

func (b bearer) RoundTrip(r *http.Request) (*http.Response, error) {
	r.Header.Set("Authorization", "Bearer "+string(b))
	return http.DefaultTransport.RoundTrip(r)
}
