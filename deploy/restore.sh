#!/usr/bin/env bash
# Restore a dump made by backup.sh. REPLACES all TaskPulse data.
#
#   deploy/restore.sh deploy/backups/taskpulse-20261208-031700.sql.gz
#
# Asks for confirmation (YES=1 skips it). With the default docker setup the API is stopped during the restore
# and started again afterwards. PSQL overrides the client command (tests point it at a local Postgres).
set -euo pipefail
cd "$(dirname "$0")"

file="${1:?usage: restore.sh <backup.sql.gz>}"
[ -f "$file" ] || { echo "No such file: $file" >&2; exit 1; }
gzip -t "$file" || { echo "Not a valid gzip file: $file" >&2; exit 1; }

if [ "${YES:-}" != 1 ]; then
  echo "This REPLACES all TaskPulse data with: $file"
  read -r -p "Type 'restore' to continue: " answer || answer=""
  [ "$answer" = restore ] || { echo "Cancelled."; exit 1; }
fi

psql_cmd="${PSQL:-docker compose exec -T db psql -U taskpulse -d taskpulse}"
if [ -z "${PSQL:-}" ]; then
  docker compose stop api
  trap 'docker compose start api' EXIT
fi

# One transaction: a failure part-way leaves the database exactly as it was.
# shellcheck disable=SC2086
gunzip -c "$file" | $psql_cmd -v ON_ERROR_STOP=1 --single-transaction -q > /dev/null
echo "Restored from $file"
