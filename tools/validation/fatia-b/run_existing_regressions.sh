#!/usr/bin/env bash
# =============================================================================
# Fatia B (Entrega 1) — regressão dos testes SQL existentes pertinentes:
#   1) supabase/tests/revocation_poc_security.sql (POC + Fatia A + Fatia B);
#   2) tools/validation/upload-7_9_7/rpc-scenarios.sql (uploader de cards).
# Containers descartáveis, sem acesso remoto. Uso: bash run_existing_regressions.sh
# =============================================================================
set -euo pipefail

DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$DIR/../../.." && pwd)"
LOGDIR="$DIR/logs"
mkdir -p "$LOGDIR"

CID1="mural-fatia-b-reg-revocation"
CID2="mural-fatia-b-reg-uploader"

cleanup() {
  podman rm -f "$CID1" "$CID2" >/dev/null 2>&1 || true
  echo "--- regression containers removed ---"
}
trap cleanup EXIT

for CID in "$CID1" "$CID2"; do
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
done

apply() {
  local cid="$1" file="$2"
  podman exec -i "$cid" psql -U postgres -d validation -v ON_ERROR_STOP=1 -q < "$file"
}

apply_all_migrations() {
  local cid="$1"
  apply "$cid" "$DIR/local-pg-stub.sql"
  apply "$cid" "$ROOT/supabase/migrations/20261211234814_20261211190000_revocation_poc_schema.sql"
  apply "$cid" "$ROOT/supabase/migrations/20261214210000_uploader_receipts.sql"
  apply "$cid" "$ROOT/supabase/migrations/20261215120000_cards_completion_timezone.sql"
  apply "$cid" "$ROOT/supabase/migrations/20261216120000_card_list_items.sql"
}

echo "--- [1] revocation_poc_security.sql ---"
apply_all_migrations "$CID1"
podman exec -i "$CID1" psql -U postgres -d validation -v ON_ERROR_STOP=1 -q \
  < "$ROOT/supabase/tests/revocation_poc_security.sql" \
  > "$LOGDIR/30_revocation_security.log" 2>&1
PASS1=$(grep -c "PASSOU:" "$LOGDIR/30_revocation_security.log" || true)
grep -q "OK: todos os testes de segurança passaram" "$LOGDIR/30_revocation_security.log"
echo "REVOCATION_SECURITY_OK PASS_COUNT=$PASS1"

echo "--- [2] upload-7_9_7/rpc-scenarios.sql ---"
apply_all_migrations "$CID2"
apply "$CID2" /dev/stdin <<'SQL'
INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password,
                        email_confirmed_at, created_at, updated_at)
VALUES
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'upload-a@example.invalid', '', now(), now(), now()),
  ('bbbbbbbb-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'upload-b@example.invalid', '', now(), now(), now());
INSERT INTO public.spaces (id, name, created_by, timezone)
VALUES
  ('11111111-1111-1111-1111-111111111111', 'Espaço 1',
   'aaaaaaaa-0000-0000-0000-000000000001', 'America/Sao_Paulo'),
  ('22222222-2222-2222-2222-222222222222', 'Espaço 2',
   'bbbbbbbb-0000-0000-0000-000000000002', 'America/Sao_Paulo');
INSERT INTO public.space_members (space_id, user_id, role)
VALUES
  ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-0000-0000-0000-000000000001', 'owner'),
  ('11111111-1111-1111-1111-111111111111', 'bbbbbbbb-0000-0000-0000-000000000002', 'member'),
  ('22222222-2222-2222-2222-222222222222', 'bbbbbbbb-0000-0000-0000-000000000002', 'owner');
SQL
podman exec -i "$CID2" psql -U postgres -d validation -v ON_ERROR_STOP=1 -q \
  < "$ROOT/tools/validation/upload-7_9_7/rpc-scenarios.sql" \
  > "$LOGDIR/31_uploader_rpc_scenarios.log" 2>&1
grep -q "S1-state|Cartão 1/aaaaaaaa-0000-0000-0000-000000000001|1|1" "$LOGDIR/31_uploader_rpc_scenarios.log"
grep -q "S2-state|1" "$LOGDIR/31_uploader_rpc_scenarios.log"
grep -q "S7-delete|.*permanent-rejection" "$LOGDIR/31_uploader_rpc_scenarios.log" && {
  echo "ERRO: S7 DELETE deveria ser aceito" >&2; cat "$LOGDIR/31_uploader_rpc_scenarios.log" >&2; exit 1; }
grep -q "S7-state|0|1|0" "$LOGDIR/31_uploader_rpc_scenarios.log"
grep -q "S8-state|0" "$LOGDIR/31_uploader_rpc_scenarios.log"
echo "UPLOADER_RPC_SCENARIOS_OK"
echo "ALL REGRESSIONS DONE"
