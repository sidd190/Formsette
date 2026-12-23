package app

import (
	"bytes"
	"crypto/tls"
	"encoding/base64"
	"mime"
	"net"
	"net/mail"
	"net/smtp"
	"strings"
	"time"
)

var oneLine = strings.NewReplacer("\r", " ", "\n", " ")

func wrap64(data []byte) string {
	e := base64.StdEncoding.EncodeToString(data)
	var b strings.Builder
	for len(e) > 76 {
		b.WriteString(e[:76] + "\r\n")
		e = e[76:]
	}
	return b.String() + e + "\r\n"
}

func buildMessage(from string, r outboxRow) []byte {
	var b bytes.Buffer
	b.WriteString("From: " + oneLine.Replace(from) + "\r\nTo: " + oneLine.Replace(r.target) +
		"\r\nSubject: " + mime.QEncoding.Encode("utf-8", oneLine.Replace(r.subject)) +
		"\r\nDate: " + time.Now().Format(time.RFC1123Z) + "\r\nMessage-ID: <" + r.id + "@formsette>\r\nMIME-Version: 1.0\r\n")
	text := "Content-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n" + wrap64([]byte(r.body))
	if r.ics == "" {
		b.WriteString(text)
		return b.Bytes()
	}
	edge := "fs-" + r.id
	b.WriteString("Content-Type: multipart/mixed; boundary=" + edge + "\r\n\r\n--" + edge + "\r\n" + text +
		"--" + edge + "\r\nContent-Type: text/calendar; charset=utf-8; method=PUBLISH\r\nContent-Disposition: attachment; filename=event.ics\r\nContent-Transfer-Encoding: base64\r\n\r\n" +
		wrap64([]byte(r.ics)) + "--" + edge + "--\r\n")
	return b.Bytes()
}

func (s *Server) sendMail(r outboxRow) error {
	host, port, err := net.SplitHostPort(s.cfg.SMTPAddr)
	if err != nil {
		return err
	}
	conn, err := net.DialTimeout("tcp", s.cfg.SMTPAddr, 10*time.Second)
	if err != nil {
		return err
	}
	conn.SetDeadline(time.Now().Add(30 * time.Second))
	cfg := &tls.Config{ServerName: host, MinVersion: tls.VersionTLS12}
	if port == "465" {
		conn = tls.Client(conn, cfg)
	}
	c, err := smtp.NewClient(conn, host)
	if err != nil {
		conn.Close()
		return err
	}
	defer c.Close()
	if ok, _ := c.Extension("STARTTLS"); ok {
		if err := c.StartTLS(cfg); err != nil {
			return err
		}
	}
	if s.cfg.SMTPUser != "" {
		// PlainAuth refuses to send the password without TLS, except to localhost.
		if err := c.Auth(smtp.PlainAuth("", s.cfg.SMTPUser, s.cfg.SMTPPass, host)); err != nil {
			return err
		}
	}
	from, err := mail.ParseAddress(s.cfg.SMTPFrom)
	if err != nil {
		return err
	}
	if err := c.Mail(from.Address); err != nil {
		return err
	}
	if err := c.Rcpt(r.target); err != nil {
		return err
	}
	w, err := c.Data()
	if err != nil {
		return err
	}
	if _, err := w.Write(buildMessage(from.String(), r)); err != nil {
		return err
	}
	if err := w.Close(); err != nil {
		return err
	}
	return c.Quit()
}
