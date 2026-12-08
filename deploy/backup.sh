#!/usr/bin/env bash
# Database backup: a gzipped plain-SQL dump, timestamped, newest KEEP (default 7) kept.
#
#   deploy/backup.sh [dir]          # default dir: deploy/backups (gitignored)
#
# Cron on the VPS (daily at 03:17, as the deploy user):
#   17 3 * * * /home/deploy/taskpulse/deploy/backup.sh >> /home/deploy/taskpulse/deploy/backups/backup.log 2>&1
#
# PG_DUMP overrides the dump command (tests point it at a local Postgres); by default it runs inside the db container.
set -euo pipefail
cd "$(dirname "$0")"

dir="${1:-${BACKUP_DIR:-./backups}}"
keep="${KEEP:-7}"
dump_cmd="${PG_DUMP:-docker compose exec -T db pg_dump -U taskpulse -d taskpulse}"

mkdir -p "$dir"
out="$dir/taskpulse-$(date -u +%Y%m%d-%H%M%S).sql.gz"
tmp="$out.partial"
trap 'rm -f "$tmp"' EXIT

# --clean --if-exists: the dump drops and recreates every object, so it restores over a damaged database too.
# shellcheck disable=SC2086  # dump_cmd is a command line on purpose
$dump_cmd --clean --if-exists --no-owner --no-privileges | gzip -9 > "$tmp"
gzip -t "$tmp"
mv "$tmp" "$out"

# Retention: keep the newest $keep dumps (names sort by time); never touch other files.
ls -1 "$dir"/taskpulse-*.sql.gz | sort -r | tail -n +"$((keep + 1))" | while read -r old; do rm -f -- "$old"; done

echo "$(date -u +%FT%TZ) backup ok: $(du -h "$out" | cut -f1)"
echo "$out"
