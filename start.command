#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

if command -v node >/dev/null 2>&1; then
  echo "Starting StarPop Match-3 with Node.js..."
  exec node start.mjs --open
elif command -v python3 >/dev/null 2>&1; then
  PORT=4173
  URL="http://127.0.0.1:${PORT}"
  echo "Node.js not found; falling back to Python static server at ${URL}"
  (sleep 1 && open "${URL}" >/dev/null 2>&1 || true) &
  exec python3 -m http.server "${PORT}" --bind 127.0.0.1
else
  echo "Neither node nor python3 was found. Opening index.html directly..."
  open "./index.html"
fi
