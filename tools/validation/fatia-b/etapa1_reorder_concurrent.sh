#!/usr/bin/env bash
# =============================================================================
# Fatia B — Etapa 1: Testes concorrentes de `private.apply_list_reorder`
# (duas reordenações concorrentes, retry concorrente com recibo externo,
# reordenação x inserção, reordenação x exclusão de item, reordenação x
# exclusão do cartão e stress em cartões distintos).
# =============================================================================
set -u

CID="${CID:-mural-fatia-b-etapa1}"
DIR="$(cd "$(dirname "$0")" && pwd)"
RUNLOG="${LOGDIR:-$DIR/logs}"
mkdir -p "$RUNLOG"

PSQL() {
  podman exec -i "$CID" psql -U postgres -d validation -v ON_ERROR_STOP=1 -q -At
}

q() {
  podman exec "$CID" psql -U postgres -d validation -Atc "$1"
}

fail_check() {
  echo "FALHOU: $1" >&2
  exit 1
}

start_session() {
  local name="$1" sql="$2"
  PSQL >"$RUNLOG/$name.log" 2>&1 <<< "$sql" &
  LAST_PID=$!
}

seed_log="$RUNLOG/etapa1_19_seed_concurrent.log"
PSQL >"$seed_log" 2>&1 <<'SQL'
INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password,
                        email_confirmed_at, created_at, updated_at)
VALUES
  ('e1000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'e1-conc@example.invalid', '', now(), now(), now())
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.spaces (id, name, created_by, timezone)
VALUES
  ('e2000000-0000-4000-8000-000000000001', 'Espaço E1 Conc',
   'e1000000-0000-4000-8000-000000000001', 'America/Sao_Paulo')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.space_members (space_id, user_id, role, joined_at)
VALUES
  ('e2000000-0000-4000-8000-000000000001',
   'e1000000-0000-4000-8000-000000000001', 'owner', now() - interval '1 day')
ON CONFLICT (space_id, user_id) DO NOTHING;

INSERT INTO public.cards (id, space_id, type, title, body, created_by)
VALUES
  ('e3000000-0000-4000-8000-000000000001', 'e2000000-0000-4000-8000-000000000001',
   'list', 'E1 C1 Duas Reordenações', null, 'e1000000-0000-4000-8000-000000000001'),
  ('e3000000-0000-4000-8000-000000000002', 'e2000000-0000-4000-8000-000000000001',
   'list', 'E1 C2 Retry Mesma Op', null, 'e1000000-0000-4000-8000-000000000001'),
  ('e3000000-0000-4000-8000-000000000003', 'e2000000-0000-4000-8000-000000000001',
   'list', 'E1 C3a Inserção x Reorder', null, 'e1000000-0000-4000-8000-000000000001'),
  ('e3000000-0000-4000-8000-000000000004', 'e2000000-0000-4000-8000-000000000001',
   'list', 'E1 C3b Reorder x Inserção', null, 'e1000000-0000-4000-8000-000000000001'),
  ('e3000000-0000-4000-8000-000000000005', 'e2000000-0000-4000-8000-000000000001',
   'list', 'E1 C4a Delete Item x Reorder', null, 'e1000000-0000-4000-8000-000000000001'),
  ('e3000000-0000-4000-8000-000000000006', 'e2000000-0000-4000-8000-000000000001',
   'list', 'E1 C4b Reorder x Delete Item', null, 'e1000000-0000-4000-8000-000000000001'),
  ('e3000000-0000-4000-8000-000000000007', 'e2000000-0000-4000-8000-000000000001',
   'list', 'E1 C5a Delete Card x Reorder', null, 'e1000000-0000-4000-8000-000000000001'),
  ('e3000000-0000-4000-8000-000000000008', 'e2000000-0000-4000-8000-000000000001',
   'list', 'E1 C5b Reorder x Delete Card', null, 'e1000000-0000-4000-8000-000000000001')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.card_list_items (id, card_id, space_id, text, position)
VALUES
  ('e4000000-0000-4000-8000-000000000001', 'e3000000-0000-4000-8000-000000000001', 'e2000000-0000-4000-8000-000000000001', 'C1-1', 0),
  ('e4000000-0000-4000-8000-000000000002', 'e3000000-0000-4000-8000-000000000001', 'e2000000-0000-4000-8000-000000000001', 'C1-2', 1),
  ('e4000000-0000-4000-8000-000000000003', 'e3000000-0000-4000-8000-000000000001', 'e2000000-0000-4000-8000-000000000001', 'C1-3', 2),

  ('e4000000-0000-4000-8000-000000000004', 'e3000000-0000-4000-8000-000000000002', 'e2000000-0000-4000-8000-000000000001', 'C2-1', 0),
  ('e4000000-0000-4000-8000-000000000005', 'e3000000-0000-4000-8000-000000000002', 'e2000000-0000-4000-8000-000000000001', 'C2-2', 1),

  ('e4000000-0000-4000-8000-000000000006', 'e3000000-0000-4000-8000-000000000003', 'e2000000-0000-4000-8000-000000000001', 'C3a-1', 0),
  ('e4000000-0000-4000-8000-000000000007', 'e3000000-0000-4000-8000-000000000003', 'e2000000-0000-4000-8000-000000000001', 'C3a-2', 1),

  ('e4000000-0000-4000-8000-000000000008', 'e3000000-0000-4000-8000-000000000004', 'e2000000-0000-4000-8000-000000000001', 'C3b-1', 0),
  ('e4000000-0000-4000-8000-000000000009', 'e3000000-0000-4000-8000-000000000004', 'e2000000-0000-4000-8000-000000000001', 'C3b-2', 1),

  ('e4000000-0000-4000-8000-000000000010', 'e3000000-0000-4000-8000-000000000005', 'e2000000-0000-4000-8000-000000000001', 'C4a-1', 0),
  ('e4000000-0000-4000-8000-000000000011', 'e3000000-0000-4000-8000-000000000005', 'e2000000-0000-4000-8000-000000000001', 'C4a-2', 1),

  ('e4000000-0000-4000-8000-000000000012', 'e3000000-0000-4000-8000-000000000006', 'e2000000-0000-4000-8000-000000000001', 'C4b-1', 0),
  ('e4000000-0000-4000-8000-000000000013', 'e3000000-0000-4000-8000-000000000006', 'e2000000-0000-4000-8000-000000000001', 'C4b-2', 1),

  ('e4000000-0000-4000-8000-000000000014', 'e3000000-0000-4000-8000-000000000007', 'e2000000-0000-4000-8000-000000000001', 'C5a-1', 0),
  ('e4000000-0000-4000-8000-000000000015', 'e3000000-0000-4000-8000-000000000008', 'e2000000-0000-4000-8000-000000000001', 'C5b-1', 0)
ON CONFLICT (id) DO NOTHING;
SQL
if [ $? -ne 0 ]; then
  cat "$seed_log" >&2
  fail_check "seed concorrente Etapa 1 falhou"
fi

ACTOR="e1000000-0000-4000-8000-000000000001"
SPACE="e2000000-0000-4000-8000-000000000001"

echo "=== E1-C1 duas reordenações concorrentes distintas (última ordem vence) ==="
S1="BEGIN; INSERT INTO public.mutation_receipts (actor_id, operation_id, result) VALUES ('$ACTOR','e5000000-0000-4000-8000-000000000001','applied'); SELECT 'E1_C1_s1=' || private.apply_list_reorder('$ACTOR','e3000000-0000-4000-8000-000000000001', ARRAY['e4000000-0000-4000-8000-000000000003','e4000000-0000-4000-8000-000000000002','e4000000-0000-4000-8000-000000000001']::uuid[], '$SPACE'); SELECT pg_sleep(2); COMMIT;"
S2="BEGIN; INSERT INTO public.mutation_receipts (actor_id, operation_id, result) VALUES ('$ACTOR','e5000000-0000-4000-8000-000000000002','applied'); SELECT 'E1_C1_s2=' || private.apply_list_reorder('$ACTOR','e3000000-0000-4000-8000-000000000001', ARRAY['e4000000-0000-4000-8000-000000000002','e4000000-0000-4000-8000-000000000001','e4000000-0000-4000-8000-000000000003']::uuid[], '$SPACE'); COMMIT;"
start_session etapa1_C1_s1 "$S1"; P1=$LAST_PID; sleep 0.5
start_session etapa1_C1_s2 "$S2"; P2=$LAST_PID
wait "$P1"; E1=$?; wait "$P2"; E2=$?
[ "$E1" -eq 0 ] && [ "$E2" -eq 0 ] || { cat "$RUNLOG"/etapa1_C1_s*.log >&2; fail_check "E1-C1 falhou"; }
POS_C1=$(q "SELECT string_agg(id::text || ':' || position, ',' ORDER BY position) FROM public.card_list_items WHERE card_id='e3000000-0000-4000-8000-000000000001';")
R_C1=$(q "SELECT count(*) FROM public.mutation_receipts WHERE operation_id IN ('e5000000-0000-4000-8000-000000000001','e5000000-0000-4000-8000-000000000002');")
[ "$R_C1" = "2" ] || fail_check "E1-C1 esperava 2 recibos, obteve $R_C1"
[ "$POS_C1" = "e4000000-0000-4000-8000-000000000002:0,e4000000-0000-4000-8000-000000000001:1,e4000000-0000-4000-8000-000000000003:2" ] \
  || fail_check "E1-C1 última ordem deveria vencer; obtido: $POS_C1"
echo "PASSOU: E1-C1 duas reordenações concorrentes serializaram e a última venceu"

echo "=== E1-C2 concorrência da mesma operação externa (1 aplica, 1 replay, 1 recibo) ==="
OUTER_BLOCK="DO \$\$ DECLARE v_ins int; BEGIN INSERT INTO public.mutation_receipts (actor_id, operation_id, result) VALUES ('$ACTOR','e5000000-0000-4000-8000-000000000003','applied') ON CONFLICT DO NOTHING; GET DIAGNOSTICS v_ins = ROW_COUNT; IF v_ins = 1 THEN PERFORM private.apply_list_reorder('$ACTOR','e3000000-0000-4000-8000-000000000002', ARRAY['e4000000-0000-4000-8000-000000000005','e4000000-0000-4000-8000-000000000004']::uuid[], '$SPACE'); RAISE NOTICE 'APPLIED'; ELSE RAISE NOTICE 'REPLAY'; END IF; END \$\$;"
S1="BEGIN; $OUTER_BLOCK SELECT pg_sleep(2); COMMIT;"
S2="BEGIN; $OUTER_BLOCK COMMIT;"
start_session etapa1_C2_s1 "$S1"; P1=$LAST_PID; sleep 0.5
start_session etapa1_C2_s2 "$S2"; P2=$LAST_PID
wait "$P1"; E1=$?; wait "$P2"; E2=$?
[ "$E1" -eq 0 ] && [ "$E2" -eq 0 ] || { cat "$RUNLOG"/etapa1_C2_s*.log >&2; fail_check "E1-C2 falhou"; }
grep -q "APPLIED" "$RUNLOG/etapa1_C2_s1.log" || fail_check "E1-C2 s1 deveria aplicar"
grep -q "REPLAY" "$RUNLOG/etapa1_C2_s2.log" || fail_check "E1-C2 s2 deveria reconhecer replay"
R_C2=$(q "SELECT count(*) FROM public.mutation_receipts WHERE operation_id='e5000000-0000-4000-8000-000000000003';")
[ "$R_C2" = "1" ] || fail_check "E1-C2 esperava 1 recibo, obteve $R_C2"
echo "PASSOU: E1-C2 retry concorrente manteve recibo único e aplicou uma vez"

echo "=== E1-C3a inserção vence x reordenação (reordenação rejeita INVALID_REORDER) ==="
S1="BEGIN; INSERT INTO public.card_list_items (id, card_id, space_id, text, position) VALUES ('e4000000-0000-4000-8000-000000000101','e3000000-0000-4000-8000-000000000003','$SPACE','C3a-novo',99); SELECT pg_sleep(2); COMMIT;"
S2="BEGIN; SELECT private.apply_list_reorder('$ACTOR','e3000000-0000-4000-8000-000000000003', ARRAY['e4000000-0000-4000-8000-000000000007','e4000000-0000-4000-8000-000000000006']::uuid[], '$SPACE'); COMMIT;"
start_session etapa1_C3a_s1 "$S1"; P1=$LAST_PID; sleep 0.5
start_session etapa1_C3a_s2 "$S2"; P2=$LAST_PID
wait "$P1"; E1=$?; wait "$P2"; E2=$?
[ "$E1" -eq 0 ] || { cat "$RUNLOG/etapa1_C3a_s1.log" >&2; fail_check "E1-C3a inserção deveria passar"; }
[ "$E2" -ne 0 ] || fail_check "E1-C3a reordenação com conjunto antigo deveria falhar"
grep -q "INVALID_REORDER" "$RUNLOG/etapa1_C3a_s2.log" || fail_check "E1-C3a esperava INVALID_REORDER"
echo "PASSOU: E1-C3a inserção venceu e reordenação com conjunto antigo rejeitou INVALID_REORDER"

echo "=== E1-C3b reordenação vence x inserção (inserção recebe posição 2) ==="
S1="BEGIN; SELECT private.apply_list_reorder('$ACTOR','e3000000-0000-4000-8000-000000000004', ARRAY['e4000000-0000-4000-8000-000000000009','e4000000-0000-4000-8000-000000000008']::uuid[], '$SPACE'); SELECT pg_sleep(2); COMMIT;"
S2="BEGIN; INSERT INTO public.card_list_items (id, card_id, space_id, text, position) VALUES ('e4000000-0000-4000-8000-000000000102','e3000000-0000-4000-8000-000000000004','$SPACE','C3b-novo',99); COMMIT;"
start_session etapa1_C3b_s1 "$S1"; P1=$LAST_PID; sleep 0.5
start_session etapa1_C3b_s2 "$S2"; P2=$LAST_PID
wait "$P1"; E1=$?; wait "$P2"; E2=$?
[ "$E1" -eq 0 ] && [ "$E2" -eq 0 ] || { cat "$RUNLOG"/etapa1_C3b_s*.log >&2; fail_check "E1-C3b falhou"; }
POS_C3B=$(q "SELECT string_agg(id::text || ':' || position, ',' ORDER BY position) FROM public.card_list_items WHERE card_id='e3000000-0000-4000-8000-000000000004';")
[ "$POS_C3B" = "e4000000-0000-4000-8000-000000000009:0,e4000000-0000-4000-8000-000000000008:1,e4000000-0000-4000-8000-000000000102:2" ] \
  || fail_check "E1-C3b ordem inesperada: $POS_C3B"
echo "PASSOU: E1-C3b reordenação venceu e inserção seguinte recebeu posição 2"

echo "=== E1-C4a exclusão de item vence x reordenação (reordenação rejeita INVALID_REORDER) ==="
S1="BEGIN; SELECT 1 FROM public.spaces WHERE id='$SPACE' FOR KEY SHARE; SELECT 1 FROM public.cards WHERE id='e3000000-0000-4000-8000-000000000005' FOR UPDATE; SELECT private.acquire_entity_lock('card_list_items','e4000000-0000-4000-8000-000000000011'); DELETE FROM public.card_list_items WHERE id='e4000000-0000-4000-8000-000000000011'; INSERT INTO public.sync_tombstones (entity_type, entity_id, space_id) VALUES ('card_list_items','e4000000-0000-4000-8000-000000000011','$SPACE'); SELECT pg_sleep(2); COMMIT;"
S2="BEGIN; SELECT private.apply_list_reorder('$ACTOR','e3000000-0000-4000-8000-000000000005', ARRAY['e4000000-0000-4000-8000-000000000011','e4000000-0000-4000-8000-000000000010']::uuid[], '$SPACE'); COMMIT;"
start_session etapa1_C4a_s1 "$S1"; P1=$LAST_PID; sleep 0.5
start_session etapa1_C4a_s2 "$S2"; P2=$LAST_PID
wait "$P1"; E1=$?; wait "$P2"; E2=$?
[ "$E1" -eq 0 ] || { cat "$RUNLOG/etapa1_C4a_s1.log" >&2; fail_check "E1-C4a delete deveria passar"; }
[ "$E2" -ne 0 ] || fail_check "E1-C4a reorder com item excluído deveria falhar"
grep -q "INVALID_REORDER" "$RUNLOG/etapa1_C4a_s2.log" || fail_check "E1-C4a esperava INVALID_REORDER"
echo "PASSOU: E1-C4a exclusão de item venceu e reordenação com item excluído rejeitou INVALID_REORDER"

echo "=== E1-C4b reordenação vence x exclusão de item ==="
S1="BEGIN; SELECT private.apply_list_reorder('$ACTOR','e3000000-0000-4000-8000-000000000006', ARRAY['e4000000-0000-4000-8000-000000000013','e4000000-0000-4000-8000-000000000012']::uuid[], '$SPACE'); SELECT pg_sleep(2); COMMIT;"
S2="BEGIN; SELECT 1 FROM public.spaces WHERE id='$SPACE' FOR KEY SHARE; SELECT 1 FROM public.cards WHERE id='e3000000-0000-4000-8000-000000000006' FOR UPDATE; SELECT private.acquire_entity_lock('card_list_items','e4000000-0000-4000-8000-000000000012'); DELETE FROM public.card_list_items WHERE id='e4000000-0000-4000-8000-000000000012'; INSERT INTO public.sync_tombstones (entity_type, entity_id, space_id) VALUES ('card_list_items','e4000000-0000-4000-8000-000000000012','$SPACE'); COMMIT;"
start_session etapa1_C4b_s1 "$S1"; P1=$LAST_PID; sleep 0.5
start_session etapa1_C4b_s2 "$S2"; P2=$LAST_PID
wait "$P1"; E1=$?; wait "$P2"; E2=$?
[ "$E1" -eq 0 ] && [ "$E2" -eq 0 ] || { cat "$RUNLOG"/etapa1_C4b_s*.log >&2; fail_check "E1-C4b falhou"; }
POS_C4B=$(q "SELECT string_agg(id::text || ':' || position, ',' ORDER BY position) FROM public.card_list_items WHERE card_id='e3000000-0000-4000-8000-000000000006';")
[ "$POS_C4B" = "e4000000-0000-4000-8000-000000000013:0" ] || fail_check "E1-C4b esperava apenas item 13 na posição 0; obtido: $POS_C4B"
echo "PASSOU: E1-C4b reordenação venceu e exclusão de item seguinte concluiu sem deadlock"

echo "=== E1-C5a exclusão de cartão vence x reordenação (ENTITY_DELETED) ==="
S1="BEGIN; SELECT 1 FROM public.spaces WHERE id='$SPACE' FOR KEY SHARE; SELECT 1 FROM public.cards WHERE id='e3000000-0000-4000-8000-000000000007' FOR UPDATE; SELECT private.acquire_entity_lock('cards','e3000000-0000-4000-8000-000000000007'); DELETE FROM public.cards WHERE id='e3000000-0000-4000-8000-000000000007'; INSERT INTO public.sync_tombstones (entity_type, entity_id, space_id) VALUES ('cards','e3000000-0000-4000-8000-000000000007','$SPACE'); SELECT pg_sleep(2); COMMIT;"
S2="BEGIN; SELECT private.apply_list_reorder('$ACTOR','e3000000-0000-4000-8000-000000000007', ARRAY['e4000000-0000-4000-8000-000000000014']::uuid[], '$SPACE'); COMMIT;"
start_session etapa1_C5a_s1 "$S1"; P1=$LAST_PID; sleep 0.5
start_session etapa1_C5a_s2 "$S2"; P2=$LAST_PID
wait "$P1"; E1=$?; wait "$P2"; E2=$?
[ "$E1" -eq 0 ] || { cat "$RUNLOG/etapa1_C5a_s1.log" >&2; fail_check "E1-C5a exclusão do cartão deveria passar"; }
[ "$E2" -ne 0 ] || fail_check "E1-C5a reorder sobre cartão excluído deveria falhar"
grep -q "ENTITY_DELETED" "$RUNLOG/etapa1_C5a_s2.log" || fail_check "E1-C5a esperava ENTITY_DELETED"
echo "PASSOU: E1-C5a exclusão de cartão venceu e reordenação tardia recebeu ENTITY_DELETED"

echo "=== E1-C5b reordenação vence x exclusão de cartão ==="
S1="BEGIN; SELECT private.apply_list_reorder('$ACTOR','e3000000-0000-4000-8000-000000000008', ARRAY['e4000000-0000-4000-8000-000000000015']::uuid[], '$SPACE'); SELECT pg_sleep(2); COMMIT;"
S2="BEGIN; SELECT 1 FROM public.spaces WHERE id='$SPACE' FOR KEY SHARE; SELECT 1 FROM public.cards WHERE id='e3000000-0000-4000-8000-000000000008' FOR UPDATE; SELECT private.acquire_entity_lock('cards','e3000000-0000-4000-8000-000000000008'); DELETE FROM public.cards WHERE id='e3000000-0000-4000-8000-000000000008'; INSERT INTO public.sync_tombstones (entity_type, entity_id, space_id) VALUES ('cards','e3000000-0000-4000-8000-000000000008','$SPACE'); COMMIT;"
start_session etapa1_C5b_s1 "$S1"; P1=$LAST_PID; sleep 0.5
start_session etapa1_C5b_s2 "$S2"; P2=$LAST_PID
wait "$P1"; E1=$?; wait "$P2"; E2=$?
[ "$E1" -eq 0 ] && [ "$E2" -eq 0 ] || { cat "$RUNLOG"/etapa1_C5b_s*.log >&2; fail_check "E1-C5b falhou"; }
C5B_LEFT=$(q "SELECT (SELECT count(*) FROM public.cards WHERE id='e3000000-0000-4000-8000-000000000008') || ':' || (SELECT count(*) FROM public.card_list_items WHERE card_id='e3000000-0000-4000-8000-000000000008') || ':' || (SELECT count(*) FROM public.sync_tombstones WHERE entity_type='cards' AND entity_id='e3000000-0000-4000-8000-000000000008');")
[ "$C5B_LEFT" = "0:0:1" ] || fail_check "E1-C5b esperava 0:0:1, obteve $C5B_LEFT"
echo "PASSOU: E1-C5b reordenação venceu e exclusão do cartão apagou em cascata com tombstone"

echo "=== deadlock scan Etapa 1 ==="
if grep -l -E "40P01|deadlock detected" "$RUNLOG"/etapa1_*.log 2>/dev/null; then
  fail_check "deadlock detectado"
fi
echo "DEADLOCK_SCAN_ETAPA1: none found"
echo "=== ETAPA 1 CONCURRENT DONE ==="
