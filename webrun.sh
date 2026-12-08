#!/usr/bin/env bash
set -Eeuo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

API_URL="http://localhost:4000"
ADMIN_URL="http://localhost:5173"
STUDENT_URL="http://localhost:8081"
LOG_DIR="$ROOT/.dev-logs"
STARTUP_TIMEOUT=${STARTUP_TIMEOUT:-900}
STARTUP_STARTED=$SECONDS
if [[ ! "$STARTUP_TIMEOUT" =~ ^[1-9][0-9]*$ ]]; then
  echo "STARTUP_TIMEOUT must be a positive number of seconds." >&2
  exit 1
fi

for command in pnpm docker curl setsid; do
  if ! command -v "$command" >/dev/null 2>&1; then
    echo "Missing required command: $command" >&2
    exit 1
  fi
done

if [[ ! -d node_modules ]]; then
  echo "Dependencies are missing. Run: pnpm install" >&2
  exit 1
fi
if [[ ! -f apps/api/.env ]]; then
  echo "Missing apps/api/.env. Copy apps/api/.env.example and configure it first." >&2
  exit 1
fi

mkdir -p "$LOG_DIR"
names=("API" "Admin" "Student web")
urls=("$API_URL/health" "$ADMIN_URL" "$STUDENT_URL")
logs=("$LOG_DIR/api.log" "$LOG_DIR/admin.log" "$LOG_DIR/mobile.log")
estimates=(180 30 120)
pids=(0 0 0)
ready=(0 0 0)
probe() { curl --silent --fail --max-time 2 --output /dev/null "$1"; }

cleanup() {
  local pid
  for pid in "${pids[@]}"; do
    if (( pid > 0 )); then kill -TERM -- "-$pid" 2>/dev/null || true; fi
  done
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

start_service() {
  local index=$1
  shift
  if probe "${urls[index]}"; then
    ready[index]=1
    echo "Using running ${names[index]} at ${urls[index]}"
    return
  fi
  setsid "$@" >"${logs[index]}" 2>&1 &
  pids[index]=$!
}

echo "Starting PostgreSQL, Redis and LiveKit, and building the shared package..."
docker compose up -d &
docker_pid=$!
pnpm build:shared &
shared_pid=$!
setup_failed=0
wait "$docker_pid" || setup_failed=1
wait "$shared_pid" || setup_failed=1
(( setup_failed == 0 )) || exit 1

# Compiled mode skips the API watcher when explicitly requested.
if [[ ${TESTWISE_API_MODE:-watch} == compiled ]]; then
  [[ -f apps/api/dist/main.js ]] || { echo "Build the API before using compiled mode." >&2; exit 1; }
  start_service 0 pnpm --filter @testwise/api start
else
  start_service 0 pnpm --filter @testwise/api dev
fi
admin_host=127.0.0.1
expo_host=--localhost
if [[ ${TESTWISE_NETWORK:-0} == 1 ]]; then
  admin_host=0.0.0.0
  expo_host=--lan
fi
start_service 1 pnpm --filter @testwise/admin dev --host "$admin_host" --strictPort
start_service 2 env EXPO_OFFLINE="${EXPO_OFFLINE:-1}" pnpm --filter @testwise/mobile web --port 8081 "$expo_host"

failed_service() {
  echo "${names[$1]} $2. Log: ${logs[$1]}" >&2
  tail -n 30 "${logs[$1]}" >&2 || true
}

started=$SECONDS
while :; do
  elapsed=$((SECONDS - started))
  probes=()
  for i in "${!names[@]}"; do
    if (( !ready[i] )); then
      probe "${urls[i]}" &
      probes[i]=$!
    fi
  done
  for i in "${!probes[@]}"; do
    if wait "${probes[i]}"; then
      ready[i]=1
      printf '  %s ready after %ss\n' "${names[i]}" "$((SECONDS - started))"
    elif ! kill -0 "${pids[i]}" 2>/dev/null; then
      failed_service "$i" "exited during startup"
      exit 1
    fi
  done
  if (( ready[0] && ready[1] && ready[2] )); then break; fi
  if (( elapsed >= STARTUP_TIMEOUT )); then
    for i in "${!names[@]}"; do
      if (( !ready[i] )); then failed_service "$i" "timed out after ${STARTUP_TIMEOUT}s"; fi
    done
    exit 1
  fi
  printf '[%ss elapsed]' "$elapsed"
  for i in "${!names[@]}"; do
    if (( ready[i] )); then
      printf ' %s: ready.' "${names[i]}"
    elif (( elapsed < estimates[i] )); then
      printf ' %s: ~%ss remaining.' "${names[i]}" "$((estimates[i] - elapsed))"
    else
      printf ' %s: running past estimate (log: %s).' "${names[i]}" "${logs[i]}"
    fi
  done
  printf '\n'
  sleep 5
done

printf '\nTestwise is ready after %ss.\n' "$((SECONDS - STARTUP_STARTED))"
printf '  Student web: %s\n  Pet Studio:  %s/pet-studio\n  API health:  %s/health\n' "$STUDENT_URL" "$ADMIN_URL" "$API_URL"
echo "Press Ctrl+C to stop the app processes started by this launcher."
if (( pids[0] == 0 && pids[1] == 0 && pids[2] == 0 )); then exit 0; fi

while :; do
  for i in "${!pids[@]}"; do
    if (( pids[i] > 0 )) && ! kill -0 "${pids[i]}" 2>/dev/null; then
      failed_service "$i" "exited"
      exit 1
    fi
  done
  sleep 2
done
