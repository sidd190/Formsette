package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/cookiejar"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// TestRegistrationSurvivesKill9AndBackup runs the real binary, kills it without warning
// right after it says yes, and checks the row is there. Then it restores a backup.
func TestRegistrationSurvivesKill9AndBackup(t *testing.T) {
	if testing.Short() {
		t.Skip("builds a binary")
	}
	dir := t.TempDir()
	bin := filepath.Join(dir, "formsette")
	build := exec.Command("go", "build", "-o", bin, ".")
	build.Env = append(os.Environ(), "CGO_ENABLED=0")
	if out, err := build.CombinedOutput(); err != nil {
		t.Fatal(string(out))
	}
	const addr = "127.0.0.1:3309"
	url := "http://" + addr
	db := filepath.Join(dir, "data.db")
	command := func(db string, args ...string) *exec.Cmd {
		c := exec.Command(bin, args...)
		c.Env = append(os.Environ(), "FORMSETTE_DB="+db, "FORMSETTE_ADDR="+addr, "FORMSETTE_BASE_URL="+url)
		return c
	}
	start := func(db string) *exec.Cmd {
		c := command(db)
		if err := c.Start(); err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { c.Process.Kill(); c.Wait() })
		for range 100 {
			if res, err := http.Get(url + "/api/me"); err == nil {
				res.Body.Close()
				return c
			}
			time.Sleep(50 * time.Millisecond)
		}
		t.Fatal("server did not start")
		return nil
	}
	jar, _ := cookiejar.New(nil)
	client := &http.Client{Jar: jar}
	call := func(method, path, ticket string, body any) (int, map[string]any) {
		b, _ := json.Marshal(body)
		req, _ := http.NewRequest(method, url+path, bytes.NewReader(b))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-Ticket", ticket)
		res, err := client.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		out := map[string]any{}
		json.NewDecoder(res.Body).Decode(&out)
		return res.StatusCode, out
	}
	server := start(db)
	link, err := command(db, "admin", "o@a.edu").Output()
	if err != nil {
		t.Fatal(err)
	}
	call("POST", "/api/auth/use", "", map[string]any{"token": strings.TrimSpace(string(link[bytes.IndexByte(link, '#')+1:]))})
	_, org := call("POST", "/api/orgs", "", map[string]any{"name": "Club"})
	base := "/api/orgs/" + org["id"].(string) + "/events"
	_, ev := call("POST", base, "", map[string]any{"title": "Night"})
	p := base + "/" + ev["id"].(string)
	call("PUT", p, "", map[string]any{"title": "Night", "status": "published", "startsAt": time.Now().Unix() + 3600})
	_, got := call("GET", p, "", nil)
	code, reg := call("POST", "/api/public/events/"+got["slug"].(string)+"/register", "", map[string]any{"name": "Ravi", "email": "r@x.in", "idempotencyKey": "0123456789abcdefgh"})
	if code != 200 {
		t.Fatal(code, reg)
	}
	server.Process.Kill() // SIGKILL
	server.Wait()

	server = start(db)
	if code, mine := call("GET", "/api/r", reg["token"].(string), nil); code != 200 || mine["name"] != "Ravi" {
		t.Fatal("lost after kill -9", code, mine)
	}
	backup := filepath.Join(dir, "backup.db")
	if out, err := command(db, "backup", backup).CombinedOutput(); err != nil {
		t.Fatal(string(out))
	}
	server.Process.Kill()
	server.Wait()
	os.Remove(db)
	start(backup)
	if code, mine := call("GET", "/api/r", reg["token"].(string), nil); code != 200 || mine["name"] != "Ravi" {
		t.Fatal("backup did not restore", code, mine)
	}
}
