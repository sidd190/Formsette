package app

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"fmt"
	"strconv"
	"strings"
)

func (s *Server) loadKey() ([]byte, error) {
	fresh := make([]byte, 32)
	rand.Read(fresh)
	if _, err := s.db.W.Exec("INSERT INTO meta VALUES('key',?) ON CONFLICT(k) DO NOTHING", hex.EncodeToString(fresh)); err != nil {
		return nil, err
	}
	var v string
	if err := s.db.W.QueryRow("SELECT v FROM meta WHERE k='key'").Scan(&v); err != nil {
		return nil, err
	}
	return hex.DecodeString(v)
}

func mac(key []byte, msg string) string {
	h := hmac.New(sha256.New, key)
	h.Write([]byte(msg))
	return base64.RawURLEncoding.EncodeToString(h.Sum(nil))
}

// manageToken is the registrant's signed link. It dies when the address is erased or changed.
func (s *Server) manageToken(regID, email string) string {
	return regID + "." + mac(s.key, "manage|"+regID+"|"+email)
}

func (s *Server) manageLink(regID, email string) string {
	return s.cfg.BaseURL + "/r#" + s.manageToken(regID, email)
}

func (s *Server) ticketSecret(regID string) string { return mac(s.key, "ticket|"+regID) }

const ticketStep = 30

// ticketCode builds the QR payload. step 0 is the fixed code. The browser computes the same thing.
func ticketCode(secret, eventID, regID string, step int64) string {
	body := fmt.Sprintf("%s.%s.%d", eventID, regID, step)
	return "F1." + body + "." + mac([]byte(secret), body)[:16]
}

type ticketCheck struct {
	RegID   string
	IDCheck bool
}

// verifyTicket judges a scanned code for an event at the time it was scanned.
// The result is "ok", "bad_ticket", "wrong_event" or "stale".
func (s *Server) verifyTicket(ev *Event, code string, at int64) (ticketCheck, string) {
	p := strings.Split(code, ".")
	if len(p) != 5 || p[0] != "F1" {
		return ticketCheck{}, "bad_ticket"
	}
	step, err := strconv.ParseInt(p[3], 10, 64)
	if err != nil || !hmac.Equal([]byte(code), []byte(ticketCode(s.ticketSecret(p[2]), p[1], p[2], step))) {
		return ticketCheck{}, "bad_ticket"
	}
	t := ticketCheck{RegID: p[2]}
	if p[1] != ev.ID {
		return t, "wrong_event"
	}
	if ev.Settings.TicketMode != "rotating" {
		return t, "ok"
	}
	if step == 0 {
		t.IDCheck = true
		return t, "ok"
	}
	if d := at/ticketStep - step; d < -2 || d > 2 {
		return t, "stale"
	}
	return t, "ok"
}
