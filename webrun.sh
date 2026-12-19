#!/usr/bin/env bash
set -Eeuo pipefail

ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

resolve_tailscale_ip() {
  local ip="${TAILSCALE_IP:-}"
  if [[ -z "$ip" ]] && command -v tailscale >/dev/null 2>&1; then
    ip="$(tailscale ip -4 2>/dev/null | head -n1 | tr -d '[:space:]' || true)"
  fi
  if [[ -z "$ip" ]] && command -v ip >/dev/null 2>&1; then
    ip="$(ip -4 -o addr show dev tailscale0 2>/dev/null | awk '{print $4}' | cut -d/ -f1 | head -n1 || true)"
  fi
  if [[ ! "$ip" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]]; then
    echo "Could not determine a Tailscale IPv4 address. Ensure Tailscale is connected or pass TAILSCALE_IP=<ip>." >&2
    exit 1
  fi
  printf '%s' "$ip"
}

TAILSCALE_IP="$(resolve_tailscale_ip)"
API_PORT="${API_PORT:-4000}"
ADMIN_PORT="${ADMIN_PORT:-5173}"
STUDENT_PORT="${STUDENT_PORT:-8081}"

API_URL="http://${TAILSCALE_IP}:${API_PORT}"
ADMIN_URL="http://${TAILSCALE_IP}:${ADMIN_PORT}"
STUDENT_URL="http://${TAILSCALE_IP}:${STUDENT_PORT}"
LOG_DIR="$ROOT/.dev-logs"
STARTUP_TIMEOUT=${STARTUP_TIMEOUT:-900}
STARTUP_STARTED=$SECONDS

if [[ ! "$STARTUP_TIMEOUT" =~ ^[1-9][0-9]*$ ]]; then
  echo "STARTUP_TIMEOUT must be a positive number of seconds." >&2
  exit 1
fi

for command in pnpm docker curl setsid node; do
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
names=("API" "Admin panel" "Student web")
urls=("$API_URL/health" "$ADMIN_URL" "$STUDENT_URL")
logs=("$LOG_DIR/api.log" "$LOG_DIR/admin.log" "$LOG_DIR/mobile-web.log")
estimates=(120 30 15)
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

echo "Tailscale IP detected: $TAILSCALE_IP (web-only mode)"
echo "Starting PostgreSQL, Redis and LiveKit, and building @testwise/shared..."
docker compose up -d &
docker_pid=$!
pnpm build:shared &
shared_pid=$!
setup_failed=0
wait "$docker_pid" || setup_failed=1
wait "$shared_pid" || setup_failed=1
(( setup_failed == 0 )) || exit 1

if [[ ${TESTWISE_SKIP_WEB_EXPORT:-0} != 1 ]] || [[ ! -f apps/mobile/dist/index.html ]]; then
  echo "Exporting Student Web SPA for $API_URL..."
  if ! EXPO_PUBLIC_API_URL="$API_URL" EXPO_OFFLINE="${EXPO_OFFLINE:-1}" \
    pnpm --filter @testwise/mobile exec npx expo export --platform web >"$LOG_DIR/mobile-export.log" 2>&1 \
    || ! node "$ROOT/apps/mobile/scripts/patch-web-html.mjs" >>"$LOG_DIR/mobile-export.log" 2>&1; then
    echo "Student Web export failed. Log: $LOG_DIR/mobile-export.log" >&2
    tail -n 30 "$LOG_DIR/mobile-export.log" >&2 || true
    exit 1
  fi
fi

if [[ ${TESTWISE_API_MODE:-watch} == compiled ]]; then
  [[ -f apps/api/dist/main.js ]] || pnpm --filter @testwise/api build
  start_service 0 env \
    HOST="$TAILSCALE_IP" \
    PORT="$API_PORT" \
    PUBLIC_BASE_URL="$API_URL" \
    CORS_ORIGINS="${ADMIN_URL},${STUDENT_URL}" \
    pnpm --filter @testwise/api start
else
  start_service 0 env \
    HOST="$TAILSCALE_IP" \
    PORT="$API_PORT" \
    PUBLIC_BASE_URL="$API_URL" \
    CORS_ORIGINS="${ADMIN_URL},${STUDENT_URL}" \
    pnpm --filter @testwise/api dev
fi

start_service 1 env \
  VITE_API_URL="$API_URL" \
  pnpm --filter @testwise/admin dev --host "$TAILSCALE_IP" --port "$ADMIN_PORT" --strictPort

start_service 2 node "$ROOT/scripts/serve-mobile-web.mjs" \
  --host "$TAILSCALE_IP" \
  --port "$STUDENT_PORT" \
  --dir "$ROOT/apps/mobile/dist"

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

printf '\nTestwise (Tailscale Web-Only) is ready after %ss.\n' "$((SECONDS - STARTUP_STARTED))"
printf '  Tailscale IP: %s\n' "$TAILSCALE_IP"
printf '  Student Web:  %s\n' "$STUDENT_URL"
printf '  Admin Panel:  %s\n' "$ADMIN_URL"
printf '  Backend API:  %s/health\n' "$API_URL"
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
