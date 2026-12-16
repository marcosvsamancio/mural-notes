#!/usr/bin/env bash
# L1-L7 concurrent lock-protocol tests (independent psql sessions).
set -u
CID="${CID:-mural-pg-validation}"
DIR="$(cd "$(dirname "$0")" && pwd)"
LOGDIR="$DIR/../logs"; mkdir -p "$LOGDIR"
SP() { podman exec -e PGOPTIONS="-c search_path=validation,public" -i "$CID" psql -U postgres -d validation -v ON_ERROR_STOP=1 -q -At; }
q() { podman exec -e PGOPTIONS="-c search_path=validation,public" -i "$CID" psql -U postgres -d validation -Atc "$1"; }
start_session() { printf '%s' "$2" | SP >"$LOGDIR/$1.log" 2>&1 & LAST_PID=$!; }
A='10000000-0000-4000-8000-000000000001'; B='10000000-0000-4000-8000-000000000002'
SPAR='a0000000-0000-4000-8000-000000000001'; SCROSS='a0000000-0000-4000-8000-000000000002'
STRANS='a0000000-0000-4000-8000-000000000011'; SLEAVE='a0000000-0000-4000-8000-000000000012'
SCRE1='a0000000-0000-4000-8000-000000000013'; SCRE2='a0000000-0000-4000-8000-000000000016'
STRASH='a0000000-0000-4000-8000-000000000014'; C1='b0000000-0000-4000-8000-000000000001'

echo "=== L1 KEY SHARE parallelism (same space, independent labels) ==="
S1="BEGIN; SELECT clock_timestamp() AS l1_s1_start; SELECT id FROM spaces WHERE id='$SPAR' FOR KEY SHARE; SELECT pg_sleep(3); INSERT INTO labels(id,space_id,name,normalized_name,position) VALUES ('f1000000-0000-4000-8000-000000000001','$SPAR','L1a','l1a',0); SELECT clock_timestamp() AS l1_s1_before_commit; COMMIT;"
S2="BEGIN; SELECT clock_timestamp() AS l1_s2_start; SELECT id FROM spaces WHERE id='$SPAR' FOR KEY SHARE; SELECT clock_timestamp() AS l1_s2_got_keyshare; INSERT INTO labels(id,space_id,name,normalized_name,position) VALUES ('f1000000-0000-4000-8000-000000000002','$SPAR','L1b','l1b',1); SELECT clock_timestamp() AS l1_s2_before_commit; COMMIT;"
start_session L1_s1 "$S1"; P1=$LAST_PID; sleep 1
start_session L1_s2 "$S2"; P2=$LAST_PID
wait "$P1"; E1=$?; wait "$P2"; E2=$?; echo "L1 exits: s1=$E1 s2=$E2 (expect 0/0; s2 KEY SHARE granted while s1 slept)"
cat "$LOGDIR"/L1_s*.log

echo "=== L2 same-card serialization (FOR UPDATE on card) ==="
S1="BEGIN; SELECT update_title_proto('$C1','title-s1'); SELECT pg_sleep(2); COMMIT;"
S2="BEGIN; SELECT update_title_proto('$C1','title-s2'); COMMIT;"
start_session L2_s1 "$S1"; P1=$LAST_PID; sleep 1
start_session L2_s2 "$S2"; P2=$LAST_PID
wait "$P1"; E1=$?; wait "$P2"; E2=$?; echo "L2 exits: s1=$E1 s2=$E2"
q "SELECT 'L2 final_title='||title FROM cards WHERE id='$C1';"

echo "=== L3a create wins vs space delete ==="
NEW1='b0000000-0000-4000-8000-000000000101'
S1="BEGIN; SELECT create_card_proto('$SCRE1','$NEW1','$A','created-first'); SELECT pg_sleep(3); COMMIT;"
S2="BEGIN; SELECT delete_space_proto('$SCRE1','$A'); COMMIT;"
start_session L3a_create "$S1"; P1=$LAST_PID; sleep 1
start_session L3a_delete "$S2"; P2=$LAST_PID
wait "$P1"; E1=$?; wait "$P2"; E2=$?; echo "L3a exits: create=$E1 delete=$E2 (expect 0/0)"
q "SELECT 'L3a space_left='||(SELECT count(*) FROM spaces WHERE id='$SCRE1')||' card_left='||(SELECT count(*) FROM cards WHERE id='$NEW1')||' space_tombstones='||(SELECT count(*) FROM sync_tombstones WHERE entity_type='spaces' AND entity_id='$SCRE1');"

echo "=== L3b space delete wins vs create ==="
NEW2='b0000000-0000-4000-8000-000000000102'
S1="BEGIN; SELECT id FROM spaces WHERE id='$SCRE2' FOR UPDATE; SELECT pg_sleep(3); SELECT delete_space_proto('$SCRE2','$A'); COMMIT;"
S2="BEGIN; SELECT create_card_proto('$SCRE2','$NEW2','$A','created-late'); COMMIT;"
start_session L3b_delete "$S1"; P1=$LAST_PID; sleep 1
start_session L3b_create "$S2"; P2=$LAST_PID
wait "$P1"; E1=$?; wait "$P2"; E2=$?; echo "L3b exits: delete=$E1 create=$E2 (expect 0/nonzero ENTITY_DELETED)"
cat "$LOGDIR"/L3b_create.log
q "SELECT 'L3b space_left='||(SELECT count(*) FROM spaces WHERE id='$SCRE2')||' card_left='||(SELECT count(*) FROM cards WHERE id='$NEW2')||' space_tombstones='||(SELECT count(*) FROM sync_tombstones WHERE entity_type='spaces' AND entity_id='$SCRE2');"

echo "=== L4a item create wins vs card delete ==="
S1="BEGIN; SELECT insert_item_proto('$SPAR','$C1','e1000000-0000-4000-8000-000000000201','item-wins'); SELECT pg_sleep(2); COMMIT;"
S2="BEGIN; SELECT delete_card_proto('$SPAR','$C1','$A'); COMMIT;"
start_session L4a_item "$S1"; P1=$LAST_PID; sleep 1
start_session L4a_delete "$S2"; P2=$LAST_PID
wait "$P1"; E1=$?; wait "$P2"; E2=$?; echo "L4a exits: item=$E1 delete=$E2 (expect 0/0)"
q "SELECT 'L4a card_left='||(SELECT count(*) FROM cards WHERE id='$C1')||' items_left='||(SELECT count(*) FROM card_list_items WHERE card_id='$C1')||' card_tombstones='||(SELECT count(*) FROM sync_tombstones WHERE entity_type='cards' AND entity_id='$C1');"

echo "=== L4b card delete wins vs item create (fresh card in SCROSS) ==="
q "INSERT INTO cards(id,space_id,type,title,created_by) VALUES ('b0000000-0000-4000-8000-000000000002','$SCROSS','list','L4b','$A') ON CONFLICT (id) DO NOTHING;"
C4='b0000000-0000-4000-8000-000000000002'
S1="BEGIN; SELECT id FROM cards WHERE id='$C4' FOR UPDATE; SELECT pg_sleep(3); SELECT delete_card_proto('$SCROSS','$C4','$A'); COMMIT;"
S2="BEGIN; SELECT insert_item_proto('$SCROSS','$C4','e1000000-0000-4000-8000-000000000202','item-late'); COMMIT;"
start_session L4b_delete "$S1"; P1=$LAST_PID; sleep 1
start_session L4b_item "$S2"; P2=$LAST_PID
wait "$P1"; E1=$?; wait "$P2"; E2=$?; echo "L4b exits: delete=$E1 item=$E2 (expect 0/nonzero ENTITY_DELETED)"
cat "$LOGDIR"/L4b_item.log
q "SELECT 'L4b card_left='||(SELECT count(*) FROM cards WHERE id='$C4')||' items_left='||(SELECT count(*) FROM card_list_items WHERE card_id='$C4');"

echo "=== L5 empty_trash bulk vs item create on trash card ==="
S1="BEGIN; SELECT empty_trash_proto('$STRASH') AS emptied; SELECT pg_sleep(2); COMMIT;"
S2="BEGIN; SELECT insert_item_proto('$STRASH','b0000000-0000-4000-8000-000000000020','e1000000-0000-4000-8000-000000000203','late-item'); COMMIT;"
start_session L5_empty "$S1"; P1=$LAST_PID; sleep 1
start_session L5_item "$S2"; P2=$LAST_PID
wait "$P1"; E1=$?; wait "$P2"; E2=$?; echo "L5 exits: empty=$E1 item=$E2 (expect 0/nonzero ENTITY_DELETED)"
cat "$LOGDIR"/L5_*.log
q "SELECT 'L5 trash_cards_left='||(SELECT count(*) FROM cards WHERE space_id='$STRASH')||' card_tombstones='||(SELECT count(*) FROM sync_tombstones WHERE entity_type='cards' AND space_id='$STRASH');"

echo "=== L6a transfer wins vs space delete (reverse of 7.2 A4) ==="
S1="BEGIN; SELECT id FROM spaces WHERE id='$STRANS' FOR UPDATE; SELECT pg_sleep(3); SELECT transfer_proto('$STRANS','$A','$B'); COMMIT;"
S2="BEGIN; SELECT delete_space_proto('$STRANS','$A'); COMMIT;"
start_session L6a_transfer "$S1"; P1=$LAST_PID; sleep 1
start_session L6a_delete "$S2"; P2=$LAST_PID
wait "$P1"; E1=$?; wait "$P2"; E2=$?; echo "L6a exits: transfer=$E1 delete=$E2 (expect 0/nonzero only-creator)"
cat "$LOGDIR"/L6a_delete.log
q "SELECT 'L6a space_left='||(SELECT count(*) FROM spaces WHERE id='$STRANS')||' creator='||(SELECT created_by FROM spaces WHERE id='$STRANS');"

echo "=== L6b space delete wins vs leave (reverse of 7.2 A5 order) ==="
S1="BEGIN; SELECT id FROM spaces WHERE id='$SLEAVE' FOR UPDATE; SELECT pg_sleep(3); SELECT delete_space_proto('$SLEAVE','$A'); COMMIT;"
S2="BEGIN; SELECT leave_proto('$SLEAVE','$B'); COMMIT;"
start_session L6b_delete "$S1"; P1=$LAST_PID; sleep 1
start_session L6b_leave "$S2"; P2=$LAST_PID
wait "$P1"; E1=$?; wait "$P2"; E2=$?; echo "L6b exits: delete=$E1 leave=$E2 (expect 0/nonzero not-found)"
cat "$LOGDIR"/L6b_leave.log
q "SELECT 'L6b space_left='||(SELECT count(*) FROM spaces WHERE id='$SLEAVE');"

echo "=== L7 concurrent double delete same card ==="
C7='b0000000-0000-4000-8000-000000000030'
S1="BEGIN; SELECT delete_card_proto('$SPAR','$C7','$A'); SELECT pg_sleep(2); COMMIT;"
S2="BEGIN; SELECT delete_card_proto('$SPAR','$C7','$A'); COMMIT;"
start_session L7_s1 "$S1"; P1=$LAST_PID; sleep 1
start_session L7_s2 "$S2"; P2=$LAST_PID
wait "$P1"; E1=$?; wait "$P2"; E2=$?; echo "L7 exits: s1=$E1 s2=$E2 (expect 0/nonzero ENTITY_DELETED)"
cat "$LOGDIR"/L7_s2.log
q "SELECT 'L7 card_left='||(SELECT count(*) FROM cards WHERE id='$C7')||' tombstones='||(SELECT count(*) FROM sync_tombstones WHERE entity_type='cards' AND entity_id='$C7');"

echo "=== deadlock scan (expect none) ==="
grep -l "40P01\|deadlock detected" "$LOGDIR"/*.log 2>/dev/null || echo "L-DEADLOCK none found"
echo "=== CONCURRENT DONE ==="
