#!/usr/bin/env bash
# One-command update on the VPS:  deploy/update.sh
#   1. backup of the database (if it is running; SKIP_BACKUP=1 skips)
#   2. git pull (fast-forward only)
#   3. rebuild the API image and restart what changed (migrations run on API start)
#   4. wait until the API is healthy and answers through Caddy; non-zero exit and the API log if not
set -euo pipefail
cd "$(dirname "$0")"

step() { printf '\n==> %s\n' "$*"; }

if [ "${SKIP_BACKUP:-0}" != 1 ] && [ -n "$(docker compose ps --status running -q db 2>/dev/null)" ]; then
  step "Backup"
  ./backup.sh
fi

step "Pull"
git -C .. pull --ff-only

step "Build and restart"
docker compose up -d --build --remove-orphans

step "Wait for the API"
api_id="$(docker compose ps -q api)"
for _ in $(seq 1 60); do
  health="$(docker inspect -f '{{.State.Health.Status}}' "$api_id" 2>/dev/null || echo unknown)"
  [ "$health" = healthy ] && break
  [ "$health" = unhealthy ] && break
  sleep 2
done
if [ "$health" != healthy ]; then
  echo "API is $health. Last log lines:" >&2
  docker compose logs --tail 60 api >&2
  exit 1
fi

# Through Caddy as well (catches a broken Caddyfile or missing static mounts). Only for DOMAIN=:80, where Caddy
# answers plain HTTP on any host name; with a real domain it would redirect to HTTPS.
if grep -qE '^DOMAIN=:80\s*$' .env 2>/dev/null; then
  docker compose exec -T caddy wget -q -O /dev/null http://127.0.0.1/api/v1/openapi.json \
    || { echo "Caddy does not reach the API" >&2; docker compose logs --tail 30 caddy >&2; exit 1; }
  docker compose exec -T caddy wget -q -O /dev/null http://127.0.0.1/index.html \
    || { echo "Caddy does not serve the frontend" >&2; exit 1; }
fi

step "Running"
docker compose ps
echo "Deployed $(git -C .. log -1 --format='%h %s')"
