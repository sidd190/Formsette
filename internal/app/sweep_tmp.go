package app

import "context"

func (s *Server) drainOutbox(context.Context) {}
func (s *Server) sweep(context.Context) error { return nil }
