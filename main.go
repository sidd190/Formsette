// Command formsette runs campus events from the form to the club-hours sheet.
package main

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"formsette/internal/app"
	"formsette/web"
)

const usage = `formsette [serve]              start the server
formsette admin EMAIL          make EMAIL the server admin and print a sign-in link
formsette login-link EMAIL     print a one-time sign-in link (recovery without mail)
formsette backup FILE          copy the database to FILE while running

Settings come from the environment: FORMSETTE_ADDR, FORMSETTE_DB, FORMSETTE_BASE_URL,
FORMSETTE_SMTP_ADDR, FORMSETTE_SMTP_USER, FORMSETTE_SMTP_PASSWORD, FORMSETTE_SMTP_FROM,
FORMSETTE_OIDC_ISSUER, FORMSETTE_OIDC_CLIENT_ID, FORMSETTE_OIDC_CLIENT_SECRET,
FORMSETTE_TRUST_PROXY=1, FORMSETTE_ALLOW_PRIVATE_WEBHOOKS=1`

func main() {
	if err := run(os.Args[1:]); err != nil {
		log.Fatal(err)
	}
}

func run(args []string) error {
	syscall.Umask(0o077) // the database and its backups hold the signing key
	env := os.Getenv
	addr := cmp.Or(env("FORMSETTE_ADDR"), "127.0.0.1:3300")
	cfg := app.Config{
		DBPath:     cmp.Or(env("FORMSETTE_DB"), "formsette.db"),
		BaseURL:    cmp.Or(env("FORMSETTE_BASE_URL"), "http://localhost:3300"),
		SMTPAddr:   env("FORMSETTE_SMTP_ADDR"),
		SMTPUser:   env("FORMSETTE_SMTP_USER"),
		SMTPPass:   env("FORMSETTE_SMTP_PASSWORD"),
		SMTPFrom:   cmp.Or(env("FORMSETTE_SMTP_FROM"), "Formsette <formsette@localhost>"),
		OIDCIssuer: env("FORMSETTE_OIDC_ISSUER"),
		OIDCClient: env("FORMSETTE_OIDC_CLIENT_ID"),
		OIDCSecret: env("FORMSETTE_OIDC_CLIENT_SECRET"),

		TrustProxy:        env("FORMSETTE_TRUST_PROXY") == "1",
		AllowPrivateHooks: env("FORMSETTE_ALLOW_PRIVATE_WEBHOOKS") == "1",
	}
	cmd := "serve"
	if len(args) > 0 {
		cmd = args[0]
	}
	switch {
	case cmd == "backup" && len(args) == 2:
		return app.Backup(cfg.DBPath, args[1])
	case (cmd == "admin" || cmd == "login-link") && len(args) == 2:
		s, err := app.New(cfg, web.FS())
		if err != nil {
			return err
		}
		defer s.Close()
		link, err := s.LoginLink(args[1], cmd == "admin")
		if err != nil {
			return err
		}
		fmt.Println(link)
		return nil
	case cmd != "serve":
		return errors.New(usage)
	}
	s, err := app.New(cfg, web.FS())
	if err != nil {
		return err
	}
	defer s.Close()
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	worker := make(chan struct{})
	go func() { defer close(worker); s.Run(ctx) }()
	srv := &http.Server{Addr: addr, Handler: s.Handler(), ReadHeaderTimeout: 10 * time.Second, ReadTimeout: time.Minute, WriteTimeout: 2 * time.Minute, IdleTimeout: 2 * time.Minute}
	l, err := net.Listen("tcp", addr)
	if err != nil {
		return err
	}
	log.Printf("formsette on %s, public address %s", addr, cfg.BaseURL)
	if err := serve(ctx, srv, l); err != nil {
		return err
	}
	<-worker // deliveries in flight record their result before the database closes
	return nil
}

// serve runs until ctx ends, then waits for the requests in flight.
func serve(ctx context.Context, srv *http.Server, l net.Listener) error {
	done := make(chan struct{})
	go func() {
		defer close(done)
		<-ctx.Done()
		c, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		srv.Shutdown(c)
	}()
	if err := srv.Serve(l); !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	<-done // Serve returns as soon as Shutdown starts
	return nil
}
