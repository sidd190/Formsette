package app

import "context"

func (s *Server) loadKey() ([]byte, error) { return nil, nil }
func (s *Server) drainOutbox(context.Context) {}
func (s *Server) sweep(context.Context) error { return nil }
