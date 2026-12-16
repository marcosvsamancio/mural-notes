-- Cenários da rotina transacional (executados como superuser local; a função
-- em produção só é executável por service_role — verificado à parte).
\set ON_ERROR_STOP on
\pset tuples_only on
\pset format unaligned

-- S1 PUT válido (A, espaço 1) com operation_id derivado no servidor.
SELECT 'S1-put', public.upload_crud_transaction(
  'aaaaaaaa-0000-0000-0000-000000000001',
  private.derive_operation_id('aaaaaaaa-0000-0000-0000-000000000001', 'client-x', ARRAY[1]::bigint[]),
  'client-x', ARRAY[1]::bigint[],
  '11111111-1111-1111-1111-111111111111',
  '[{"clientId":1,"id":"cccccccc-cccc-cccc-cccc-ccccccccccc1","op":"PUT","table":"cards",
     "opData":{"space_id":"11111111-1111-1111-1111-111111111111","type":"text","title":"Cartão 1","body":"corpo"}}]'::jsonb);

SELECT 'S1-state', (SELECT title || '/' || created_by FROM public.cards
                    WHERE id = 'cccccccc-cccc-cccc-cccc-ccccccccccc1'),
  (SELECT count(*) FROM public.card_activity
   WHERE card_id = 'cccccccc-cccc-cccc-cccc-ccccccccccc1' AND activity_type = 'created'),
  (SELECT count(*) FROM public.mutation_receipts
   WHERE operation_id = private.derive_operation_id('aaaaaaaa-0000-0000-0000-000000000001', 'client-x', ARRAY[1]::bigint[]));

-- S2 repetição idêntica (timeout pós-commit simulado): já processada, sem duplicar.
SELECT 'S2-retry', public.upload_crud_transaction(
  'aaaaaaaa-0000-0000-0000-000000000001',
  private.derive_operation_id('aaaaaaaa-0000-0000-0000-000000000001', 'client-x', ARRAY[1]::bigint[]),
  'client-x', ARRAY[1]::bigint[],
  '11111111-1111-1111-1111-111111111111',
  '[{"clientId":1,"id":"cccccccc-cccc-cccc-cccc-ccccccccccc1","op":"PUT","table":"cards",
     "opData":{"space_id":"11111111-1111-1111-1111-111111111111","type":"text","title":"Cartão 1","body":"corpo"}}]'::jsonb);
SELECT 'S2-state', (SELECT count(*) FROM public.card_activity
                    WHERE card_id = 'cccccccc-cccc-cccc-cccc-ccccccccccc1');

-- S3 divergência de derivação: operation_id fabricado -> permanente, sem aplicar.
SELECT 'S3-badop', public.upload_crud_transaction(
  'aaaaaaaa-0000-0000-0000-000000000001',
  '99999999-9999-8999-8999-999999999999',
  'client-x', ARRAY[2]::bigint[],
  '11111111-1111-1111-1111-111111111111',
  '[{"clientId":2,"id":"cccccccc-cccc-cccc-cccc-ccccccccccc2","op":"PUT","table":"cards",
     "opData":{"space_id":"11111111-1111-1111-1111-111111111111","title":"Não deve existir"}}]'::jsonb);
SELECT 'S3-state', (SELECT count(*) FROM public.cards
                    WHERE id = 'cccccccc-cccc-cccc-cccc-ccccccccccc2');

-- S4 PATCH válido por outro membro (B): título novo.
SELECT 'S4-patch', public.upload_crud_transaction(
  'bbbbbbbb-0000-0000-0000-000000000002',
  private.derive_operation_id('bbbbbbbb-0000-0000-0000-000000000002', 'client-y', ARRAY[5]::bigint[]),
  'client-y', ARRAY[5]::bigint[],
  '11111111-1111-1111-1111-111111111111',
  '[{"clientId":5,"id":"cccccccc-cccc-cccc-cccc-ccccccccccc1","op":"PATCH","table":"cards",
     "opData":{"title":"Cartão 1 editado"}}]'::jsonb);
SELECT 'S4-state', (SELECT title FROM public.cards
                    WHERE id = 'cccccccc-cccc-cccc-cccc-ccccccccccc1'),
  (SELECT count(*) FROM public.card_activity
   WHERE card_id = 'cccccccc-cccc-cccc-cccc-ccccccccccc1' AND activity_type = 'updated');

-- S5 tentativa de trocar space_id via PATCH: permanente, título intacto.
SELECT 'S5-move', public.upload_crud_transaction(
  'aaaaaaaa-0000-0000-0000-000000000001',
  private.derive_operation_id('aaaaaaaa-0000-0000-0000-000000000001', 'client-x', ARRAY[3]::bigint[]),
  'client-x', ARRAY[3]::bigint[],
  '22222222-2222-2222-2222-222222222222',
  '[{"clientId":3,"id":"cccccccc-cccc-cccc-cccc-ccccccccccc1","op":"PATCH","table":"cards",
     "opData":{"space_id":"22222222-2222-2222-2222-222222222222","title":"Movido"}}]'::jsonb);
SELECT 'S5-state', (SELECT title || '/' || space_id FROM public.cards
                    WHERE id = 'cccccccc-cccc-cccc-cccc-ccccccccccc1');

-- S6 A (não membro) tenta PUT no espaço 2: permanente genérica.
SELECT 'S6-notmember', public.upload_crud_transaction(
  'aaaaaaaa-0000-0000-0000-000000000001',
  private.derive_operation_id('aaaaaaaa-0000-0000-0000-000000000001', 'client-x', ARRAY[4]::bigint[]),
  'client-x', ARRAY[4]::bigint[],
  '22222222-2222-2222-2222-222222222222',
  '[{"clientId":4,"id":"cccccccc-cccc-cccc-cccc-ccccccccccc6","op":"PUT","table":"cards",
     "opData":{"space_id":"22222222-2222-2222-2222-222222222222","title":"Proibido"}}]'::jsonb);
SELECT 'S6-state', (SELECT count(*) FROM public.cards
                    WHERE id = 'cccccccc-cccc-cccc-cccc-ccccccccccc6');

-- S7 DELETE válido: some o card, tombstone criado, atividades em cascata somem.
SELECT 'S7-delete', public.upload_crud_transaction(
  'aaaaaaaa-0000-0000-0000-000000000001',
  private.derive_operation_id('aaaaaaaa-0000-0000-0000-000000000001', 'client-x', ARRAY[6]::bigint[]),
  'client-x', ARRAY[6]::bigint[],
  '11111111-1111-1111-1111-111111111111',
  '[{"clientId":6,"id":"cccccccc-cccc-cccc-cccc-ccccccccccc1","op":"DELETE","table":"cards"}]'::jsonb);
SELECT 'S7-state', (SELECT count(*) FROM public.cards
                    WHERE id = 'cccccccc-cccc-cccc-cccc-ccccccccccc1'),
  (SELECT count(*) FROM public.sync_tombstones
   WHERE entity_type = 'cards' AND entity_id = 'cccccccc-cccc-cccc-cccc-ccccccccccc1'),
  (SELECT count(*) FROM public.card_activity
   WHERE card_id = 'cccccccc-cccc-cccc-cccc-ccccccccccc1');

-- S8 ressurreição: PUT com o mesmo id tombstonado -> permanente.
SELECT 'S8-resurrect', public.upload_crud_transaction(
  'aaaaaaaa-0000-0000-0000-000000000001',
  private.derive_operation_id('aaaaaaaa-0000-0000-0000-000000000001', 'client-x', ARRAY[7]::bigint[]),
  'client-x', ARRAY[7]::bigint[],
  '11111111-1111-1111-1111-111111111111',
  '[{"clientId":7,"id":"cccccccc-cccc-cccc-cccc-ccccccccccc1","op":"PUT","table":"cards",
     "opData":{"space_id":"11111111-1111-1111-1111-111111111111","title":"Zumbi"}}]'::jsonb);
SELECT 'S8-state', (SELECT count(*) FROM public.cards
                    WHERE id = 'cccccccc-cccc-cccc-cccc-ccccccccccc1');

-- S9 tabela fora de escopo (space_members enfileirada): permanente, sem recibo.
SELECT 'S9-table', public.upload_crud_transaction(
  'aaaaaaaa-0000-0000-0000-000000000001',
  private.derive_operation_id('aaaaaaaa-0000-0000-0000-000000000001', 'client-x', ARRAY[8]::bigint[]),
  'client-x', ARRAY[8]::bigint[],
  '11111111-1111-1111-1111-111111111111',
  '[{"clientId":8,"id":"x","op":"PUT","table":"space_members","opData":{}}]'::jsonb);
SELECT 'S9-receipts', (SELECT count(*) FROM public.mutation_receipts
                       WHERE actor_id = 'aaaaaaaa-0000-0000-0000-000000000001');
