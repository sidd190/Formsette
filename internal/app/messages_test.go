package app

import (
	"bufio"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

// fakeSMTP accepts mail on l and hands back each message body.
func fakeSMTP(l net.Listener, got chan<- string) {
	for {
		c, err := l.Accept()
		if err != nil {
			return
		}
		go func() {
			defer c.Close()
			r := bufio.NewReader(c)
			io.WriteString(c, "220 hi\r\n")
			for {
				line, err := r.ReadString('\n')
				if err != nil {
					return
				}
				switch {
				case strings.HasPrefix(line, "DATA"):
					io.WriteString(c, "354 go\r\n")
					var msg strings.Builder
					for {
						l, err := r.ReadString('\n')
						if err != nil || l == ".\r\n" {
							break
						}
						msg.WriteString(l)
					}
					got <- msg.String()
					io.WriteString(c, "250 ok\r\n")
				case strings.HasPrefix(line, "QUIT"):
					io.WriteString(c, "221 bye\r\n")
					return
				default:
					io.WriteString(c, "250 ok\r\n")
				}
			}
		}()
	}
}

func TestMailServerDownDoesNotBlockRegistration(t *testing.T) {
	e := newEnv(t)
	o, org := e.org("o@a.edu", "Club")
	p, slug := e.event(o, org, nil)
	l, _ := net.Listen("tcp", "127.0.0.1:0")
	addr := l.Addr().String()
	l.Close() // nothing is listening
	e.s.cfg.SMTPAddr, e.s.cfg.SMTPFrom = addr, "Formsette <noreply@a.edu>"

	start := time.Now()
	id := e.register(slug, "a@x.in")["id"].(string)
	if time.Since(start) > time.Second {
		t.Fatal("registration waited for mail")
	}
	e.s.drainOutbox(context.Background())
	m := o.ok("GET", p+"/messages", nil)["messages"].([]any)[0].(map[string]any)
	if m["state"] != "queued" || m["attempts"] != 1.0 || m["last_error"] == "" {
		t.Fatal(m)
	}

	l, err := net.Listen("tcp", addr)
	if err != nil {
		t.Skip("port taken:", err)
	}
	defer l.Close()
	got := make(chan string, 4)
	go fakeSMTP(l, got)
	o.ok("POST", p+"/messages/retry", nil)
	e.s.drainOutbox(context.Background())
	select {
	case msg := <-got:
		body, _ := base64.StdEncoding.DecodeString(strings.ReplaceAll(strings.Split(strings.SplitN(msg, "Content-Transfer-Encoding: base64\r\n\r\n", 2)[1], "--")[0], "\r\n", ""))
		if !strings.Contains(string(body), "/r#"+id) || !strings.Contains(msg, "text/calendar") {
			t.Fatal(msg, string(body))
		}
	default:
		t.Fatal("not delivered")
	}
	if e.count("SELECT count(*) FROM outbox WHERE state='sent' AND body='' AND event_id<>''") != 1 {
		t.Fatal("state or body not cleared")
	}
}

func TestMergeFields(t *testing.T) {
	e := newEnv(t)
	o, org := e.org("o@a.edu", "Club")
	p, slug := e.event(o, org, nil)
	id := e.register(slug, "a@x.in")["id"].(string)
	o.status(400, "POST", p+"/messages", map[string]any{"ids": []string{id}, "subject": "x", "body": "{{password}}"})
	got := o.ok("POST", p+"/messages/preview", map[string]any{"ids": []string{id}, "subject": "Hi {{name}}", "body": "{{ event }}"})["messages"].([]any)[0].(map[string]any)
	if got["subject"] != "Hi Ravi" || got["body"] != "Night" {
		t.Fatal(got)
	}
	o.status(404, "POST", p+"/messages", map[string]any{"ids": []string{"nope"}, "subject": "x", "body": "y"})
}

func TestWebhooksSignedAndPrivateBlocked(t *testing.T) {
	e := newEnv(t)
	o, org := e.org("o@a.edu", "Club")
	got := make(chan bool, 2)
	var secret string
	rcv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		m := hmac.New(sha256.New, []byte(secret))
		m.Write(b)
		got <- r.Header.Get("X-Formsette-Signature") == "sha256="+hex.EncodeToString(m.Sum(nil))
	}))
	defer rcv.Close()
	secret = o.ok("POST", "/api/orgs/"+org+"/webhooks", map[string]any{"url": rcv.URL})["secret"].(string)
	p, slug := e.event(o, org, nil)
	e.register(slug, "a@x.in")
	e.s.drainOutbox(context.Background())
	if len(got) != 0 || e.count("SELECT count(*) FROM outbox WHERE kind='hook' AND last_error LIKE '%private%'") != 1 {
		t.Fatal("private address reached")
	}
	e.s.cfg.AllowPrivateHooks = true
	e.s.db.W.Exec("UPDATE outbox SET next_at=0 WHERE kind='hook'")
	e.s.drainOutbox(context.Background())
	if len(got) != 1 || !<-got {
		t.Fatal("no signed delivery", p)
	}
}

func TestShutdownLeavesDueMessagesQueued(t *testing.T) {
	e := newEnv(t)
	o, org := e.org("o@a.edu", "Club")
	o.ok("POST", "/api/orgs/"+org+"/webhooks", map[string]any{"url": "https://example.org/h"})
	_, slug := e.event(o, org, nil)
	e.register(slug, "a@x.in")
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	e.s.drainOutbox(ctx)
	if e.count("SELECT count(*) FROM outbox WHERE kind='hook' AND state='queued' AND attempts=0") != 1 {
		t.Fatal("shutdown spent a delivery attempt")
	}
}
