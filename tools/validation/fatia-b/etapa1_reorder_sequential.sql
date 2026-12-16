-- =============================================================================
-- Fatia B — Etapa 1: Testes sequenciais de `private.apply_list_reorder`
-- e da remoção de `public.reorder_list_items` (PostgreSQL descartável local).
-- Roda em uma única transação com ROLLBACK ao final.
-- =============================================================================
\set ON_ERROR_STOP on

begin;

create schema tests_e1;

create or replace function tests_e1.expect_error(
  sql_text text,
  expected_state text,
  expected_message text,
  label text
)
returns void
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_state text;
  v_message text;
begin
  begin
    execute sql_text;
  exception when others then
    get stacked diagnostics
      v_state = returned_sqlstate,
      v_message = message_text;
    if (expected_state is null or v_state = expected_state)
       and (expected_message is null or v_message = expected_message) then
      raise notice 'PASSOU: %', label;
      return;
    end if;
    raise exception
      'FALHOU: % (estado %, mensagem "%"; esperado estado %, mensagem "%")',
      label, v_state, v_message, coalesce(expected_state, '*'),
      coalesce(expected_message, '*');
  end;
  raise exception
    'FALHOU: % (nenhum erro; esperado estado %, mensagem "%")',
    label, coalesce(expected_state, '*'), coalesce(expected_message, '*');
end;
$function$;

create or replace function tests_e1.expect_count(
  sql_text text,
  expected bigint,
  label text
)
returns void
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  actual bigint;
begin
  execute sql_text into actual;
  if actual is distinct from expected then
    raise exception 'FALHOU: % (esperado %, obtido %)', label, expected, actual;
  end if;
  raise notice 'PASSOU: %', label;
end;
$function$;

create or replace function tests_e1.expect_true(
  condition boolean,
  label text
)
returns void
language plpgsql
security invoker
set search_path = ''
as $function$
begin
  if condition is distinct from true then
    raise exception 'FALHOU: %', label;
  end if;
  raise notice 'PASSOU: %', label;
end;
$function$;

-- Simula o wrapper externo de upload_crud_transaction (mesmo owner e
-- SECURITY DEFINER), executável por service_role, para validar:
--   1) inserção de recibo externo ANTES de chamar private.apply_list_reorder;
--   2) retry idempotente reconhecido pelo recibo externo;
--   3) chamada bem-sucedida quando service_role invoca uma rotina
--      SECURITY DEFINER do mesmo owner.
create or replace function tests_e1.simulate_external_reorder_tx(
  p_actor_id uuid,
  p_operation_id uuid,
  p_card_id uuid,
  p_ordered_item_ids uuid[],
  p_expected_space_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_inserted integer;
  v_reordered integer;
begin
  insert into public.mutation_receipts (actor_id, operation_id, result)
  values (p_actor_id, p_operation_id, 'applied')
  on conflict (actor_id, operation_id) do nothing;

  get diagnostics v_inserted = row_count;
  if v_inserted = 0 then
    return jsonb_build_object(
      'status', 'accepted',
      'operationId', p_operation_id,
      'alreadyProcessed', true
    );
  end if;

  v_reordered := private.apply_list_reorder(
    p_actor_id,
    p_card_id,
    p_ordered_item_ids,
    p_expected_space_id
  );

  return jsonb_build_object(
    'status', 'accepted',
    'operationId', p_operation_id,
    'alreadyProcessed', false,
    'reorderedCount', v_reordered
  );
end;
$function$;

-- Alinha o owner da função simuladora ao mesmo owner de upload_crud_transaction
-- e private.apply_list_reorder.
do $align_sim$
declare
  v_owner name;
begin
  select pg_catalog.pg_get_userbyid(p.proowner)
  into v_owner
  from pg_catalog.pg_proc as p
  join pg_catalog.pg_namespace as n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'upload_crud_transaction'
  limit 1;

  execute pg_catalog.format(
    'alter function tests_e1.simulate_external_reorder_tx(uuid, uuid, uuid, uuid[], uuid) owner to %I',
    v_owner
  );
end;
$align_sim$;

revoke all on schema tests_e1 from public;
grant usage on schema tests_e1 to anon, authenticated, service_role;
grant execute on function tests_e1.expect_error(text, text, text, text) to anon, authenticated, service_role;
grant execute on function tests_e1.expect_count(text, bigint, text) to anon, authenticated, service_role;
grant execute on function tests_e1.expect_true(boolean, text) to anon, authenticated, service_role;
grant execute on function tests_e1.simulate_external_reorder_tx(uuid, uuid, uuid, uuid[], uuid) to service_role;

-- -----------------------------------------------------------------------------
-- Fixtures
-- -----------------------------------------------------------------------------

insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
                        email_confirmed_at, created_at, updated_at)
values
  ('11111111-1111-4111-8111-111111111111', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'e1-a@example.invalid', '', now(), now(), now()),
  ('22222222-2222-4222-8222-222222222222', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'e1-b@example.invalid', '', now(), now(), now());

insert into public.spaces (id, name, created_by, timezone)
values
  ('a1000000-0000-4000-8000-000000000001', 'Espaço E1 A',
   '11111111-1111-4111-8111-111111111111', 'America/Sao_Paulo'),
  ('b1000000-0000-4000-8000-000000000001', 'Espaço E1 B',
   '22222222-2222-4222-8222-222222222222', 'America/Sao_Paulo');

insert into public.space_members (space_id, user_id, role, joined_at)
values
  ('a1000000-0000-4000-8000-000000000001',
   '11111111-1111-4111-8111-111111111111', 'owner', now() - interval '1 day'),
  ('b1000000-0000-4000-8000-000000000001',
   '22222222-2222-4222-8222-222222222222', 'owner', now() - interval '1 day');

insert into public.cards (id, space_id, type, title, body, created_by)
values
  ('c1000000-0000-4000-8000-000000000001', 'a1000000-0000-4000-8000-000000000001',
   'list', 'Lista E1 Normal', null, '11111111-1111-4111-8111-111111111111'),
  ('c1000000-0000-4000-8000-000000000002', 'a1000000-0000-4000-8000-000000000001',
   'list', 'Lista E1 Vazia', null, '11111111-1111-4111-8111-111111111111'),
  ('c1000000-0000-4000-8000-000000000003', 'a1000000-0000-4000-8000-000000000001',
   'list', 'Lista E1 Outro Cartão', null, '11111111-1111-4111-8111-111111111111'),
  ('c1000000-0000-4000-8000-000000000004', 'a1000000-0000-4000-8000-000000000001',
   'text', 'Cartão Texto E1', 'corpo texto', '11111111-1111-4111-8111-111111111111');

insert into public.card_list_items (id, card_id, space_id, text, position)
values
  ('d1000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001',
   'a1000000-0000-4000-8000-000000000001', 'Item A', 0),
  ('d1000000-0000-4000-8000-000000000002', 'c1000000-0000-4000-8000-000000000001',
   'a1000000-0000-4000-8000-000000000001', 'Item B', 1),
  ('d1000000-0000-4000-8000-000000000003', 'c1000000-0000-4000-8000-000000000001',
   'a1000000-0000-4000-8000-000000000001', 'Item C', 2),
  ('d1000000-0000-4000-8000-000000000010', 'c1000000-0000-4000-8000-000000000003',
   'a1000000-0000-4000-8000-000000000001', 'Item Outro Cartão', 0);

-- -----------------------------------------------------------------------------
-- P0: Remoção de public.reorder_list_items, privilégios e owner
-- -----------------------------------------------------------------------------

select tests_e1.expect_count(
  $q$ select count(*) from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'reorder_list_items' $q$,
  0, 'P0a public.reorder_list_items foi removida');

select tests_e1.expect_true(
  not pg_catalog.has_function_privilege(
    'anon', 'private.apply_list_reorder(uuid, uuid, uuid[], uuid)', 'execute')
  and not pg_catalog.has_function_privilege(
    'authenticated', 'private.apply_list_reorder(uuid, uuid, uuid[], uuid)', 'execute')
  and not pg_catalog.has_function_privilege(
    'service_role', 'private.apply_list_reorder(uuid, uuid, uuid[], uuid)', 'execute'),
  'P0b has_function_privilege: anon, authenticated e service_role não executam private.apply_list_reorder');

select tests_e1.expect_true(
  (select count(*) = 1
          and bool_and(p.prosecdef)
          and bool_and(p.proconfig::text like '%search_path=%')
          and bool_and(p.proowner = (select up.proowner
                                     from pg_catalog.pg_proc up
                                     join pg_catalog.pg_namespace un on un.oid = up.pronamespace
                                     where un.nspname = 'public'
                                       and up.proname = 'upload_crud_transaction'
                                     limit 1))
          and bool_and(p.proowner = (select c.relowner
                                     from pg_catalog.pg_class c
                                     where c.oid = 'public.card_list_items'::regclass))
   from pg_catalog.pg_proc p
   join pg_catalog.pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'private' and p.proname = 'apply_list_reorder'),
  'P0c private.apply_list_reorder é SECURITY DEFINER, search_path fixo e mesmo owner de upload_crud_transaction e card_list_items');

-- Chamada direta como anon / authenticated / service_role falha com 42501.
set local role anon;
select tests_e1.expect_error(
  $s$ select private.apply_list_reorder(
        '11111111-1111-4111-8111-111111111111',
        'c1000000-0000-4000-8000-000000000001',
        array['d1000000-0000-4000-8000-000000000001']::uuid[]) $s$,
  '42501', null, 'P0d anon não pode chamar private.apply_list_reorder diretamente');

set local role authenticated;
select tests_e1.expect_error(
  $s$ select private.apply_list_reorder(
        '11111111-1111-4111-8111-111111111111',
        'c1000000-0000-4000-8000-000000000001',
        array['d1000000-0000-4000-8000-000000000001']::uuid[]) $s$,
  '42501', null, 'P0e authenticated não pode chamar private.apply_list_reorder diretamente');

set local role service_role;
select tests_e1.expect_error(
  $s$ select private.apply_list_reorder(
        '11111111-1111-4111-8111-111111111111',
        'c1000000-0000-4000-8000-000000000001',
        array['d1000000-0000-4000-8000-000000000001']::uuid[]) $s$,
  '42501', null, 'P0f service_role não pode chamar private.apply_list_reorder diretamente');
reset role;

-- -----------------------------------------------------------------------------
-- Testes obrigatórios 1 a 6 e regras de domínio
-- -----------------------------------------------------------------------------

-- 1) Reordenação normal (permutação cíclica 0->1, 1->2, 2->0 -> [C, A, B]).
select tests_e1.expect_true(
  private.apply_list_reorder(
    '11111111-1111-4111-8111-111111111111',
    'c1000000-0000-4000-8000-000000000001',
    array[
      'd1000000-0000-4000-8000-000000000003',
      'd1000000-0000-4000-8000-000000000001',
      'd1000000-0000-4000-8000-000000000002'
    ]::uuid[],
    'a1000000-0000-4000-8000-000000000001'
  ) = 3,
  'T01a reordenação normal aplica 3 itens com permutação cíclica');

select tests_e1.expect_count(
  $q$ select count(*) from public.card_list_items
      where card_id = 'c1000000-0000-4000-8000-000000000001'
        and ((id = 'd1000000-0000-4000-8000-000000000003' and position = 0)
          or (id = 'd1000000-0000-4000-8000-000000000001' and position = 1)
          or (id = 'd1000000-0000-4000-8000-000000000002' and position = 2)) $q$,
  3, 'T01b posições finais sequenciais começando em 0');

select tests_e1.expect_count(
  $q$ select count(*) from public.mutation_receipts $q$,
  0, 'T01c função interna não cria recibo próprio');

-- 2) Reordenação de lista vazia.
select tests_e1.expect_true(
  private.apply_list_reorder(
    '11111111-1111-4111-8111-111111111111',
    'c1000000-0000-4000-8000-000000000002',
    array[]::uuid[],
    'a1000000-0000-4000-8000-000000000001'
  ) = 0,
  'T02 reordenação de lista vazia aceita array vazio e retorna 0');

-- 3) Lista com IDs duplicados.
select tests_e1.expect_error(
  $s$ select private.apply_list_reorder(
        '11111111-1111-4111-8111-111111111111',
        'c1000000-0000-4000-8000-000000000001',
        array[
          'd1000000-0000-4000-8000-000000000003',
          'd1000000-0000-4000-8000-000000000003',
          'd1000000-0000-4000-8000-000000000001'
        ]::uuid[]) $s$,
  '22023', 'INVALID_REORDER', 'T03 lista com IDs duplicados rejeitada');

-- 4) IDs pertencentes a outro cartão.
select tests_e1.expect_error(
  $s$ select private.apply_list_reorder(
        '11111111-1111-4111-8111-111111111111',
        'c1000000-0000-4000-8000-000000000001',
        array[
          'd1000000-0000-4000-8000-000000000003',
          'd1000000-0000-4000-8000-000000000001',
          'd1000000-0000-4000-8000-000000000010'
        ]::uuid[]) $s$,
  '22023', 'INVALID_REORDER', 'T04 ID pertencente a outro cartão rejeitado');

-- 5) IDs inexistentes.
select tests_e1.expect_error(
  $s$ select private.apply_list_reorder(
        '11111111-1111-4111-8111-111111111111',
        'c1000000-0000-4000-8000-000000000001',
        array[
          'd1000000-0000-4000-8000-000000000003',
          'd1000000-0000-4000-8000-000000000001',
          'd1000000-0000-4000-8000-00000000ffff'
        ]::uuid[]) $s$,
  '22023', 'INVALID_REORDER', 'T05 ID inexistente rejeitado');

-- 6) Lista incompleta.
select tests_e1.expect_error(
  $s$ select private.apply_list_reorder(
        '11111111-1111-4111-8111-111111111111',
        'c1000000-0000-4000-8000-000000000001',
        array[
          'd1000000-0000-4000-8000-000000000003',
          'd1000000-0000-4000-8000-000000000001'
        ]::uuid[]) $s$,
  '22023', 'INVALID_REORDER', 'T06 lista incompleta rejeitada');

-- Extras de domínio/autorização: tipo não-list, não-membro, espaço divergente.
select tests_e1.expect_error(
  $s$ select private.apply_list_reorder(
        '11111111-1111-4111-8111-111111111111',
        'c1000000-0000-4000-8000-000000000004',
        array[]::uuid[]) $s$,
  'P0001', 'CARD_TYPE_MISMATCH', 'T06b cartão type text rejeitado com CARD_TYPE_MISMATCH');

select tests_e1.expect_error(
  $s$ select private.apply_list_reorder(
        '22222222-2222-4222-8222-222222222222',
        'c1000000-0000-4000-8000-000000000001',
        array[
          'd1000000-0000-4000-8000-000000000003',
          'd1000000-0000-4000-8000-000000000001',
          'd1000000-0000-4000-8000-000000000002'
        ]::uuid[]) $s$,
  '42501', 'NOT_MEMBER', 'T06c não membro rejeitado');

select tests_e1.expect_error(
  $s$ select private.apply_list_reorder(
        '11111111-1111-4111-8111-111111111111',
        'c1000000-0000-4000-8000-000000000001',
        array[
          'd1000000-0000-4000-8000-000000000003',
          'd1000000-0000-4000-8000-000000000001',
          'd1000000-0000-4000-8000-000000000002'
        ]::uuid[],
        'b1000000-0000-4000-8000-000000000001') $s$,
  '42501', 'NOT_MEMBER', 'T06d espaço esperado divergente rejeitado');

-- Posições permanecem intactas após todas as rejeições.
select tests_e1.expect_count(
  $q$ select count(*) from public.card_list_items
      where card_id = 'c1000000-0000-4000-8000-000000000001'
        and ((id = 'd1000000-0000-4000-8000-000000000003' and position = 0)
          or (id = 'd1000000-0000-4000-8000-000000000001' and position = 1)
          or (id = 'd1000000-0000-4000-8000-000000000002' and position = 2)) $q$,
  3, 'T06e posições intactas após rejeições');

-- -----------------------------------------------------------------------------
-- Testes obrigatórios 8, 9, 10 e 11 + confirmação service_role -> SECURITY DEFINER
-- -----------------------------------------------------------------------------

-- 9 + 10 + 11: Recibo externo criado ANTES da chamada à função interna na
-- mesma transação, simulando o fluxo de upload_crud_transaction executada
-- por service_role.
set local role service_role;

select tests_e1.expect_true(
  (tests_e1.simulate_external_reorder_tx(
    '11111111-1111-4111-8111-111111111111',
    'e1000000-0000-4000-8000-000000000001',
    'c1000000-0000-4000-8000-000000000001',
    array[
      'd1000000-0000-4000-8000-000000000002',
      'd1000000-0000-4000-8000-000000000003',
      'd1000000-0000-4000-8000-000000000001'
    ]::uuid[],
    'a1000000-0000-4000-8000-000000000001'
  ) ->> 'alreadyProcessed')::boolean = false,
  'T09 service_role -> SECURITY DEFINER (mesmo owner) cria recibo externo antes e aplica reordenação');

reset role;

select tests_e1.expect_count(
  $q$ select count(*) from public.card_list_items
      where card_id = 'c1000000-0000-4000-8000-000000000001'
        and ((id = 'd1000000-0000-4000-8000-000000000002' and position = 0)
          or (id = 'd1000000-0000-4000-8000-000000000003' and position = 1)
          or (id = 'd1000000-0000-4000-8000-000000000001' and position = 2)) $q$,
  3, 'T10 reordenação efetivamente ocorreu apesar de o recibo externo já existir antes da chamada');

select tests_e1.expect_count(
  $q$ select count(*) from public.mutation_receipts
      where actor_id = '11111111-1111-4111-8111-111111111111'
        and operation_id = 'e1000000-0000-4000-8000-000000000001'
        and result = 'applied' $q$,
  1, 'T11 existe exatamente um recibo para a operação');

-- 8) Retry da mesma operação (após mudança posterior na ordem, replay não reaplica).
select private.apply_list_reorder(
  '11111111-1111-4111-8111-111111111111',
  'c1000000-0000-4000-8000-000000000001',
  array[
    'd1000000-0000-4000-8000-000000000001',
    'd1000000-0000-4000-8000-000000000002',
    'd1000000-0000-4000-8000-000000000003'
  ]::uuid[]);

set local role service_role;
select tests_e1.expect_true(
  (tests_e1.simulate_external_reorder_tx(
    '11111111-1111-4111-8111-111111111111',
    'e1000000-0000-4000-8000-000000000001',
    'c1000000-0000-4000-8000-000000000001',
    array[
      'd1000000-0000-4000-8000-000000000002',
      'd1000000-0000-4000-8000-000000000003',
      'd1000000-0000-4000-8000-000000000001'
    ]::uuid[],
    'a1000000-0000-4000-8000-000000000001'
  ) ->> 'alreadyProcessed')::boolean = true,
  'T08a retry da mesma operação retorna alreadyProcessed=true');
reset role;

select tests_e1.expect_count(
  $q$ select count(*) from public.card_list_items
      where card_id = 'c1000000-0000-4000-8000-000000000001'
        and ((id = 'd1000000-0000-4000-8000-000000000001' and position = 0)
          or (id = 'd1000000-0000-4000-8000-000000000002' and position = 1)
          or (id = 'd1000000-0000-4000-8000-000000000003' and position = 2)) $q$,
  3, 'T08b retry não reaplicou a ordem antiga sobre o estado mais recente');

select tests_e1.expect_count(
  $q$ select count(*) from public.mutation_receipts
      where actor_id = '11111111-1111-4111-8111-111111111111'
        and operation_id = 'e1000000-0000-4000-8000-000000000001' $q$,
  1, 'T08c retry mantém exatamente 1 recibo por operação');

-- Também valida chamada direta: recibo explícito na mesma transação seguido de
-- private.apply_list_reorder diretamente.
insert into public.mutation_receipts (actor_id, operation_id, result)
values ('11111111-1111-4111-8111-111111111111', 'e1000000-0000-4000-8000-000000000002', 'applied');

select tests_e1.expect_true(
  private.apply_list_reorder(
    '11111111-1111-4111-8111-111111111111',
    'c1000000-0000-4000-8000-000000000001',
    array[
      'd1000000-0000-4000-8000-000000000003',
      'd1000000-0000-4000-8000-000000000002',
      'd1000000-0000-4000-8000-000000000001'
    ]::uuid[]
  ) = 3,
  'T09b recibo externo pré-inserido diretamente na mesma transação permite execução de private.apply_list_reorder');

select tests_e1.expect_count(
  $q$ select count(*) from public.card_list_items
      where card_id = 'c1000000-0000-4000-8000-000000000001'
        and ((id = 'd1000000-0000-4000-8000-000000000003' and position = 0)
          or (id = 'd1000000-0000-4000-8000-000000000002' and position = 1)
          or (id = 'd1000000-0000-4000-8000-000000000001' and position = 2)) $q$,
  3, 'T10b posições atualizadas após recibo externo direto');

select tests_e1.expect_count(
  $q$ select count(*) from public.mutation_receipts
      where actor_id = '11111111-1111-4111-8111-111111111111'
        and operation_id = 'e1000000-0000-4000-8000-000000000002' $q$,
  1, 'T11b apenas 1 recibo mantido na operação direta');

select 'PASSOU: T_FIM_ETAPA1 suíte sequencial concluída' as resultado;

rollback;
