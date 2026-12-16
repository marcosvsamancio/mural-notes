\set ON_ERROR_STOP on
SET search_path = validation, public;
\echo '=== O3 seen_at protection: column privileges + RLS (prototype) ==='
DROP ROLE IF EXISTS client_exp;
CREATE ROLE client_exp NOLOGIN;
ALTER TABLE user_activity_state ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS uas_select_own ON user_activity_state;
DROP POLICY IF EXISTS uas_insert_own ON user_activity_state;
CREATE POLICY uas_select_own ON user_activity_state FOR SELECT TO client_exp
  USING (user_id = current_setting('mural.test_uid')::uuid);
CREATE POLICY uas_insert_own ON user_activity_state FOR INSERT TO client_exp
  WITH CHECK (user_id = current_setting('mural.test_uid')::uuid
              AND EXISTS (SELECT 1 FROM space_members m
                          WHERE m.space_id = user_activity_state.space_id
                            AND m.user_id = current_setting('mural.test_uid')::uuid));
GRANT USAGE ON SCHEMA validation TO client_exp;
REVOKE ALL ON user_activity_state FROM PUBLIC, client_exp;
GRANT SELECT ON user_activity_state TO client_exp;
-- seen_at deliberately NOT in the INSERT column list: clients cannot supply it.
GRANT INSERT (user_id, activity_id, space_id) ON user_activity_state TO client_exp;
GRANT SELECT ON space_members, card_activity, spaces, profiles TO client_exp;

SET ROLE client_exp;
SET search_path = validation, public;
SELECT set_config('mural.test_uid','10000000-0000-4000-8000-000000000001',false);
DO $$ BEGIN
  BEGIN
    INSERT INTO user_activity_state(user_id,activity_id,space_id)
    VALUES ('10000000-0000-4000-8000-000000000001','d0000000-0000-4000-8000-000000000002','a0000000-0000-4000-8000-000000000001');
    RAISE NOTICE 'PASS O3-1 own insert omitting seen_at accepted (server default)';
  EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'FAIL O3-1: %', SQLERRM;
  END;
  BEGIN
    INSERT INTO user_activity_state(user_id,activity_id,space_id,seen_at)
    VALUES ('10000000-0000-4000-8000-000000000002','d0000000-0000-4000-8000-000000000002','a0000000-0000-4000-8000-000000000001','2000-01-01T00:00:00Z');
    RAISE NOTICE 'FAIL O3-2 client-supplied seen_at accepted';
  EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'PASS O3-2 client-supplied seen_at denied (column privilege)';
  WHEN OTHERS THEN RAISE NOTICE 'INFO O3-2 other error: % %', SQLSTATE, SQLERRM;
  END;
  BEGIN
    UPDATE user_activity_state SET seen_at='2000-01-01T00:00:00Z'
     WHERE activity_id='d0000000-0000-4000-8000-000000000002';
    RAISE NOTICE 'FAIL O3-3 UPDATE seen_at executed (rows=% )', 0;
  EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'PASS O3-3 UPDATE seen_at denied (no UPDATE grant)';
  WHEN OTHERS THEN RAISE NOTICE 'INFO O3-3 other error: % %', SQLSTATE, SQLERRM;
  END;
  BEGIN
    INSERT INTO user_activity_state(user_id,activity_id,space_id)
    VALUES ('10000000-0000-4000-8000-000000000002','d0000000-0000-4000-8000-000000000002','a0000000-0000-4000-8000-000000000001');
    RAISE NOTICE 'FAIL O3-4 insert for other user accepted';
  EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'PASS O3-4 insert for other user rejected (% %)', SQLSTATE, SQLERRM;
  END;
  RAISE NOTICE 'INFO O3-5 visible rows as A=%', (SELECT count(*) FROM user_activity_state);
END $$;
RESET ROLE;
SET search_path = validation, public;
SELECT CASE WHEN seen_at > now() - interval '1 minute' THEN 'PASS O3-1 seen_at filled by server default' ELSE 'FAIL O3-1 seen_at not server-filled' END AS o3_seen_check
FROM user_activity_state WHERE user_id='10000000-0000-4000-8000-000000000001' AND activity_id='d0000000-0000-4000-8000-000000000002';
