#!/usr/bin/env bash
# Disposable PostgreSQL validation for spec v1.0.1 mechanisms (Tarefa 7.2).
# Usage: bash run_all.sh [--keep]   (default: teardown at end)
set -euo pipefail
CID="${CID:-mural-pg-validation}"
DIR="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$DIR/logs"
KEEP=0; [ "${1:-}" = "--keep" ] && KEEP=1

cleanup() {
  if [ "$KEEP" -eq 0 ]; then
    echo "--- tearing down disposable container $CID ---"
    podman rm -f "$CID" >/dev/null 2>&1 || true
  else
    echo "--- keeping container $CID (remove with: podman rm -f $CID) ---"
  fi
}
trap cleanup EXIT

podman rm -f "$CID" >/dev/null 2>&1 || true
podman run -d --name "$CID" \
  -e POSTGRES_DB=validation -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD=testonly \
  -p 127.0.0.1:55432:5432 \
  docker.io/library/postgres:16-alpine >/dev/null

echo "--- waiting for PostgreSQL ---"
for i in $(seq 1 60); do
  if podman exec "$CID" psql -U postgres -d validation -Atc "SELECT 1" >/dev/null 2>&1; then break; fi
  sleep 1
done
VERSION=$(podman exec "$CID" psql -U postgres -d validation -Atc "SELECT version();")
echo "SERVER_VERSION: $VERSION" | tee "$DIR/logs/environment.log"
podman exec "$CID" psql -U postgres -d validation -Atc "SELECT 'server_version_num='||current_setting('server_version_num');" | tee -a "$DIR/logs/environment.log"

exec_sql() { echo "--- $1 ---"; podman exec -i "$CID" psql -U postgres -d validation -v ON_ERROR_STOP=1 -q < "$DIR/sql/$1"; }

exec_sql 00_schema_experimental.sql 2>&1 | tee "$DIR/logs/00_schema.log"
exec_sql 10_tests_sequential.sql 2>&1 | tee "$DIR/logs/10_sequential.log"
exec_sql 15_seed_concurrent.sql 2>&1 | tee "$DIR/logs/15_seed.log"
CID="$CID" bash "$DIR/sql/20_tests_concurrent.sh" 2>&1 | tee "$DIR/logs/20_concurrent.log"
exec_sql 16_tests_lists_negative.sql 2>&1 | tee "$DIR/logs/16_lists_negative.log"
exec_sql 30_o3_seen_at.sql 2>&1 | tee "$DIR/logs/30_o3.log"
echo "ALL DONE (logs in $DIR/logs)"
