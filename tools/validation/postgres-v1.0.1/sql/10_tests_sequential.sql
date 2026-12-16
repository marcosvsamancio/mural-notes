-- Sequential tests A1-A3, A6(plain), B, C, D, F(seq), O2.
-- Expected-failure cases are wrapped in subtransactions (BEGIN/EXCEPTION).
\set ON_ERROR_STOP on
SET search_path = validation, public;
TRUNCATE user_activity_state, card_activity, comments, card_list_items, cards,
         labels, space_members, space_settings, spaces, profiles,
         mutation_receipts_exp CASCADE;

INSERT INTO profiles VALUES
 ('10000000-0000-4000-8000-000000000001','A-owner'),
 ('10000000-0000-4000-8000-000000000002','B-member'),
 ('10000000-0000-4000-8000-000000000003','C-member');
INSERT INTO spaces VALUES
 ('a0000000-0000-4000-8000-000000000001','S1','10000000-0000-4000-8000-000000000001','America/Cuiaba'),
 ('a0000000-0000-4000-8000-000000000002','S2','10000000-0000-4000-8000-000000000001','America/Cuiaba'),
 ('a0000000-0000-4000-8000-000000000003','S-del','10000000-0000-4000-8000-000000000001','America/Cuiaba'),
 ('a0000000-0000-4000-8000-000000000004','S-rollback','10000000-0000-4000-8000-000000000001','America/Cuiaba');
INSERT INTO space_settings(space_id) SELECT id FROM spaces;
INSERT INTO space_members VALUES
 ('a0000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','owner'),
 ('a0000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','member'),
 ('a0000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000003','member'),
 ('a0000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000001','owner'),
 ('a0000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000001','owner'),
 ('a0000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000002','member'),
 ('a0000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000001','owner'),
 ('a0000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000002','member');
INSERT INTO cards(id,space_id,type,title,body,created_by) VALUES
 ('b0000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000001','list','Lista 1',NULL,'10000000-0000-4000-8000-000000000001'),
 ('b0000000-0000-4000-8000-000000000002','a0000000-0000-4000-8000-000000000001','text','Texto 1','corpo','10000000-0000-4000-8000-000000000002');
INSERT INTO comments VALUES
 ('c0000000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','comentario B no card1',now(),now()),
 ('c0000000-0000-4000-8000-000000000002','b0000000-0000-4000-8000-000000000002','a0000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','comentario B no card2',now(),now()),
 ('c0000000-0000-4000-8000-000000000003','b0000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','comentario A no card1',now(),now());
INSERT INTO card_activity(id,space_id,card_id,actor_id,activity_type,comment_id) VALUES
 ('d0000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','commented','c0000000-0000-4000-8000-000000000001'),
 ('d0000000-0000-4000-8000-000000000002','a0000000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002','created',NULL);

\echo '=== A1 isolated delete of owner membership must fail ==='
DO $$ BEGIN
  BEGIN
    DELETE FROM space_members WHERE space_id='a0000000-0000-4000-8000-000000000001' AND user_id='10000000-0000-4000-8000-000000000001';
    RAISE NOTICE 'FAIL A1 owner isolated delete unexpectedly succeeded';
  EXCEPTION WHEN check_violation THEN RAISE NOTICE 'PASS A1 isolated owner delete rejected (%)', SQLERRM;
  END;
END $$;

\echo '=== A3 non-owner space deletion must fail ==='
DO $$ BEGIN
  BEGIN
    PERFORM delete_space_exp('a0000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002');
    RAISE NOTICE 'FAIL A3 non-owner delete unexpectedly succeeded';
  EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'PASS A3 non-owner delete rejected';
  END;
END $$;

\echo '=== A2 owner space deletion cascades (dedicated S-del) ==='
DO $$ BEGIN
  PERFORM delete_space_exp('a0000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000001');
  IF EXISTS (SELECT 1 FROM spaces WHERE id='a0000000-0000-4000-8000-000000000003')
     OR EXISTS (SELECT 1 FROM space_members WHERE space_id='a0000000-0000-4000-8000-000000000003') THEN
    RAISE NOTICE 'FAIL A2 cascade incomplete';
  ELSE RAISE NOTICE 'PASS A2 owner delete cascaded members+settings'; END IF;
END $$;

\echo '=== A6 rollback of space deletion (plain txn) ==='
BEGIN;
SELECT delete_space_exp('a0000000-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000001');
\echo 'A6 inside txn after delete (expect 0):'
SELECT count(*) AS a6_inside_spaces FROM spaces WHERE id='a0000000-0000-4000-8000-000000000004';
ROLLBACK;
SELECT CASE WHEN EXISTS (SELECT 1 FROM spaces WHERE id='a0000000-0000-4000-8000-000000000004')
             AND (SELECT count(*) FROM space_members WHERE space_id='a0000000-0000-4000-8000-000000000004')=2
            THEN 'PASS A6 rollback restored space+members' ELSE 'FAIL A6 rollback incomplete' END AS a6_result;

\echo '=== B card_activity integrity ==='
DO $$ BEGIN
  -- B1 valid commented already seeded; insert another valid by C on cm3? cm3 author is A, actor must be A.
  BEGIN
    INSERT INTO card_activity(space_id,card_id,actor_id,activity_type,comment_id)
    VALUES ('a0000000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','commented','c0000000-0000-4000-8000-000000000003');
    RAISE NOTICE 'PASS B1 valid commented accepted';
  EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'FAIL B1 valid commented rejected: %', SQLERRM;
  END;
  -- B2 other card
  BEGIN
    INSERT INTO card_activity(space_id,card_id,actor_id,activity_type,comment_id)
    VALUES ('a0000000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002','commented','c0000000-0000-4000-8000-000000000001');
    RAISE NOTICE 'FAIL B2 other-card comment accepted';
  EXCEPTION WHEN foreign_key_violation THEN RAISE NOTICE 'PASS B2 other-card rejected (FK quadruple)';
  END;
  -- B3 other space (space_id=S2 but card/comment in S1)
  BEGIN
    INSERT INTO card_activity(space_id,card_id,actor_id,activity_type,comment_id)
    VALUES ('a0000000-0000-4000-8000-000000000002','b0000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','commented','c0000000-0000-4000-8000-000000000001');
    RAISE NOTICE 'FAIL B3 other-space accepted';
  EXCEPTION WHEN foreign_key_violation THEN RAISE NOTICE 'PASS B3 other-space rejected (FK quadruple)';
  END;
  -- B4 wrong actor (comment cm1 author B, actor C claims)
  BEGIN
    INSERT INTO card_activity(space_id,card_id,actor_id,activity_type,comment_id)
    VALUES ('a0000000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000003','commented','c0000000-0000-4000-8000-000000000001');
    RAISE NOTICE 'FAIL B4 wrong actor accepted';
  EXCEPTION WHEN foreign_key_violation THEN RAISE NOTICE 'PASS B4 wrong actor rejected (FK quadruple)';
  END;
  -- B5 commented without comment_id -> CHECK
  BEGIN
    INSERT INTO card_activity(space_id,card_id,actor_id,activity_type,comment_id)
    VALUES ('a0000000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','commented',NULL);
    RAISE NOTICE 'FAIL B5 commented without comment accepted';
  EXCEPTION WHEN check_violation THEN RAISE NOTICE 'PASS B5 commented without comment_id rejected (CHECK)';
  END;
  -- B6 created with comment_id -> CHECK
  BEGIN
    INSERT INTO card_activity(space_id,card_id,actor_id,activity_type,comment_id)
    VALUES ('a0000000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','created','c0000000-0000-4000-8000-000000000001');
    RAISE NOTICE 'FAIL B6 created with comment_id accepted';
  EXCEPTION WHEN check_violation THEN RAISE NOTICE 'PASS B6 created with comment_id rejected (CHECK)';
  END;
  -- B7 updated with NULL comment (MATCH SIMPLE vacuous) accepted
  BEGIN
    INSERT INTO card_activity(space_id,card_id,actor_id,activity_type,comment_id)
    VALUES ('a0000000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','updated',NULL);
    RAISE NOTICE 'PASS B7 updated with NULL comment accepted (MATCH SIMPLE)';
  EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'FAIL B7 updated NULL rejected: %', SQLERRM;
  END;
END $$;

\echo '=== C user_activity_state ==='
DO $$ BEGIN
  BEGIN
    INSERT INTO user_activity_state(user_id,activity_id,space_id)
    VALUES ('10000000-0000-4000-8000-000000000003','d0000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000001');
    RAISE NOTICE 'PASS C1 same-space state accepted';
  EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'FAIL C1 rejected: %', SQLERRM;
  END;
  BEGIN
    INSERT INTO user_activity_state(user_id,activity_id,space_id)
    VALUES ('10000000-0000-4000-8000-000000000002','d0000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000002');
    RAISE NOTICE 'FAIL C2 wrong space_id accepted';
  EXCEPTION WHEN foreign_key_violation THEN RAISE NOTICE 'PASS C2 wrong space_id rejected (composite FK)';
  END;
  BEGIN
    INSERT INTO user_activity_state(user_id,activity_id,space_id)
    VALUES ('10000000-0000-4000-8000-000000000002','d0000000-0000-4000-8000-000000000001',NULL);
    RAISE NOTICE 'FAIL C3 NULL space_id accepted';
  EXCEPTION WHEN not_null_violation THEN RAISE NOTICE 'PASS C3 NULL space_id rejected (NOT NULL)';
  END;
  BEGIN
    INSERT INTO user_activity_state(user_id,activity_id,space_id)
    VALUES ('10000000-0000-4000-8000-000000000003','d0000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000001');
    RAISE NOTICE 'FAIL C4 duplicate PK accepted';
  EXCEPTION WHEN unique_violation THEN RAISE NOTICE 'PASS C4 duplicate PK rejected';
  END;
  BEGIN
    INSERT INTO user_activity_state(user_id,activity_id,space_id)
    VALUES ('10000000-0000-4000-8000-000000000002','d0000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000001');
    RAISE NOTICE 'PASS C5 second user same activity accepted';
  EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'FAIL C5 rejected: %', SQLERRM;
  END;
  IF EXISTS (SELECT 1 FROM user_activity_state WHERE seen_at IS NULL) THEN
    RAISE NOTICE 'FAIL C6/C7 seen_at null exists';
  ELSE RAISE NOTICE 'PASS C6 seen_at omitted filled by server; C7 NULL impossible (NOT NULL)';
  END IF;
  BEGIN
    INSERT INTO user_activity_state(user_id,activity_id,space_id,seen_at)
    VALUES ('10000000-0000-4000-8000-000000000001','d0000000-0000-4000-8000-000000000002','a0000000-0000-4000-8000-000000000001',NULL);
    RAISE NOTICE 'FAIL C7 explicit NULL seen_at accepted';
  EXCEPTION WHEN not_null_violation THEN RAISE NOTICE 'PASS C7 explicit NULL seen_at rejected';
  END;
END $$;

\echo '=== D card state matrix ==='
DO $$ DECLARE r record; BEGIN
  -- valid inserts (4 rows of matrix)
  BEGIN
    INSERT INTO cards(id,space_id,type,title,body,state,previous_state,archived_at,trashed_at,created_by) VALUES
     ('b0000000-0000-4000-8000-000000000101','a0000000-0000-4000-8000-000000000001','text','v-active','x','active',NULL,NULL,NULL,'10000000-0000-4000-8000-000000000001'),
     ('b0000000-0000-4000-8000-000000000102','a0000000-0000-4000-8000-000000000001','text','v-arch','x','archived',NULL,now(),NULL,'10000000-0000-4000-8000-000000000001'),
     ('b0000000-0000-4000-8000-000000000103','a0000000-0000-4000-8000-000000000001','text','v-trash-a','x','trash','active',NULL,now(),'10000000-0000-4000-8000-000000000001'),
     ('b0000000-0000-4000-8000-000000000104','a0000000-0000-4000-8000-000000000001','text','v-trash-arch','x','trash','archived',now(),now(),'10000000-0000-4000-8000-000000000001');
    RAISE NOTICE 'PASS D-valid all 4 matrix rows accepted';
  EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'FAIL D-valid rejected: %', SQLERRM;
  END;
  -- invalid combos (each in subtxn)
  FOR r IN SELECT * FROM (VALUES
    ('b0000000-0000-4000-8000-000000000201'::uuid,'active'::text,NULL::text,now(),NULL::timestamptz),
    ('b0000000-0000-4000-8000-000000000202','active','active',NULL,NULL),
    ('b0000000-0000-4000-8000-000000000203','archived',NULL,NULL,NULL),
    ('b0000000-0000-4000-8000-000000000204','archived',NULL,now(),now()),
    ('b0000000-0000-4000-8000-000000000205','trash',NULL,NULL,now()),
    ('b0000000-0000-4000-8000-000000000206','trash','active',now(),NULL),
    ('b0000000-0000-4000-8000-000000000207','trash','archived',NULL,now()),
    ('b0000000-0000-4000-8000-000000000208','trash','trash',NULL,now())
  ) AS v(id,state,prev,arch,trash) LOOP
    BEGIN
      INSERT INTO cards(id,space_id,type,title,body,state,previous_state,archived_at,trashed_at,created_by)
      VALUES (r.id,'a0000000-0000-4000-8000-000000000001','text','invalid','x',r.state,r.prev,r.arch,r.trash,'10000000-0000-4000-8000-000000000001');
      RAISE NOTICE 'FAIL D-invalid % accepted', r.id;
    EXCEPTION WHEN check_violation THEN RAISE NOTICE 'PASS D-invalid % rejected', r.id;
    END;
  END LOOP;
  -- transitions on dedicated card 101: active->archived->trash->archived->active->trash->active
  UPDATE cards SET state='archived', archived_at=now() WHERE id='b0000000-0000-4000-8000-000000000101';
  UPDATE cards SET state='trash', previous_state='archived', trashed_at=now() WHERE id='b0000000-0000-4000-8000-000000000101';
  UPDATE cards SET state='archived', previous_state=NULL, trashed_at=NULL WHERE id='b0000000-0000-4000-8000-000000000101';
  UPDATE cards SET state='active', archived_at=NULL WHERE id='b0000000-0000-4000-8000-000000000101';
  UPDATE cards SET state='trash', previous_state='active', trashed_at=now() WHERE id='b0000000-0000-4000-8000-000000000101';
  UPDATE cards SET state='active', previous_state=NULL, trashed_at=NULL WHERE id='b0000000-0000-4000-8000-000000000101';
  IF EXISTS (SELECT 1 FROM cards WHERE id='b0000000-0000-4000-8000-000000000101' AND state='active' AND archived_at IS NULL AND trashed_at IS NULL) THEN
    RAISE NOTICE 'PASS D-transitions full cycle accepted by CHECK';
  ELSE RAISE NOTICE 'FAIL D-transitions final state wrong'; END IF;
END $$;

\echo '=== F sequential idempotence prototype ==='
DO $$ DECLARE r1 text; r2 text; r3 text; n int;
BEGIN
  SELECT apply_card_edit_exp('10000000-0000-4000-8000-000000000002','e0000000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-000000000002','Titulo op1') INTO r1;
  SELECT apply_card_edit_exp('10000000-0000-4000-8000-000000000002','e0000000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-000000000002','Titulo op1 retry') INTO r2;
  SELECT count(*) INTO n FROM card_activity WHERE activity_type='updated' AND card_id='b0000000-0000-4000-8000-000000000002';
  RAISE NOTICE 'F1/F2 first=% retry=% updated_activities=%', r1, r2, n;
  IF r1='applied' AND r2='already-processed' AND n=1 THEN RAISE NOTICE 'PASS F1+F2+F3(post-commit retry) dedupe'; ELSE RAISE NOTICE 'FAIL F1/F2'; END IF;
  SELECT apply_card_edit_exp('10000000-0000-4000-8000-000000000002','e0000000-0000-4000-8000-000000000002','b0000000-0000-4000-8000-000000000002','Titulo op2') INTO r3;
  SELECT count(*) INTO n FROM card_activity WHERE activity_type='updated' AND card_id='b0000000-0000-4000-8000-000000000002';
  IF r3='applied' AND n=2 THEN RAISE NOTICE 'PASS F6 distinct op second activity'; ELSE RAISE NOTICE 'FAIL F6 n=% r=%',n,r3; END IF;
END $$;

\echo '=== F4 rollback then retry (plain txn) ==='
BEGIN;
SELECT apply_card_edit_exp('10000000-0000-4000-8000-000000000002','e0000000-0000-4000-8000-000000000003','b0000000-0000-4000-8000-000000000002','Rolled back') AS f4_first_inside_txn;
ROLLBACK;
SELECT apply_card_edit_exp('10000000-0000-4000-8000-000000000002','e0000000-0000-4000-8000-000000000003','b0000000-0000-4000-8000-000000000002','After rollback') AS f4_retry;
SELECT CASE WHEN (SELECT count(*) FROM card_activity WHERE activity_type='updated' AND card_id='b0000000-0000-4000-8000-000000000002')=3
            THEN 'PASS F4 rollback+retry single activity' ELSE 'FAIL F4 count wrong' END AS f4_result;

\echo '=== O2 comment edit/delete observations (product pending) ==='
DO $$ DECLARE v_last timestamptz; v_n int;
BEGIN
  SELECT last_activity_at INTO v_last FROM cards WHERE id='b0000000-0000-4000-8000-000000000001';
  UPDATE comments SET body='editado', updated_at=now() WHERE id='c0000000-0000-4000-8000-000000000001';
  SELECT count(*) INTO v_n FROM card_activity WHERE comment_id='c0000000-0000-4000-8000-000000000001';
  RAISE NOTICE 'INFO O2-edit last_activity_changed=% activities_for_comment=%', (SELECT last_activity_at<>v_last FROM cards WHERE id='b0000000-0000-4000-8000-000000000001'), v_n;
  DELETE FROM comments WHERE id='c0000000-0000-4000-8000-000000000001';
  SELECT count(*) INTO v_n FROM card_activity WHERE comment_id='c0000000-0000-4000-8000-000000000001';
  RAISE NOTICE 'INFO O2-delete commented_activity_remaining=% (cascade prototype)', v_n;
END $$;

\echo '=== SEQUENTIAL DONE ==='
