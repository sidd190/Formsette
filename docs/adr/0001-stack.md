# ADR 1: One Go binary, SQLite, embedded web app

Status: accepted

- Go with the standard library router, `modernc.org/sqlite` (no cgo), React built by Vite and embedded with `embed`.
- SQLite in WAL with `synchronous=FULL`: a committed registration survives a process kill or power loss on a filesystem that honours fsync.
- One connection writes (writes queue in Go, never `SQLITE_BUSY`), a small pool reads.
- Uploaded files are blobs in the database (5 MB cap), so a backup is one file and there is no object store to run.
- Email and webhooks go through an outbox table drained by a goroutine. No queue service.
- Not chosen: PostgreSQL (second service to run), microservices (non-goal), Frappe (spec).
- Trade-off: one server, one writer. Enough for the stated load (500 check-ins in 10 minutes). Move to PostgreSQL if many large institutions share a deployment.
