#!/usr/bin/env bash
# Starts a throwaway server and runs the door load test against it. WINDOW=1m BURST_AT=30s for a quick run.
set -euo pipefail
cd "$(dirname "$0")/.."
dir=$(mktemp -d)
CGO_ENABLED=0 go build -o "$dir/formsette" .
export FORMSETTE_DB="$dir/db" FORMSETTE_ADDR=127.0.0.1:3303 FORMSETTE_BASE_URL=http://127.0.0.1:3303
"$dir/formsette" 2>"$dir/server.log" &
pid=$!
trap 'kill $pid; rm -rf "$dir"' EXIT
sleep 1
link=$("$dir/formsette" admin load@example.edu)
cookie=$(curl -sf -D - -o /dev/null -H 'Content-Type: application/json' -d "{\"token\":\"${link#*#}\"}" "$FORMSETTE_BASE_URL/api/auth/use" | sed -n 's/^[Ss]et-[Cc]ookie: \([^;]*\).*/\1/p')
K6=${K6:-$(command -v k6 || echo "nix run nixpkgs#k6 --")}
$K6 run -e BASE="$FORMSETTE_BASE_URL" -e COOKIE="$cookie" -e WINDOW="${WINDOW:-10m}" -e BURST_AT="${BURST_AT:-5m}" load/door.js
