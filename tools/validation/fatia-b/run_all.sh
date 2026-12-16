#!/usr/bin/env bash
# =============================================================================
# Fatia B (Entrega 1) — validação local em PostgreSQL 16 descartável (Podman).
# Aplica stub auth + migrations da POC/uploader/Fatia A/Fatia B e executa:
#   * tests_sequential.sql (T01–T20 + atomicidade SQL da criação composta);
#   * tests_concurrent.sh  (C1–C6: locks, concorrência, deadlock scan).
# O container é removido ao final (salvo --keep). Nada remoto é acessado.
# Uso: bash tools/validation/fatia-b/run_all.sh [--keep]
# =============================================================================
set -euo pipefail

CID="${CID:-mural-fatia-b-validation}"
DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$DIR/../../.." && pwd)"
LOGDIR="$DIR/logs"
mkdir -p "$LOGDIR"

KEEP=0
[ "${1:-}" = "--keep" ] && KEEP=1

cleanup() {
  if [ "$KEEP" -eq 0 ]; then
    podman rm -f "$CID" >/dev/null 2>&1 || true
    echo "--- container removed ---"
  else
    echo "--- keeping container $CID ---"
  fi
}
trap cleanup EXIT

podman rm -f "$CID" >/dev/null 2>&1 || true

# wal_level=logical é exigido pela migration da POC (publication powersync).
podman run -d --name "$CID" \
  -e POSTGRES_DB=validation -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD=testonly \
  docker.io/library/postgres:16-alpine -c wal_level=logical >/dev/null

for _ in $(seq 1 60); do
  if podman exec "$CID" psql -U postgres -d validation -Atc "SELECT 1" >/dev/null 2>&1; then
    break
  fi
  sleep 1
done

VERSION=$(podman exec "$CID" psql -U postgres -d validation -Atc "SELECT version();")
echo "SERVER_VERSION: $VERSION" | tee "$LOGDIR/environment.log"

run_file() {
  local label="$1" file="$2"
  echo "--- $label ---"
  podman exec -i "$CID" psql -U postgres -d validation -v ON_ERROR_STOP=1 -q \
    < "$file" 2>&1 | tee "$LOGDIR/$label.log"
}

run_file 00_local_stub "$DIR/local-pg-stub.sql"
run_file 01_poc "$ROOT/supabase/migrations/20261211234814_20261211190000_revocation_poc_schema.sql"
run_file 02_uploader "$ROOT/supabase/migrations/20261214210000_uploader_receipts.sql"
run_file 03_fatia_a "$ROOT/supabase/migrations/20261215120000_cards_completion_timezone.sql"
run_file 04_fatia_b "$ROOT/supabase/migrations/20261216120000_card_list_items.sql"

echo "--- sequential tests ---"
run_file 10_sequential "$DIR/tests_sequential.sql"
if grep -q "FALHOU" "$LOGDIR/10_sequential.log"; then
  echo "ERRO: FALHOU encontrado em 10_sequential.log" >&2
  exit 1
fi
PASS_COUNT=$(grep -c "PASSOU:" "$LOGDIR/10_sequential.log" || true)
echo "SEQUENTIAL_PASS_COUNT=$PASS_COUNT" | tee -a "$LOGDIR/10_sequential.log"

echo "--- concurrent tests ---"
CID="$CID" bash "$DIR/tests_concurrent.sh" 2>&1 | tee "$LOGDIR/20_concurrent.log"

if grep -R -E "40P01|deadlock detected" "$LOGDIR"/*.log >/dev/null 2>&1; then
  echo "ERRO: deadlock detectado nos logs" >&2
  exit 1
fi
echo "DEADLOCK_SCAN: none found"

echo "ALL DONE"
