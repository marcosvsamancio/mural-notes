#!/usr/bin/env bash
# Disposable PostgreSQL experiments 7.8 (locks §3.6 + normalization equivalence).
# Usage: bash run_all.sh [--keep]
set -euo pipefail
CID="${CID:-mural-pg-validation}"
DIR="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$DIR/logs"
KEEP=0; [ "${1:-}" = "--keep" ] && KEEP=1
cleanup() {
  if [ "$KEEP" -eq 0 ]; then podman rm -f "$CID" >/dev/null 2>&1 || true; echo "--- container removed ---";
  else echo "--- keeping container $CID ---"; fi
}
trap cleanup EXIT
podman rm -f "$CID" >/dev/null 2>&1 || true
podman run -d --name "$CID" -e POSTGRES_DB=validation -e POSTGRES_USER=postgres \
  -e POSTGRES_PASSWORD=testonly -p 127.0.0.1:55433:5432 \
  docker.io/library/postgres:16-alpine >/dev/null
for i in $(seq 1 60); do
  podman exec "$CID" psql -U postgres -d validation -Atc "SELECT 1" >/dev/null 2>&1 && break; sleep 1
done
VERSION=$(podman exec "$CID" psql -U postgres -d validation -Atc "SELECT version();")
echo "SERVER_VERSION: $VERSION" | tee "$DIR/logs/environment.log"
exec_sql() { echo "--- $1 ---"; podman exec -i -e PGOPTIONS="-c search_path=validation,public" "$CID" psql -U postgres -d validation -v ON_ERROR_STOP=1 -q < "$DIR/sql/$1"; }
exec_sql 00_schema_locks.sql 2>&1 | tee "$DIR/logs/00_schema.log"
exec_sql 10_seed.sql 2>&1 | tee "$DIR/logs/10_seed.log"
exec_sql 20_rollback.sql 2>&1 | tee "$DIR/logs/20_rollback.log"
CID="$CID" bash "$DIR/sql/21_tests_concurrent.sh" 2>&1 | tee "$DIR/logs/21_concurrent.log"
echo "--- normalization ---"
python3 "$DIR/normalization/sqlite_normalize.py" 2>&1 | tee "$DIR/logs/norm_sqlite.log"
node "$DIR/normalization/js_normalize.mjs" 2>&1 | tee "$DIR/logs/norm_js.log"
podman exec -i "$CID" psql -U postgres -d validation -v ON_ERROR_STOP=1 -At -q < "$DIR/normalization/pg_normalize.sql" > "$DIR/normalization/results_pg.json" 2>"$DIR/logs/norm_pg.log" || true
python3 "$DIR/normalization/compare.py" 2>&1 | tee "$DIR/logs/norm_compare.log"
echo "ALL DONE"
