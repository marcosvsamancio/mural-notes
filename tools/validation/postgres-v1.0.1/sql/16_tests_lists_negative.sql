\set ON_ERROR_STOP on
SET search_path = validation, public;
\echo '=== E5 duplicate ids in reorder must fail ==='
DO $$ BEGIN
  BEGIN
    PERFORM reorder_items_exp('b0000000-0000-4000-8000-000000000010',
      ARRAY['e1000000-0000-4000-8000-000000000001','e1000000-0000-4000-8000-000000000001','e1000000-0000-4000-8000-000000000002']::uuid[]);
    RAISE NOTICE 'FAIL E5 duplicate reorder accepted';
  EXCEPTION WHEN check_violation THEN RAISE NOTICE 'PASS E5 duplicate ids rejected';
  END;
  BEGIN
    PERFORM reorder_items_exp('b0000000-0000-4000-8000-000000000010',
      ARRAY['e1000000-0000-4000-8000-000000000001','e1000000-0000-4000-8000-000000000002']::uuid[]);
    RAISE NOTICE 'FAIL E6 missing id accepted';
  EXCEPTION WHEN check_violation THEN RAISE NOTICE 'PASS E6 missing id rejected';
  END;
  BEGIN
    PERFORM reorder_items_exp('b0000000-0000-4000-8000-000000000010',
      ARRAY['e1000000-0000-4000-8000-000000000001','e1000000-0000-4000-8000-000000000002','e1000000-0000-4000-8000-000000000011']::uuid[]);
    RAISE NOTICE 'FAIL E6 foreign-card id accepted';
  EXCEPTION WHEN check_violation THEN RAISE NOTICE 'PASS E6 foreign-card id rejected';
  END;
END $$;
\echo '=== E7 rollback during reorder (plain txn, dedicated L3 after E4) ==='
BEGIN;
SELECT reorder_items_exp('b0000000-0000-4000-8000-000000000012',
  ARRAY['e1000000-0000-4000-8000-000000000121','e1000000-0000-4000-8000-000000000122']::uuid[]);
ROLLBACK;
SELECT CASE WHEN (SELECT string_agg(text,',' ORDER BY position) FROM card_list_items WHERE card_id='b0000000-0000-4000-8000-000000000012') = 'k2,k1'
            THEN 'PASS E7 rollback preserved pre-txn order (k2,k1 from E4)'
            ELSE 'CHECK E7 order=' || (SELECT string_agg(text,',' ORDER BY position) FROM card_list_items WHERE card_id='b0000000-0000-4000-8000-000000000012') END AS e7_result;
