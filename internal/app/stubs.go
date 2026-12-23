package app

import (
	"context"
	"database/sql"
)

func (s *Server) loadKey() ([]byte, error)      { return nil, nil }
func (s *Server) drainOutbox(context.Context)   {}
func (s *Server) sweep(context.Context) error   { return nil }
func (s *Server) promote(*sql.Tx, string) error { return nil }
