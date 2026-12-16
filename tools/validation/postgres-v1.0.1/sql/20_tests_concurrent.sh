#!/usr/bin/env bash
# Concurrent-session tests (A4, A5, E1-E4, F5, O1) against the disposable DB.
# Each session is an independent psql process inside the container.
set -u
CID="${CID:-mural-pg-validation}"
DIR="$(cd "$(dirname "$0")" && pwd)"
LOGDIR="$DIR/../logs"; mkdir -p "$LOGDIR"
psqlc() { podman exec -e PGOPTIONS="-c search_path=validation,public" -i "$CID" psql -U postgres -d validation -v ON_ERROR_STOP=1 -q -At; }
q() { podman exec -e PGOPTIONS="-c search_path=validation,public" -i "$CID" psql -U postgres -d validation -Atc "$1"; }
start_session() { printf '%s' "$2" | psqlc >"$LOGDIR/$1.log" 2>&1 & LAST_PID=$!; }

echo "=== A4 transfer x space-delete (delete starts first, holds lock) ==="
S_DELETE="BEGIN; SELECT id FROM spaces WHERE id='a0000000-0000-4000-8000-000000000010' FOR UPDATE; SELECT pg_sleep(3); SELECT delete_space_exp('a0000000-0000-4000-8000-000000000010','10000000-0000-4000-8000-000000000001'); COMMIT;"
S_TRANSFER="BEGIN; SELECT transfer_ownership_exp('a0000000-0000-4000-8000-000000000010','10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002'); COMMIT;"
start_session A4_delete "$S_DELETE"; P1=$LAST_PID; sleep 1
start_session A4_transfer "$S_TRANSFER"; P2=$LAST_PID
wait "$P1"; echo "A4 delete exit=$?"; wait "$P2"; echo "A4 transfer exit=$? (nonzero expected: space gone)"
cat "$LOGDIR"/A4_*.log
q "SELECT 'A4 spaces_left='||(SELECT count(*) FROM spaces WHERE id='a0000000-0000-4000-8000-000000000010')||' members_left='||(SELECT count(*) FROM space_members WHERE space_id='a0000000-0000-4000-8000-000000000010');"

echo "=== A5 leave x space-delete (leave starts first) ==="
S_LEAVE="BEGIN; SELECT id FROM spaces WHERE id='a0000000-0000-4000-8000-000000000011' FOR UPDATE; SELECT pg_sleep(3); SELECT leave_space_exp('a0000000-0000-4000-8000-000000000011','10000000-0000-4000-8000-000000000002'); COMMIT;"
S_DEL2="BEGIN; SELECT delete_space_exp('a0000000-0000-4000-8000-000000000011','10000000-0000-4000-8000-000000000001'); COMMIT;"
start_session A5_leave "$S_LEAVE"; P1=$LAST_PID; sleep 1
start_session A5_delete "$S_DEL2"; P2=$LAST_PID
wait "$P1"; echo "A5 leave exit=$?"; wait "$P2"; echo "A5 delete exit=$?"
cat "$LOGDIR"/A5_*.log
q "SELECT 'A5 spaces_left='||(SELECT count(*) FROM spaces WHERE id='a0000000-0000-4000-8000-000000000011')||' members_left='||(SELECT count(*) FROM space_members WHERE space_id='a0000000-0000-4000-8000-000000000011');"

echo "=== E1 two inserts same card (card lock serializes) ==="
mk_insert() { echo "BEGIN; SELECT id FROM cards WHERE id='$1' FOR UPDATE; SELECT pg_sleep(2); INSERT INTO card_list_items(id,card_id,space_id,text,position) VALUES ('$2','$1','a0000000-0000-4000-8000-000000000001','$3',(SELECT COALESCE(MAX(position),-1)+1 FROM card_list_items WHERE card_id='$1')); COMMIT;"; }
start_session E1_s1 "$(mk_insert b0000000-0000-4000-8000-000000000010 e1000000-0000-4000-8000-000000000101 new1)"; P1=$LAST_PID; sleep 1
start_session E1_s2 "$(mk_insert b0000000-0000-4000-8000-000000000010 e1000000-0000-4000-8000-000000000102 new2)"; P2=$LAST_PID
wait "$P1"; echo "E1 s1 exit=$?"; wait "$P2"; echo "E1 s2 exit=$?"
q "SELECT 'E1 order='||string_agg(text||'@'||position,',' ORDER BY position) FROM card_list_items WHERE card_id='b0000000-0000-4000-8000-000000000010';"

echo "=== E2 inserts in different cards (no cross-card blocking expected) ==="
start_session E2_s1 "$(mk_insert b0000000-0000-4000-8000-000000000010 e1000000-0000-4000-8000-000000000103 other1)"; P1=$LAST_PID
start_session E2_s2 "$(mk_insert b0000000-0000-4000-8000-000000000011 e1000000-0000-4000-8000-000000000111 other2)"; P2=$LAST_PID
wait "$P1"; echo "E2 s1 exit=$?"; wait "$P2"; echo "E2 s2 exit=$?"
cat "$LOGDIR"/E2_*.log

echo "=== E3 insert x reorder (insert first incl predetermined id; reorder waits, sees new item) ==="
S_INS="BEGIN; SELECT id FROM cards WHERE id='b0000000-0000-4000-8000-000000000010' FOR UPDATE; SELECT pg_sleep(2); INSERT INTO card_list_items(id,card_id,space_id,text,position) VALUES ('e1000000-0000-4000-8000-000000000104','b0000000-0000-4000-8000-000000000010','a0000000-0000-4000-8000-000000000001','new3',(SELECT COALESCE(MAX(position),-1)+1 FROM card_list_items WHERE card_id='b0000000-0000-4000-8000-000000000010')); COMMIT;"
S_REO="BEGIN; SELECT reorder_items_exp('b0000000-0000-4000-8000-000000000010', ARRAY['e1000000-0000-4000-8000-000000000104','e1000000-0000-4000-8000-000000000001','e1000000-0000-4000-8000-000000000002','e1000000-0000-4000-8000-000000000003','e1000000-0000-4000-8000-000000000101','e1000000-0000-4000-8000-000000000102','e1000000-0000-4000-8000-000000000103']::uuid[]); COMMIT;"
start_session E3_insert "$S_INS"; P1=$LAST_PID; sleep 1
start_session E3_reorder "$S_REO"; P2=$LAST_PID
wait "$P1"; echo "E3 insert exit=$?"; wait "$P2"; echo "E3 reorder exit=$?"
cat "$LOGDIR"/E3_*.log
q "SELECT 'E3 order='||string_agg(text||'@'||position,',' ORDER BY position) FROM card_list_items WHERE card_id='b0000000-0000-4000-8000-000000000010';"

echo "=== E4 two reorders same card (second wins, no deadlock expected) ==="
S_R1="BEGIN; SELECT id FROM cards WHERE id='b0000000-0000-4000-8000-000000000011' FOR UPDATE; SELECT pg_sleep(2); INSERT INTO card_list_items(id,card_id,space_id,text,position) VALUES ('e1000000-0000-4000-8000-000000000112','b0000000-0000-4000-8000-000000000011','a0000000-0000-4000-8000-000000000001','j2',(SELECT COALESCE(MAX(position),-1)+1 FROM card_list_items WHERE card_id='b0000000-0000-4000-8000-000000000011')); COMMIT;"
# simpler: R1 reorders [j1] plus inserted j2 after; R2 reverses. Use new card L3 for clarity.
q "INSERT INTO cards(id,space_id,type,title,created_by) VALUES ('b0000000-0000-4000-8000-000000000012','a0000000-0000-4000-8000-000000000001','list','E-L3','10000000-0000-4000-8000-000000000001') ON CONFLICT (id) DO NOTHING; INSERT INTO card_list_items(id,card_id,space_id,text,position) VALUES ('e1000000-0000-4000-8000-000000000121','b0000000-0000-4000-8000-000000000012','a0000000-0000-4000-8000-000000000001','k1',0),('e1000000-0000-4000-8000-000000000122','b0000000-0000-4000-8000-000000000012','a0000000-0000-4000-8000-000000000001','k2',1) ON CONFLICT (id) DO NOTHING;"
ORD12="['e1000000-0000-4000-8000-000000000121','e1000000-0000-4000-8000-000000000122']::uuid[]"
ORD21="['e1000000-0000-4000-8000-000000000122','e1000000-0000-4000-8000-000000000121']::uuid[]"
S_R1="BEGIN; SELECT id FROM cards WHERE id='b0000000-0000-4000-8000-000000000012' FOR UPDATE; SELECT pg_sleep(2); SELECT reorder_items_exp('b0000000-0000-4000-8000-000000000012', ARRAY$ORD12); COMMIT;"
S_R2="BEGIN; SELECT reorder_items_exp('b0000000-0000-4000-8000-000000000012', ARRAY$ORD21); COMMIT;"
start_session E4_r1 "$S_R1"; P1=$LAST_PID; sleep 1
start_session E4_r2 "$S_R2"; P2=$LAST_PID
wait "$P1"; echo "E4 r1 exit=$?"; wait "$P2"; echo "E4 r2 exit=$?"
q "SELECT 'E4 order='||string_agg(text||'@'||position,',' ORDER BY position) FROM card_list_items WHERE card_id='b0000000-0000-4000-8000-000000000012';"

echo "=== F5 concurrent same operation id ==="
BEFORE=$(q "SELECT count(*) FROM card_activity WHERE activity_type='updated' AND card_id='b0000000-0000-4000-8000-000000000002';")
echo "F5 activities_before=$BEFORE"
S_F1="BEGIN; SELECT apply_card_edit_exp('10000000-0000-4000-8000-000000000002','e0000000-0000-4000-8000-000000000099','b0000000-0000-4000-8000-000000000002','Concurrent op'); SELECT pg_sleep(3); COMMIT;"
S_F2="BEGIN; SELECT apply_card_edit_exp('10000000-0000-4000-8000-000000000002','e0000000-0000-4000-8000-000000000099','b0000000-0000-4000-8000-000000000002','Concurrent op retry'); COMMIT;"
start_session F5_s1 "$S_F1"; P1=$LAST_PID; sleep 1
start_session F5_s2 "$S_F2"; P2=$LAST_PID
wait "$P1"; echo "F5 s1 exit=$?"; wait "$P2"; echo "F5 s2 exit=$?"
cat "$LOGDIR"/F5_*.log
q "SELECT 'F5 activities_after='||count(*) FROM card_activity WHERE activity_type='updated' AND card_id='b0000000-0000-4000-8000-000000000002';"

echo "=== O1 labels.position naive (compute-then-sleep-then-insert) ==="
mk_label_naive() { echo "BEGIN; CREATE TEMP TABLE ppos AS SELECT COALESCE(MAX(position),-1)+1 AS p FROM labels WHERE space_id='a0000000-0000-4000-8000-000000000020'; SELECT pg_sleep(2); INSERT INTO labels(id,space_id,name,normalized_name,position) VALUES ('$1','a0000000-0000-4000-8000-000000000020','$2','$2',(SELECT p FROM ppos)); COMMIT;"; }
start_session O1_naive1 "$(mk_label_naive f1000000-0000-4000-8000-000000000001 naive1)"; P1=$LAST_PID; sleep 1
start_session O1_naive2 "$(mk_label_naive f1000000-0000-4000-8000-000000000002 naive2)"; P2=$LAST_PID
wait "$P1"; echo "O1 naive1 exit=$?"; wait "$P2"; echo "O1 naive2 exit=$?"
q "SELECT 'O1-naive positions='||string_agg(normalized_name||'@'||position,',' ORDER BY position) FROM labels WHERE space_id='a0000000-0000-4000-8000-000000000020';"

echo "=== O1 labels.position serialized by space row lock ==="
q "DELETE FROM labels WHERE space_id='a0000000-0000-4000-8000-000000000020' AND normalized_name LIKE 'ser%';"
mk_label_ser() { echo "BEGIN; SELECT id FROM spaces WHERE id='a0000000-0000-4000-8000-000000000020' FOR UPDATE; CREATE TEMP TABLE ppos AS SELECT COALESCE(MAX(position),-1)+1 AS p FROM labels WHERE space_id='a0000000-0000-4000-8000-000000000020'; SELECT pg_sleep(2); INSERT INTO labels(id,space_id,name,normalized_name,position) VALUES ('$1','a0000000-0000-4000-8000-000000000020','$2','$2',(SELECT p FROM ppos)); COMMIT;"; }
start_session O1_ser1 "$(mk_label_ser f1000000-0000-4000-8000-000000000011 ser1)"; P1=$LAST_PID; sleep 1
start_session O1_ser2 "$(mk_label_ser f1000000-0000-4000-8000-000000000012 ser2)"; P2=$LAST_PID
wait "$P1"; echo "O1 ser1 exit=$?"; wait "$P2"; echo "O1 ser2 exit=$?"
q "SELECT 'O1-serialized positions='||string_agg(normalized_name||'@'||position,',' ORDER BY position) FROM labels WHERE space_id='a0000000-0000-4000-8000-000000000020';"
echo "=== CONCURRENT DONE ==="
