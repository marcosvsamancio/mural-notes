#!/usr/bin/env bash
# =============================================================================
# Fatia B (Entrega 1) — testes concorrentes com sessões psql independentes.
# Pressupõe container CID já migrado e seed_concurrent.sql aplicado.
# =============================================================================
set -u

CID="${CID:-mural-fatia-b-validation}"
DIR="$(cd "$(dirname "$0")" && pwd)"
RUNLOG="${LOGDIR:-$DIR/logs}"
mkdir -p "$RUNLOG"

PSQL() {
  podman exec -i "$CID" psql -U postgres -d validation -v ON_ERROR_STOP=1 -q -At
}

q() {
  podman exec "$CID" psql -U postgres -d validation -Atc "$1"
}

seed_log="$RUNLOG/19_seed_concurrent.log"
PSQL < "$DIR/seed_concurrent.sql" > "$seed_log" 2>&1
if [ $? -ne 0 ]; then
  echo "ERRO: seed_concurrent.sql falhou" >&2
  cat "$seed_log" >&2
  exit 1
fi

start_session() {
  local name="$1" sql="$2"
  PSQL >"$RUNLOG/$name.log" 2>&1 <<< "$sql" &
  LAST_PID=$!
}

# Prefixo comum das sessões autenticadas via RPC.
AUTH_PREFIX="SELECT set_config('request.jwt.claims', '{\"sub\":\"d1000000-0000-4000-8000-000000000001\",\"role\":\"authenticated\"}', true); SET LOCAL ROLE authenticated;"

fail_check() {
  echo "FALHOU: $1" >&2
  exit 1
}

echo "=== C1 mesma operação concorrente (idempotência na PK do recibo) ==="
S1="BEGIN; $AUTH_PREFIX SELECT 'C1_s1_result=' || (public.reorder_list_items('d3000000-0000-4000-8000-000000000001', ARRAY['d4000000-0000-4000-8000-000000000003','d4000000-0000-4000-8000-000000000001','d4000000-0000-4000-8000-000000000002']::uuid[], 'e5000000-0000-4000-8000-000000000001') ->> 'alreadyProcessed'); SELECT pg_sleep(2); COMMIT;"
S2="BEGIN; $AUTH_PREFIX SELECT 'C1_s2_result=' || (public.reorder_list_items('d3000000-0000-4000-8000-000000000001', ARRAY['d4000000-0000-4000-8000-000000000003','d4000000-0000-4000-8000-000000000001','d4000000-0000-4000-8000-000000000002']::uuid[], 'e5000000-0000-4000-8000-000000000001') ->> 'alreadyProcessed'); COMMIT;"
start_session C1_s1 "$S1"; P1=$LAST_PID; sleep 0.5
start_session C1_s2 "$S2"; P2=$LAST_PID
wait "$P1"; E1=$?; wait "$P2"; E2=$?
if [ "$E1" -ne 0 ] || [ "$E2" -ne 0 ]; then
  cat "$RUNLOG"/C1_s*.log >&2
  fail_check "C1 sessões deveriam terminar com sucesso (s1=$E1 s2=$E2)"
fi
grep -q "C1_s1_result=false" "$RUNLOG/C1_s1.log" || fail_check "C1 s1 deveria ser a primeira (alreadyProcessed=false)"
grep -q "C1_s2_result=true" "$RUNLOG/C1_s2.log" || fail_check "C1 s2 deveria ser replay (alreadyProcessed=true)"
R1=$(q "SELECT count(*) FROM public.mutation_receipts WHERE actor_id='d1000000-0000-4000-8000-000000000001' AND operation_id='e5000000-0000-4000-8000-000000000001';")
POS_C1=$(q "SELECT string_agg(id::text || ':' || position, ',' ORDER BY position) FROM public.card_list_items WHERE card_id='d3000000-0000-4000-8000-000000000001';")
[ "$R1" = "1" ] || fail_check "C1 deve ter exatamente 1 recibo (obtido: $R1)"
[ "$POS_C1" = "d4000000-0000-4000-8000-000000000003:0,d4000000-0000-4000-8000-000000000001:1,d4000000-0000-4000-8000-000000000002:2" ] \
  || fail_check "C1 ordem final inesperada: $POS_C1"
echo "PASSOU: C1 concorrência da mesma operação serializou no recibo (1 aplicada, 1 alreadyProcessed=true)"

echo "=== C2 reordenações concorrentes distintas (última ordem completa vence) ==="
S1="BEGIN; $AUTH_PREFIX SELECT 's1_begin=' || clock_timestamp(); SELECT 'C2_s1_result=' || (public.reorder_list_items('d3000000-0000-4000-8000-000000000002', ARRAY['d4000000-0000-4000-8000-000000000006','d4000000-0000-4000-8000-000000000005','d4000000-0000-4000-8000-000000000004']::uuid[], 'e5000000-0000-4000-8000-000000000002') ->> 'alreadyProcessed'); SELECT pg_sleep(2); SELECT 's1_commit=' || clock_timestamp(); COMMIT;"
S2="BEGIN; $AUTH_PREFIX SELECT 's2_begin=' || clock_timestamp(); SELECT 'C2_s2_result=' || (public.reorder_list_items('d3000000-0000-4000-8000-000000000002', ARRAY['d4000000-0000-4000-8000-000000000005','d4000000-0000-4000-8000-000000000004','d4000000-0000-4000-8000-000000000006']::uuid[], 'e5000000-0000-4000-8000-000000000003') ->> 'alreadyProcessed'); SELECT 's2_commit=' || clock_timestamp(); COMMIT;"
start_session C2_s1 "$S1"; P1=$LAST_PID; sleep 0.5
start_session C2_s2 "$S2"; P2=$LAST_PID
wait "$P1"; E1=$?; wait "$P2"; E2=$?
if [ "$E1" -ne 0 ] || [ "$E2" -ne 0 ]; then
  cat "$RUNLOG"/C2_s*.log >&2
  fail_check "C2 sessões deveriam terminar com sucesso (s1=$E1 s2=$E2)"
fi
grep -q "C2_s1_result=false" "$RUNLOG/C2_s1.log" || fail_check "C2 s1 deveria aplicar primeiro"
grep -q "C2_s2_result=false" "$RUNLOG/C2_s2.log" || fail_check "C2 s2 deveria aplicar depois (operação distinta)"
R2=$(q "SELECT count(*) FROM public.mutation_receipts WHERE operation_id IN ('e5000000-0000-4000-8000-000000000002','e5000000-0000-4000-8000-000000000003');")
POS_C2=$(q "SELECT string_agg(id::text || ':' || position, ',' ORDER BY position) FROM public.card_list_items WHERE card_id='d3000000-0000-4000-8000-000000000002';")
[ "$R2" = "2" ] || fail_check "C2 deve ter 2 recibos (obtido: $R2)"
[ "$POS_C2" = "d4000000-0000-4000-8000-000000000005:0,d4000000-0000-4000-8000-000000000004:1,d4000000-0000-4000-8000-000000000006:2" ] \
  || fail_check "C2 última ordem completa deveria vencer; obtido: $POS_C2"
echo "PASSOU: C2 reordenações concorrentes serializaram pelo cartão e a última ordem completa prevaleceu"

echo "=== C3 criações concorrentes de item no mesmo cartão (posições distintas) ==="
S1="BEGIN; INSERT INTO public.card_list_items (id, card_id, space_id, text, position) VALUES ('d4000000-0000-4000-8000-000000000101','d3000000-0000-4000-8000-000000000003','d2000000-0000-4000-8000-000000000001','C3-primeiro',99); SELECT pg_sleep(2); COMMIT;"
S2="BEGIN; INSERT INTO public.card_list_items (id, card_id, space_id, text, position) VALUES ('d4000000-0000-4000-8000-000000000102','d3000000-0000-4000-8000-000000000003','d2000000-0000-4000-8000-000000000001','C3-segundo',99); COMMIT;"
start_session C3_s1 "$S1"; P1=$LAST_PID; sleep 0.5
start_session C3_s2 "$S2"; P2=$LAST_PID
wait "$P1"; E1=$?; wait "$P2"; E2=$?
if [ "$E1" -ne 0 ] || [ "$E2" -ne 0 ]; then
  cat "$RUNLOG"/C3_s*.log >&2
  fail_check "C3 sessões deveriam terminar com sucesso (s1=$E1 s2=$E2)"
fi
C3_STAT=$(q "SELECT count(*) || ':' || count(DISTINCT position) || ':' || min(position) || ':' || max(position) FROM public.card_list_items WHERE card_id='d3000000-0000-4000-8000-000000000003';")
C3_POS=$(q "SELECT string_agg(id::text || ':' || position, ',' ORDER BY position) FROM public.card_list_items WHERE card_id='d3000000-0000-4000-8000-000000000003';")
[ "$C3_STAT" = "2:2:0:1" ] || fail_check "C3 posições deveriam ser 0 e 1 distintas; obtido: $C3_STAT"
[ "$C3_POS" = "d4000000-0000-4000-8000-000000000101:0,d4000000-0000-4000-8000-000000000102:1" ] \
  || fail_check "C3 ordem de processamento inesperada: $C3_POS"
echo "PASSOU: C3 duas criações concorrentes receberam posições 0 e 1 sem colisão"

echo "=== C4a inserção de item vence e reordenação com conjunto antigo é rejeitada ==="
S1="BEGIN; INSERT INTO public.card_list_items (id, card_id, space_id, text, position) VALUES ('d4000000-0000-4000-8000-000000000104','d3000000-0000-4000-8000-000000000004','d2000000-0000-4000-8000-000000000001','C4a-novo',99); SELECT pg_sleep(2); COMMIT;"
S2="BEGIN; $AUTH_PREFIX SELECT public.reorder_list_items('d3000000-0000-4000-8000-000000000004', ARRAY['d4000000-0000-4000-8000-000000000009','d4000000-0000-4000-8000-000000000008','d4000000-0000-4000-8000-000000000007']::uuid[], 'e5000000-0000-4000-8000-000000000004'); COMMIT;"
start_session C4a_s1 "$S1"; P1=$LAST_PID; sleep 0.5
start_session C4a_s2 "$S2"; P2=$LAST_PID
wait "$P1"; E1=$?; wait "$P2"; E2=$?
[ "$E1" -eq 0 ] || { cat "$RUNLOG/C4a_s1.log" >&2; fail_check "C4a inserção deveria terminar com sucesso"; }
[ "$E2" -ne 0 ] || fail_check "C4a reordenação com conjunto antigo deveria ser rejeitada"
grep -q "INVALID_REORDER" "$RUNLOG/C4a_s2.log" || fail_check "C4a erro esperado INVALID_REORDER"
C4A_COUNT=$(q "SELECT count(*) FROM public.mutation_receipts WHERE operation_id='e5000000-0000-4000-8000-000000000004';")
[ "$C4A_COUNT" = "0" ] || fail_check "C4a rejeição não pode deixar recibo"
echo "PASSOU: C4a inserção venceu; reordenação acordou com 4 itens e rejeitou conjunto de 3 (INVALID_REORDER) sem recibo"

echo "=== C4b reordenação vence e inserção posterior recebe posição 2 ==="
S1="BEGIN; $AUTH_PREFIX SELECT public.reorder_list_items('d3000000-0000-4000-8000-000000000005', ARRAY['d4000000-0000-4000-8000-000000000011','d4000000-0000-4000-8000-000000000010']::uuid[], 'e5000000-0000-4000-8000-000000000005'); SELECT pg_sleep(2); COMMIT;"
S2="BEGIN; INSERT INTO public.card_list_items (id, card_id, space_id, text, position) VALUES ('d4000000-0000-4000-8000-000000000105','d3000000-0000-4000-8000-000000000005','d2000000-0000-4000-8000-000000000001','C4b-novo',99); COMMIT;"
start_session C4b_s1 "$S1"; P1=$LAST_PID; sleep 0.5
start_session C4b_s2 "$S2"; P2=$LAST_PID
wait "$P1"; E1=$?; wait "$P2"; E2=$?
if [ "$E1" -ne 0 ] || [ "$E2" -ne 0 ]; then
  cat "$RUNLOG"/C4b_s*.log >&2
  fail_check "C4b sessões deveriam terminar com sucesso (s1=$E1 s2=$E2)"
fi
POS_C4B=$(q "SELECT string_agg(id::text || ':' || position, ',' ORDER BY position) FROM public.card_list_items WHERE card_id='d3000000-0000-4000-8000-000000000005';")
[ "$POS_C4B" = "d4000000-0000-4000-8000-000000000011:0,d4000000-0000-4000-8000-000000000010:1,d4000000-0000-4000-8000-000000000105:2" ] \
  || fail_check "C4b ordem final inesperada: $POS_C4B"
echo "PASSOU: C4b reordenação venceu; inserção posterior recebeu posição 2 sem colisão"

echo "=== C5a criação de item vence e exclusão do cartão apaga em cascata ==="
S1="BEGIN; INSERT INTO public.card_list_items (id, card_id, space_id, text, position) VALUES ('d4000000-0000-4000-8000-000000000106','d3000000-0000-4000-8000-000000000007','d2000000-0000-4000-8000-000000000001','C5a-novo',99); SELECT pg_sleep(2); COMMIT;"
S2="BEGIN; DELETE FROM public.cards WHERE id='d3000000-0000-4000-8000-000000000007'; INSERT INTO public.sync_tombstones (entity_type, entity_id, space_id, operation_id) VALUES ('cards','d3000000-0000-4000-8000-000000000007','d2000000-0000-4000-8000-000000000001','e5000000-0000-4000-8000-000000000006'); COMMIT;"
start_session C5a_s1 "$S1"; P1=$LAST_PID; sleep 0.5
start_session C5a_s2 "$S2"; P2=$LAST_PID
wait "$P1"; E1=$?; wait "$P2"; E2=$?
if [ "$E1" -ne 0 ] || [ "$E2" -ne 0 ]; then
  cat "$RUNLOG"/C5a_s*.log >&2
  fail_check "C5a sessões deveriam terminar com sucesso (s1=$E1 s2=$E2)"
fi
C5A_LEFT=$(q "SELECT (SELECT count(*) FROM public.cards WHERE id='d3000000-0000-4000-8000-000000000007') || ':' || (SELECT count(*) FROM public.card_list_items WHERE card_id='d3000000-0000-4000-8000-000000000007') || ':' || (SELECT count(*) FROM public.sync_tombstones WHERE entity_type='cards' AND entity_id='d3000000-0000-4000-8000-000000000007');")
[ "$C5A_LEFT" = "0:0:1" ] || fail_check "C5a estado final esperado 0:0:1; obtido: $C5A_LEFT"
echo "PASSOU: C5a exclusão do cartão esperou a criação de item e apagou cartão+itens com tombstone"

echo "=== C5b exclusão do cartão vence e criação de item acorda com ENTITY_DELETED ==="
S1="BEGIN; DELETE FROM public.cards WHERE id='d3000000-0000-4000-8000-000000000006'; INSERT INTO public.sync_tombstones (entity_type, entity_id, space_id, operation_id) VALUES ('cards','d3000000-0000-4000-8000-000000000006','d2000000-0000-4000-8000-000000000001','e5000000-0000-4000-8000-000000000007'); SELECT pg_sleep(2); COMMIT;"
S2="BEGIN; INSERT INTO public.card_list_items (id, card_id, space_id, text, position) VALUES ('d4000000-0000-4000-8000-000000000107','d3000000-0000-4000-8000-000000000006','d2000000-0000-4000-8000-000000000001','C5b-tardio',99); COMMIT;"
start_session C5b_s1 "$S1"; P1=$LAST_PID; sleep 0.5
start_session C5b_s2 "$S2"; P2=$LAST_PID
wait "$P1"; E1=$?; wait "$P2"; E2=$?
[ "$E1" -eq 0 ] || { cat "$RUNLOG/C5b_s1.log" >&2; fail_check "C5b exclusão deveria terminar com sucesso"; }
[ "$E2" -ne 0 ] || fail_check "C5b criação tardia deveria ser rejeitada"
grep -q "ENTITY_DELETED" "$RUNLOG/C5b_s2.log" || fail_check "C5b erro esperado ENTITY_DELETED"
C5B_LEFT=$(q "SELECT (SELECT count(*) FROM public.cards WHERE id='d3000000-0000-4000-8000-000000000006') || ':' || (SELECT count(*) FROM public.card_list_items WHERE card_id='d3000000-0000-4000-8000-000000000006');")
[ "$C5B_LEFT" = "0:0" ] || fail_check "C5b não deveria deixar cartão/itens; obtido: $C5B_LEFT"
echo "PASSOU: C5b exclusão venceu; criação tardia acordou com ENTITY_DELETED e não deixou item"

echo "=== C6 stress concorrente em cartões distintos do mesmo espaço (ordem global) ==="
S1="BEGIN; $AUTH_PREFIX SELECT public.reorder_list_items('d3000000-0000-4000-8000-000000000008', ARRAY['d4000000-0000-4000-8000-000000000013','d4000000-0000-4000-8000-000000000014','d4000000-0000-4000-8000-000000000015']::uuid[], 'e5000000-0000-4000-8000-000000000008'); SELECT pg_sleep(1); COMMIT;"
S2="BEGIN; $AUTH_PREFIX SELECT public.reorder_list_items('d3000000-0000-4000-8000-000000000009', ARRAY['d4000000-0000-4000-8000-000000000016','d4000000-0000-4000-8000-000000000017','d4000000-0000-4000-8000-000000000018']::uuid[], 'e5000000-0000-4000-8000-000000000009'); SELECT pg_sleep(1); COMMIT;"
S3="BEGIN; INSERT INTO public.card_list_items (id, card_id, space_id, text, position) VALUES ('d4000000-0000-4000-8000-000000000108','d3000000-0000-4000-8000-00000000000a','d2000000-0000-4000-8000-000000000001','C6-3',99); SELECT pg_sleep(1); COMMIT;"
S4="BEGIN; INSERT INTO public.card_list_items (id, card_id, space_id, text, position) VALUES ('d4000000-0000-4000-8000-000000000109','d3000000-0000-4000-8000-00000000000b','d2000000-0000-4000-8000-000000000001','C6-4',99); SELECT pg_sleep(1); COMMIT;"
start_session C6_s1 "$S1"; P1=$LAST_PID
start_session C6_s2 "$S2"; P2=$LAST_PID
start_session C6_s3 "$S3"; P3=$LAST_PID
start_session C6_s4 "$S4"; P4=$LAST_PID
wait "$P1"; E1=$?; wait "$P2"; E2=$?; wait "$P3"; E3=$?; wait "$P4"; E4=$?
if [ "$E1" -ne 0 ] || [ "$E2" -ne 0 ] || [ "$E3" -ne 0 ] || [ "$E4" -ne 0 ]; then
  cat "$RUNLOG"/C6_s*.log >&2
  fail_check "C6 sessões deveriam terminar com sucesso (s1=$E1 s2=$E2 s3=$E3 s4=$E4)"
fi
C6_COUNT=$(q "SELECT (SELECT count(*) FROM public.card_list_items WHERE card_id='d3000000-0000-4000-8000-00000000000a') || ':' || (SELECT count(*) FROM public.card_list_items WHERE card_id='d3000000-0000-4000-8000-00000000000b');")
[ "$C6_COUNT" = "1:1" ] || fail_check "C6 itens esperados 1:1; obtido: $C6_COUNT"
echo "PASSOU: C6 operações concorrentes em cartões distintos do mesmo espaço concluíram sem deadlock"

echo "=== deadlock scan (logs das sessões) ==="
if grep -l -E "40P01|deadlock detected" "$RUNLOG"/C*.log 2>/dev/null; then
  fail_check "deadlock detectado"
fi
echo "DEADLOCK_SCAN_CONCURRENT: none found"
echo "=== CONCURRENT DONE ==="
