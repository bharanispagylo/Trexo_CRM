#!/usr/bin/env bash
# Start the API (http://localhost:5001) and UI (http://localhost:3000) together.
# Usage: ./start.sh      Ctrl+C stops both.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"

command -v npm >/dev/null || { echo "Node.js/npm is not installed: https://nodejs.org" >&2; exit 1; }

for dir in api ui; do
  if [ ! -f "$dir/.env" ]; then
    echo "Missing $dir/.env. Copy $dir/.env.example to $dir/.env and fill it in." >&2
    exit 1
  fi
done

for port in 5001 3000; do
  if lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then
    echo "Port $port is already in use. To see by what: lsof -nP -iTCP:$port -sTCP:LISTEN" >&2
    exit 1
  fi
done

# Install dependencies only where they are missing
for dir in . api ui; do
  if [ ! -d "$dir/node_modules" ]; then
    echo "Installing dependencies in $dir ..."
    (cd "$dir" && npm install)
  fi
done

exec npm run dev
