# Formsette

Runs a campus event from the sign-up form to the club-hours sheet: form, shortlist, messages, RSVP, QR check-in at the door, attendance and export.

One Go program with the web app inside it, one SQLite file. AGPL-3.0-or-later.

## Run it

```sh
docker build -t formsette .
docker run -d --name formsette -p 3300:3300 -v formsette:/data -e FORMSETTE_BASE_URL=https://events.example.edu formsette
docker exec formsette formsette admin you@example.edu   # prints your sign-in link
```

Put it behind a reverse proxy with HTTPS. Phones only give a web page the camera, and the code needed to check tickets, over HTTPS (or on localhost).

| Variable | Meaning |
|---|---|
| `FORMSETTE_BASE_URL` | Public address, used in links |
| `FORMSETTE_DB` | Database file |
| `FORMSETTE_ADDR` | Listen address |
| `FORMSETTE_SMTP_ADDR`, `_USER`, `_PASSWORD`, `_FROM` | Mail server. Without it mail waits in the queue |
| `FORMSETTE_OIDC_ISSUER`, `_CLIENT_ID`, `_CLIENT_SECRET` | Optional single sign-on. Redirect URI: `BASE_URL/api/auth/oidc/callback` |
| `FORMSETTE_TRUST_PROXY=1` | Take client addresses from `X-Forwarded-For`. Set it only behind your own proxy |
| `FORMSETTE_ALLOW_PRIVATE_WEBHOOKS=1` | Let webhooks call private network addresses |

## Back up and restore

```sh
docker exec formsette formsette backup /data/backup.db   # safe while running
docker cp formsette:/data/backup.db .
```

To restore, stop the server, put the backup where `FORMSETTE_DB` points, delete the `-wal` and `-shm` files next to it, and start. The database holds the signing key, so links and tickets keep working. Keep backups as private as the data.

## Develop

Needs Go 1.26 and Node 24.

```sh
cd web && npm ci && npm run build && cd ..
go run .                      # http://localhost:3300
go run . admin you@example.edu
cd web && npm run dev         # reloading front end on :3301
```

## Check

```sh
CGO_ENABLED=0 go vet . ./internal/... && CGO_ENABLED=0 go test . ./internal/...
cd web && npm test && npm run lint && npm run build && npm run e2e
load/run.sh                   # 10 minute door test; WINDOW=1m BURST_AT=30s for a short one
```

`npm run e2e` uses Chrome at `/run/current-system/sw/bin/google-chrome-stable`; set `CHROME` to use another.

Design decisions are in `docs/adr/`. The API is described at `/api-docs` on a running server.

## The official club-hours template

The XLSX export is a plain sheet: one heading row, then one row per person. When the college's official template arrives:

1. **Only the columns differ.** No code. Set headings and order under Event, Settings, "Export and sheet" (stored as `settings.columns` and `settings.sheetTitle`; "Use as default for new events" copies them on).
2. **It needs a value we do not fill yet** (department, semester, roll format). Add the key in `cell()` in `internal/app/export.go`, and the same key in `KEYS` in `web/src/pages/Settings.tsx`. A form question is already available as `answer:<question id>`.
3. **It has a fixed header block, merged cells, borders or signature lines.** `writeXLSX()` in `internal/app/export.go` writes none of these. Replace it, for the attendance scope only, with one that fills the official file: `table()` already returns the rows. Keep `safeCell` and the CSV path as they are.
4. **The printed sheet must match too.** It is `Sheet` in `web/src/pages/Print.tsx`.

Where the defaults live: `defaultColumns` in `export.go` and `DEFAULT_COLUMNS` in `Settings.tsx`. Change both together.
