#!/usr/bin/env bash
set -Eeuo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

if ! command -v pnpm >/dev/null 2>&1; then
  echo "pnpm is required. Install Node.js 20.12+ and pnpm, then run this script again." >&2
  exit 1
fi

if [[ ! -d node_modules ]]; then
  echo "Dependencies are missing. Run: pnpm install" >&2
  exit 1
fi
if [[ ! -f apps/api/.env ]]; then
  echo "Missing apps/api/.env. Copy apps/api/.env.example and configure it first." >&2
  exit 1
fi

pids=()
cleanup() {
  trap - INT TERM EXIT
  echo "Stopping Testwise web services..."
  for pid in "${pids[@]}"; do kill "$pid" 2>/dev/null || true; done
  for pid in "${pids[@]}"; do wait "$pid" 2>/dev/null || true; done
}
trap cleanup INT TERM EXIT

start_service() {
  local name="$1"; shift
  echo "Starting $name..."
  "$@" &
  pids+=("$!")
}

# Build shared workspace package once, then launch API, admin and student web.
pnpm build:shared
start_service "API (http://localhost:4000)" pnpm --filter @testwise/api dev -- --host 127.0.0.1
start_service "Admin (http://localhost:5173)" pnpm --filter @testwise/admin dev -- --host 127.0.0.1
start_service "Student web (http://localhost:8081)" pnpm --filter @testwise/mobile web -- --port 8081 --localhost

echo
 echo "Testwise is starting:"
echo "  Student web: http://localhost:8081"
echo "  Admin:       http://localhost:5173"
echo "  API:         http://localhost:4000"
echo "Press Ctrl+C to stop all services."

# Exit if any child exits; trap then stops the others.
while :; do
  for pid in "${pids[@]}"; do
    if ! kill -0 "$pid" 2>/dev/null; then
      wait "$pid" || true
      echo "A service exited; stopping the rest." >&2
      exit 1
    fi
  done
  sleep 1
done
