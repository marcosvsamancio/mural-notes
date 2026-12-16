#!/usr/bin/env bash
# =============================================================================
# Fatia B — Etapa 1: Validação local em PostgreSQL 16 descartável (Podman).
# Aplica stub auth + todas as migrations locais até 20261216150000 e executa
# os testes sequenciais e concorrentes de `private.apply_list_reorder`.
# =============================================================================
set -euo pipefail

CID="${CID:-mural-fatia-b-etapa1}"
DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$DIR/../../.." && pwd)"
LOGDIR="$DIR/logs"
mkdir -p "$LOGDIR"

cleanup() {
  podman rm -f "$CID" >/dev/null 2>&1 || true
  echo "--- container removed ---"
}
trap cleanup EXIT

podman rm -f "$CID" >/dev/null 2>&1 || true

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
echo "SERVER_VERSION: $VERSION" | tee "$LOGDIR/etapa1_environment.log"

run_file() {
  local label="$1" file="$2"
  echo "--- $label ---"
  podman exec -i "$CID" psql -U postgres -d validation -v ON_ERROR_STOP=1 -q \
    < "$file" 2>&1 | tee "$LOGDIR/$label.log"
}

run_file etapa1_00_stub "$DIR/local-pg-stub.sql"
run_file etapa1_01_poc "$ROOT/supabase/migrations/20261211234814_20261211190000_revocation_poc_schema.sql"
run_file etapa1_02_uploader "$ROOT/supabase/migrations/20261214210000_uploader_receipts.sql"
run_file etapa1_03_fatia_a "$ROOT/supabase/migrations/20261215120000_cards_completion_timezone.sql"
run_file etapa1_04_fatia_b_base "$ROOT/supabase/migrations/20261216120000_card_list_items.sql"
run_file etapa1_05_fatia_b_upload "$ROOT/supabase/migrations/20261216130000_card_list_items_upload.sql"
run_file etapa1_06_fatia_b_pub "$ROOT/supabase/migrations/20261216140000_card_list_items_publication.sql"
run_file etapa1_07_etapa1_reorder "$ROOT/supabase/migrations/20261216150000_private_apply_list_reorder.sql"

echo "--- sequential tests (Etapa 1) ---"
run_file etapa1_10_sequential "$DIR/etapa1_reorder_sequential.sql"
if grep -q "FALHOU" "$LOGDIR/etapa1_10_sequential.log"; then
  echo "ERRO: FALHOU encontrado em etapa1_10_sequential.log" >&2
  exit 1
fi
PASS_COUNT=$(grep -c "PASSOU:" "$LOGDIR/etapa1_10_sequential.log" || true)
echo "ETAPA1_SEQUENTIAL_PASS_COUNT=$PASS_COUNT" | tee -a "$LOGDIR/etapa1_10_sequential.log"

echo "--- concurrent tests (Etapa 1) ---"
CID="$CID" LOGDIR="$LOGDIR" bash "$DIR/etapa1_reorder_concurrent.sh" 2>&1 | tee "$LOGDIR/etapa1_20_concurrent.log"

if grep -R -E "40P01|deadlock detected" "$LOGDIR"/etapa1_*.log >/dev/null 2>&1; then
  echo "ERRO: deadlock detectado nos logs da Etapa 1" >&2
  exit 1
fi
echo "DEADLOCK_SCAN: none found"
echo "ETAPA 1 ALL DONE"
