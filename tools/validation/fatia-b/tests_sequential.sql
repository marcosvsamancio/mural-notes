-- =============================================================================
-- Fatia B (Entrega 1) — Testes sequenciais (PostgreSQL descartável local).
-- Roda em uma única transação e termina com ROLLBACK: não deixa dados.
-- =============================================================================
\set ON_ERROR_STOP on

begin;

create schema tests_b;

create or replace function tests_b.as_user(target_user uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $function$
begin
  perform pg_catalog.set_config(
    'request.jwt.claims',
    pg_catalog.json_build_object('sub', target_user::text, 'role', 'authenticated')::text,
    true);
  perform pg_catalog.set_config('request.jwt.claim.sub', target_user::text, true);
  perform pg_catalog.set_config('request.jwt.claim.role', 'authenticated', true);
end;
$function$;

create or replace function tests_b.as_authenticated_without_sub()
returns void
language plpgsql
security invoker
set search_path = ''
as $function$
begin
  perform pg_catalog.set_config(
    'request.jwt.claims',
    pg_catalog.json_build_object('role', 'authenticated')::text,
    true);
  perform pg_catalog.set_config('request.jwt.claim.role', 'authenticated', true);
  perform pg_catalog.set_config('request.jwt.claim.sub', '', true);
end;
$function$;

create or replace function tests_b.expect_error(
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

create or replace function tests_b.expect_count(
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

create or replace function tests_b.expect_true(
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

revoke all on schema tests_b from public;
grant usage on schema tests_b to anon, authenticated;
grant execute on function tests_b.as_user(uuid) to authenticated;
grant execute on function tests_b.as_authenticated_without_sub() to authenticated;
grant execute on function tests_b.expect_error(text, text, text, text) to anon, authenticated;
grant execute on function tests_b.expect_count(text, bigint, text) to anon, authenticated;
grant execute on function tests_b.expect_true(boolean, text) to anon, authenticated;

-- -----------------------------------------------------------------------------
-- Fixtures (como owner/backend; não passam por RLS)
-- -----------------------------------------------------------------------------

insert into auth.users (id, instance_id, aud, role, email, encrypted_password,
                        email_confirmed_at, created_at, updated_at)
values
  ('a1000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'fatia-b-a@example.invalid', '', now(), now(), now()),
  ('b1000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'fatia-b-b@example.invalid', '', now(), now(), now()),
  ('c1000000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000',
   'authenticated', 'authenticated', 'fatia-b-c@example.invalid', '', now(), now(), now());

insert into public.spaces (id, name, created_by, timezone)
values
  ('a2000000-0000-4000-8000-000000000001', 'Espaço FB A',
   'a1000000-0000-4000-8000-000000000001', 'America/Sao_Paulo'),
  ('b2000000-0000-4000-8000-000000000001', 'Espaço FB B',
   'b1000000-0000-4000-8000-000000000001', 'America/Sao_Paulo'),
  ('c2000000-0000-4000-8000-000000000001', 'Espaço FB C',
   'c1000000-0000-4000-8000-000000000001', 'America/Sao_Paulo');

insert into public.space_members (space_id, user_id, role, joined_at)
values
  ('a2000000-0000-4000-8000-000000000001',
   'a1000000-0000-4000-8000-000000000001', 'owner', now() - interval '1 day'),
  ('b2000000-0000-4000-8000-000000000001',
   'b1000000-0000-4000-8000-000000000001', 'owner', now() - interval '1 day'),
  ('c2000000-0000-4000-8000-000000000001',
   'c1000000-0000-4000-8000-000000000001', 'owner', now() - interval '1 day');

insert into public.cards (id, space_id, type, title, body, created_by)
values
  ('a3000000-0000-4000-8000-000000000001', 'a2000000-0000-4000-8000-000000000001',
   'list', 'Lista A', null, 'a1000000-0000-4000-8000-000000000001'),
  ('a3000000-0000-4000-8000-000000000002', 'a2000000-0000-4000-8000-000000000001',
   'text', 'Texto A', 'conteúdo', 'a1000000-0000-4000-8000-000000000001'),
  ('a3000000-0000-4000-8000-000000000003', 'a2000000-0000-4000-8000-000000000001',
   'list', 'Lista A2', null, 'a1000000-0000-4000-8000-000000000001'),
  ('a3000000-0000-4000-8000-000000000004', 'a2000000-0000-4000-8000-000000000001',
   'list', 'Lista Reorder', null, 'a1000000-0000-4000-8000-000000000001'),
  ('a3000000-0000-4000-8000-000000000005', 'a2000000-0000-4000-8000-000000000001',
   'list', 'Lista Idem', null, 'a1000000-0000-4000-8000-000000000001'),
  ('a3000000-0000-4000-8000-000000000006', 'a2000000-0000-4000-8000-000000000001',
   'list', 'Lista Defer', null, 'a1000000-0000-4000-8000-000000000001'),
  ('a3000000-0000-4000-8000-000000000007', 'a2000000-0000-4000-8000-000000000001',
   'list', 'Lista Vazia', null, 'a1000000-0000-4000-8000-000000000001'),
  ('b3000000-0000-4000-8000-000000000001', 'b2000000-0000-4000-8000-000000000001',
   'list', 'Lista B', null, 'b1000000-0000-4000-8000-000000000001');

insert into public.card_list_items (id, card_id, space_id, text, position)
values
  ('a4000000-0000-4000-8000-000000000001', 'a3000000-0000-4000-8000-000000000001',
   'a2000000-0000-4000-8000-000000000001', 'Item 1', 0),
  ('a4000000-0000-4000-8000-000000000002', 'a3000000-0000-4000-8000-000000000001',
   'a2000000-0000-4000-8000-000000000001', 'Item 2', 1),
  ('a4000000-0000-4000-8000-000000000003', 'a3000000-0000-4000-8000-000000000001',
   'a2000000-0000-4000-8000-000000000001', 'Item 3', 2),
  ('a4000000-0000-4000-8000-000000000010', 'a3000000-0000-4000-8000-000000000003',
   'a2000000-0000-4000-8000-000000000001', 'Item A2', 0),
  ('a4000000-0000-4000-8000-000000000004', 'a3000000-0000-4000-8000-000000000004',
   'a2000000-0000-4000-8000-000000000001', 'R1', 0),
  ('a4000000-0000-4000-8000-000000000005', 'a3000000-0000-4000-8000-000000000004',
   'a2000000-0000-4000-8000-000000000001', 'R2', 1),
  ('a4000000-0000-4000-8000-000000000006', 'a3000000-0000-4000-8000-000000000004',
   'a2000000-0000-4000-8000-000000000001', 'R3', 2),
  ('a4000000-0000-4000-8000-000000000007', 'a3000000-0000-4000-8000-000000000005',
   'a2000000-0000-4000-8000-000000000001', 'Idem 1', 0),
  ('a4000000-0000-4000-8000-000000000008', 'a3000000-0000-4000-8000-000000000005',
   'a2000000-0000-4000-8000-000000000001', 'Idem 2', 1),
  ('a4000000-0000-4000-8000-000000000009', 'a3000000-0000-4000-8000-000000000006',
   'a2000000-0000-4000-8000-000000000001', 'Def 1', 0),
  ('a4000000-0000-4000-8000-000000000011', 'a3000000-0000-4000-8000-000000000006',
   'a2000000-0000-4000-8000-000000000001', 'Def 2', 1),
  ('a4000000-0000-4000-8000-000000000012', 'a3000000-0000-4000-8000-000000000006',
   'a2000000-0000-4000-8000-000000000001', 'Def 3', 2),
  ('b4000000-0000-4000-8000-000000000001', 'b3000000-0000-4000-8000-000000000001',
   'b2000000-0000-4000-8000-000000000001', 'Item B', 0);

-- 1) Criação válida: posição do cliente é ignorada; default false; timestamps.
insert into public.card_list_items (id, card_id, space_id, text, position)
values ('a4000000-0000-4000-8000-000000000020',
        'a3000000-0000-4000-8000-000000000001',
        'a2000000-0000-4000-8000-000000000001',
        'Item 4', 99);

select tests_b.expect_count(
  $q$ select count(*) from public.card_list_items
      where id = 'a4000000-0000-4000-8000-000000000020'
        and position = 3
        and is_checked = false
        and created_at is not null
        and updated_at is not null $q$,
  1,
  'T01a criação válida atribui MAX+1 ignorando position 99 do cliente e default false'
);

insert into public.card_list_items (id, card_id, space_id, text, position)
values ('a4000000-0000-4000-8000-000000000021',
        'a3000000-0000-4000-8000-000000000007',
        'a2000000-0000-4000-8000-000000000001',
        'Primeiro da vazia', -5);

select tests_b.expect_count(
  $q$ select count(*) from public.card_list_items
      where id = 'a4000000-0000-4000-8000-000000000021'
        and position = 0 $q$,
  1,
  'T01b posição inicial em cartão vazio vira 0 (position -5 do cliente ignorada)'
);

select tests_b.expect_count(
  $q$ select count(*) from information_schema.columns
      where table_schema = 'public' and table_name = 'card_list_items'
        and column_name = 'id' and column_default is null $q$,
  1,
  'T01c PK id uuid sem default (identidade gerada pelo cliente)'
);

-- 2) Texto vazio / espaços / >2000 / limite exato.
select tests_b.expect_error(
  $s$ insert into public.card_list_items (id, card_id, space_id, text)
      values ('a4000000-0000-4000-8000-000000000022',
              'a3000000-0000-4000-8000-000000000007',
              'a2000000-0000-4000-8000-000000000001', '') $s$,
  '23514', null, 'T02a texto vazio rejeitado');

select tests_b.expect_error(
  $s$ insert into public.card_list_items (id, card_id, space_id, text)
      values ('a4000000-0000-4000-8000-000000000023',
              'a3000000-0000-4000-8000-000000000007',
              'a2000000-0000-4000-8000-000000000001', '   ') $s$,
  '23514', null, 'T02b texto só com espaços rejeitado');

select tests_b.expect_error(
  $s$ insert into public.card_list_items (id, card_id, space_id, text)
      values ('a4000000-0000-4000-8000-000000000024',
              'a3000000-0000-4000-8000-000000000007',
              'a2000000-0000-4000-8000-000000000001', repeat('a', 2001)) $s$,
  '23514', null, 'T02c texto com 2001 caracteres rejeitado');

insert into public.card_list_items (id, card_id, space_id, text)
values ('a4000000-0000-4000-8000-000000000025',
        'a3000000-0000-4000-8000-000000000007',
        'a2000000-0000-4000-8000-000000000001', repeat('a', 2000));

select tests_b.expect_count(
  $q$ select count(*) from public.card_list_items
      where id = 'a4000000-0000-4000-8000-000000000025'
        and char_length(text) = 2000 $q$,
  1,
  'T02d texto com exatamente 2000 caracteres aceito'
);

-- 3) Position negativa no armazenamento (constraint CHECK) rejeitada.
select tests_b.expect_error(
  $s$ update public.card_list_items set position = -1
      where id = 'a4000000-0000-4000-8000-000000000001' $s$,
  '23514', null, 'T03a position negativa rejeitada pelo CHECK');

-- 4) Integridade da FK composta + cascata do cartão.
select tests_b.expect_error(
  $s$ insert into public.card_list_items (id, card_id, space_id, text)
      values ('a4000000-0000-4000-8000-000000000026',
              'a3000000-0000-4000-8000-000000000001',
              'b2000000-0000-4000-8000-000000000001', 'Espaço divergente') $s$,
  '23503', null, 'T04a FK composta rejeita card de um espaço com space_id de outro');

select tests_b.expect_error(
  $s$ insert into public.card_list_items (id, card_id, space_id, text)
      values ('a4000000-0000-4000-8000-000000000027',
              'a3000000-0000-4000-8000-00000000ffff',
              'a2000000-0000-4000-8000-000000000001', 'Cartão inexistente') $s$,
  '23503', null, 'T04b FK composta rejeita cartão inexistente');

insert into public.cards (id, space_id, type, title, body, created_by)
values ('a3000000-0000-4000-8000-0000000000aa',
        'a2000000-0000-4000-8000-000000000001', 'list', 'Cascata', null,
        'a1000000-0000-4000-8000-000000000001');
insert into public.card_list_items (id, card_id, space_id, text)
values ('a4000000-0000-4000-8000-000000000028',
        'a3000000-0000-4000-8000-0000000000aa',
        'a2000000-0000-4000-8000-000000000001', 'Item cascata');
delete from public.cards where id = 'a3000000-0000-4000-8000-0000000000aa';
select tests_b.expect_count(
  $q$ select count(*) from public.card_list_items
      where id = 'a4000000-0000-4000-8000-000000000028' $q$,
  0, 'T04c ON DELETE CASCADE remove itens ao excluir o cartão');

-- 5) Pai precisa ser type='list'.
select tests_b.expect_error(
  $s$ insert into public.card_list_items (id, card_id, space_id, text)
      values ('a4000000-0000-4000-8000-000000000029',
              'a3000000-0000-4000-8000-000000000002',
              'a2000000-0000-4000-8000-000000000001', 'Pai texto') $s$,
  'P0001', 'CARD_TYPE_MISMATCH', 'T05 item em cartão type text rejeitado (CARD_TYPE_MISMATCH)');

-- 6) Imutabilidade de id/card_id/space_id/created_at.
select tests_b.expect_error(
  $s$ update public.card_list_items
      set id = 'a4000000-0000-4000-8000-0000000000ff'
      where id = 'a4000000-0000-4000-8000-000000000001' $s$,
  'P0001', null, 'T06a id imutável');
select tests_b.expect_error(
  $s$ update public.card_list_items
      set card_id = 'a3000000-0000-4000-8000-000000000003'
      where id = 'a4000000-0000-4000-8000-000000000001' $s$,
  'P0001', null, 'T06b card_id imutável');
select tests_b.expect_error(
  $s$ update public.card_list_items
      set space_id = 'b2000000-0000-4000-8000-000000000001'
      where id = 'a4000000-0000-4000-8000-000000000001' $s$,
  'P0001', null, 'T06c space_id imutável');
select tests_b.expect_error(
  $s$ update public.card_list_items
      set created_at = '2000-01-01T00:00:00Z'
      where id = 'a4000000-0000-4000-8000-000000000001' $s$,
  'P0001', null, 'T06d created_at imutável');

select tests_b.expect_count(
  $q$ select count(*) from public.card_list_items
      where id = 'a4000000-0000-4000-8000-000000000001'
        and card_id = 'a3000000-0000-4000-8000-000000000001'
        and space_id = 'a2000000-0000-4000-8000-000000000001' $q$,
  1, 'T06e item preservado após tentativas de alteração de campos imutáveis');

-- 7) updated_at sempre pelo servidor.
update public.card_list_items
set text = 'Item 1 editado', updated_at = '1999-01-01T00:00:00Z'
where id = 'a4000000-0000-4000-8000-000000000001';

select tests_b.expect_true(
  (select updated_at = pg_catalog.now() and updated_at <> '1999-01-01T00:00:00Z'::timestamptz
   from public.card_list_items
   where id = 'a4000000-0000-4000-8000-000000000001'),
  'T07 updated_at sobrescrito pelo servidor no UPDATE');

-- 8) RLS: membro lê; não membro não lê.
set local role authenticated;
select tests_b.as_user('a1000000-0000-4000-8000-000000000001');
select tests_b.expect_count(
  $q$ select count(*) from public.card_list_items
      where space_id = 'a2000000-0000-4000-8000-000000000001' $q$,
  15, 'T08a membro A lê os itens do próprio espaço via RLS');
select tests_b.expect_count(
  $q$ select count(*) from public.card_list_items
      where space_id = 'b2000000-0000-4000-8000-000000000001' $q$,
  0, 'T08b membro A não lê itens de espaço alheio');

select tests_b.as_user('b1000000-0000-4000-8000-000000000001');
select tests_b.expect_count(
  $q$ select count(*) from public.card_list_items
      where space_id = 'a2000000-0000-4000-8000-000000000001' $q$,
  0, 'T08c não membro B não lê itens do espaço A');
select tests_b.expect_count(
  $q$ select count(*) from public.card_list_items
      where space_id = 'b2000000-0000-4000-8000-000000000001' $q$,
  1, 'T08d membro B lê o próprio item');

-- 9) Escrita direta do cliente negada.
select tests_b.as_user('a1000000-0000-4000-8000-000000000001');
select tests_b.expect_error(
  $s$ insert into public.card_list_items (id, card_id, space_id, text, position)
      values ('a4000000-0000-4000-8000-000000000030',
              'a3000000-0000-4000-8000-000000000007',
              'a2000000-0000-4000-8000-000000000001', 'Cliente', 0) $s$,
  '42501', null, 'T09a INSERT direto por authenticated negado');
select tests_b.expect_error(
  $s$ update public.card_list_items set text = 'Cliente'
      where id = 'a4000000-0000-4000-8000-000000000001' $s$,
  '42501', null, 'T09b UPDATE direto por authenticated negado');
select tests_b.expect_error(
  $s$ delete from public.card_list_items
      where id = 'a4000000-0000-4000-8000-000000000001' $s$,
  '42501', null, 'T09c DELETE direto por authenticated negado');

-- 10) Privilégios mínimos (verificados como owner).
reset role;

select tests_b.expect_true(
  pg_catalog.has_table_privilege('authenticated', 'public.card_list_items', 'select')
  and not pg_catalog.has_table_privilege('authenticated', 'public.card_list_items', 'insert')
  and not pg_catalog.has_table_privilege('authenticated', 'public.card_list_items', 'update')
  and not pg_catalog.has_table_privilege('authenticated', 'public.card_list_items', 'delete')
  and not pg_catalog.has_table_privilege('authenticated', 'public.card_list_items', 'truncate'),
  'T10a authenticated tem somente SELECT em card_list_items');

select tests_b.expect_true(
  not pg_catalog.has_table_privilege('anon', 'public.card_list_items', 'select')
  and not pg_catalog.has_table_privilege('anon', 'public.card_list_items', 'insert')
  and not pg_catalog.has_table_privilege('anon', 'public.card_list_items', 'update')
  and not pg_catalog.has_table_privilege('anon', 'public.card_list_items', 'delete')
  and not pg_catalog.has_table_privilege('anon', 'public.card_list_items', 'truncate'),
  'T10b anon não tem privilégio algum em card_list_items');

select tests_b.expect_true(
  (select c.relrowsecurity and not c.relforcerowsecurity
   from pg_catalog.pg_class c where c.oid = 'public.card_list_items'::regclass),
  'T10c RLS habilitada e sem FORCE RLS em card_list_items');

select tests_b.expect_count(
  $q$ select count(*) from pg_catalog.pg_policies
      where schemaname = 'public' and tablename = 'card_list_items'
        and cmd = 'SELECT' and roles @> array['authenticated']::name[] $q$,
  1, 'T10d exatamente uma política SELECT para authenticated');

select tests_b.expect_count(
  $q$ select count(*) from pg_catalog.pg_policies
      where schemaname = 'public' and tablename = 'card_list_items'
        and cmd in ('INSERT', 'UPDATE', 'DELETE') $q$,
  0, 'T10e nenhuma política de escrita direta em card_list_items');

select tests_b.expect_true(
  not pg_catalog.has_function_privilege(
    'authenticated', 'private.card_list_items_before_insert()', 'execute')
  and not pg_catalog.has_function_privilege(
    'authenticated', 'private.card_list_items_guard_parent_update()', 'execute')
  and not pg_catalog.has_function_privilege(
    'anon', 'private.card_list_items_before_insert()', 'execute'),
  'T10f funções de trigger sem EXECUTE para roles do cliente');

select tests_b.expect_true(
  pg_catalog.has_function_privilege(
    'authenticated', 'public.reorder_list_items(uuid, uuid[], uuid)', 'execute')
  and not pg_catalog.has_function_privilege(
    'anon', 'public.reorder_list_items(uuid, uuid[], uuid)', 'execute'),
  'T10g reorder_list_items executável apenas por authenticated');

select tests_b.expect_count(
  $q$ select count(*) from pg_catalog.pg_proc p
      join pg_catalog.pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'reorder_list_items'
        and p.prosecdef
        and p.proconfig::text like '%search_path=%'
        and p.proowner = (select c.relowner from pg_catalog.pg_class c
                          where c.oid = 'public.card_list_items'::regclass) $q$,
  1, 'T10h reorder_list_items SECURITY DEFINER, search_path fixo e owner alinhado');

set local role anon;
select tests_b.expect_error(
  $s$ select count(*) from public.card_list_items $s$,
  '42501', null, 'T10i anon não lê card_list_items');
select tests_b.expect_error(
  $s$ select public.reorder_list_items(
        'a3000000-0000-4000-8000-000000000004',
        array['a4000000-0000-4000-8000-000000000004']::uuid[],
        'a5000000-0000-4000-8000-000000000001') $s$,
  '42501', null, 'T10j anon não executa reorder_list_items');
reset role;

-- 11) Permutação cíclica com UNIQUE DEFERRABLE INITIALLY DEFERRED.
select tests_b.expect_true(
  (select condeferrable and condeferred
   from pg_catalog.pg_constraint
   where conname = 'card_list_items_card_position_unique'
     and conrelid = 'public.card_list_items'::regclass),
  'T11a constraint UNIQUE(card_id, position) é DEFERRABLE INITIALLY DEFERRED');

-- Troca cíclica 0->1, 1->2, 2->0 em updates sucessivos: há colisão temporária
-- intermediária que só é aceita por causa do deferimento.
update public.card_list_items set position = 1
where id = 'a4000000-0000-4000-8000-000000000009';
update public.card_list_items set position = 2
where id = 'a4000000-0000-4000-8000-000000000011';
update public.card_list_items set position = 0
where id = 'a4000000-0000-4000-8000-000000000012';

set constraints card_list_items_card_position_unique immediate;
select tests_b.expect_count(
  $q$ select count(*) from public.card_list_items
      where card_id = 'a3000000-0000-4000-8000-000000000006'
        and ((id = 'a4000000-0000-4000-8000-000000000009' and position = 1)
          or (id = 'a4000000-0000-4000-8000-000000000011' and position = 2)
          or (id = 'a4000000-0000-4000-8000-000000000012' and position = 0)) $q$,
  3, 'T11b permutação cíclica completa aceita com constraint deferida');
set constraints card_list_items_card_position_unique deferred;

-- 12) Rejeições da RPC: duplicados, ausentes, extras, outro cartão, não membro.
set local role authenticated;
select tests_b.as_user('a1000000-0000-4000-8000-000000000001');

select tests_b.expect_error(
  $s$ select public.reorder_list_items(
        'a3000000-0000-4000-8000-000000000004',
        array['a4000000-0000-4000-8000-000000000004',
              'a4000000-0000-4000-8000-000000000004',
              'a4000000-0000-4000-8000-000000000005']::uuid[],
        'a5000000-0000-4000-8000-000000000010') $s$,
  '22023', 'INVALID_REORDER', 'T12a IDs duplicados rejeitados');
select tests_b.expect_error(
  $s$ select public.reorder_list_items(
        'a3000000-0000-4000-8000-000000000004',
        array['a4000000-0000-4000-8000-000000000004',
              'a4000000-0000-4000-8000-000000000005']::uuid[],
        'a5000000-0000-4000-8000-000000000011') $s$,
  '22023', 'INVALID_REORDER', 'T12b ID ausente rejeitado');
select tests_b.expect_error(
  $s$ select public.reorder_list_items(
        'a3000000-0000-4000-8000-000000000004',
        array['a4000000-0000-4000-8000-000000000004',
              'a4000000-0000-4000-8000-000000000005',
              'a4000000-0000-4000-8000-000000000006',
              'a4000000-0000-4000-8000-0000000000ff']::uuid[],
        'a5000000-0000-4000-8000-000000000012') $s$,
  '22023', 'INVALID_REORDER', 'T12c ID extra rejeitado');
select tests_b.expect_error(
  $s$ select public.reorder_list_items(
        'a3000000-0000-4000-8000-000000000004',
        array['a4000000-0000-4000-8000-000000000004',
              'a4000000-0000-4000-8000-000000000005',
              'a4000000-0000-4000-8000-000000000010']::uuid[],
        'a5000000-0000-4000-8000-000000000013') $s$,
  '22023', 'INVALID_REORDER', 'T12d ID pertencente a outro cartão rejeitado');
select tests_b.expect_error(
  $s$ select public.reorder_list_items(
        'a3000000-0000-4000-8000-000000000002',
        array[]::uuid[],
        'a5000000-0000-4000-8000-000000000014') $s$,
  'P0001', 'CARD_TYPE_MISMATCH', 'T12e reorder em cartão que não é list rejeitado');

reset role;
select tests_b.expect_count(
  $q$ select count(*) from public.mutation_receipts
      where operation_id in (
        'a5000000-0000-4000-8000-000000000010',
        'a5000000-0000-4000-8000-000000000011',
        'a5000000-0000-4000-8000-000000000012',
        'a5000000-0000-4000-8000-000000000013',
        'a5000000-0000-4000-8000-000000000014') $q$,
  0, 'T12f rejeições não deixam recibo');
set local role authenticated;
select tests_b.as_user('a1000000-0000-4000-8000-000000000001');

select tests_b.as_user('b1000000-0000-4000-8000-000000000001');
select tests_b.expect_error(
  $s$ select public.reorder_list_items(
        'a3000000-0000-4000-8000-000000000004',
        array['a4000000-0000-4000-8000-000000000004',
              'a4000000-0000-4000-8000-000000000005',
              'a4000000-0000-4000-8000-000000000006']::uuid[],
        'a5000000-0000-4000-8000-000000000015') $s$,
  '42501', 'NOT_MEMBER', 'T12g não membro não reordena');

select tests_b.as_authenticated_without_sub();
select tests_b.expect_error(
  $s$ select public.reorder_list_items(
        'a3000000-0000-4000-8000-000000000004',
        array['a4000000-0000-4000-8000-000000000004',
              'a4000000-0000-4000-8000-000000000005',
              'a4000000-0000-4000-8000-000000000006']::uuid[],
        'a5000000-0000-4000-8000-000000000016') $s$,
  '42501', 'NOT_AUTHENTICATED', 'T12h chamada sem usuário autenticado rejeitada');

-- 13) Reordenação idempotente e reenvio.
select tests_b.as_user('a1000000-0000-4000-8000-000000000001');

select tests_b.expect_count(
  $q$ select count(*) from public.card_list_items
      where card_id = 'a3000000-0000-4000-8000-000000000004'
        and ((id = 'a4000000-0000-4000-8000-000000000004' and position = 0)
          or (id = 'a4000000-0000-4000-8000-000000000005' and position = 1)
          or (id = 'a4000000-0000-4000-8000-000000000006' and position = 2)) $q$,
  3, 'T12i posições intactas após todas as rejeições');

select public.reorder_list_items(
  'a3000000-0000-4000-8000-000000000004',
  array['a4000000-0000-4000-8000-000000000006',
        'a4000000-0000-4000-8000-000000000004',
        'a4000000-0000-4000-8000-000000000005']::uuid[],
  'a5000000-0000-4000-8000-000000000020') as first_reorder;

select tests_b.expect_true(
  (public.reorder_list_items(
     'a3000000-0000-4000-8000-000000000004',
     array['a4000000-0000-4000-8000-000000000006',
           'a4000000-0000-4000-8000-000000000004',
           'a4000000-0000-4000-8000-000000000005']::uuid[],
     'a5000000-0000-4000-8000-000000000020')
   ->> 'alreadyProcessed')::boolean = true,
  'T13a reenvio da mesma operação retorna alreadyProcessed=true');

select tests_b.expect_count(
  $q$ select count(*) from public.card_list_items
      where card_id = 'a3000000-0000-4000-8000-000000000004'
        and ((id = 'a4000000-0000-4000-8000-000000000006' and position = 0)
          or (id = 'a4000000-0000-4000-8000-000000000004' and position = 1)
          or (id = 'a4000000-0000-4000-8000-000000000005' and position = 2)) $q$,
  3, 'T13b primeira reordenação aplicou ordem completa 0..n-1');
reset role;
select tests_b.expect_count(
  $q$ select count(*) from public.mutation_receipts
      where actor_id = 'a1000000-0000-4000-8000-000000000001'
        and operation_id = 'a5000000-0000-4000-8000-000000000020'
        and result = 'applied' $q$,
  1, 'T13c recibo único em mutation_receipts para a operação de reordenação');

-- Replay após mudança do conjunto: primeiro aplica com 2 itens; depois
-- insere um terceiro item e reenvia a mesma operação (não reaplica nem
-- revalida a permutação).
set local role authenticated;
select tests_b.as_user('a1000000-0000-4000-8000-000000000001');
select public.reorder_list_items(
  'a3000000-0000-4000-8000-000000000005',
  array['a4000000-0000-4000-8000-000000000008',
        'a4000000-0000-4000-8000-000000000007']::uuid[],
  'a5000000-0000-4000-8000-000000000021');
reset role;
insert into public.card_list_items (id, card_id, space_id, text)
values ('a4000000-0000-4000-8000-000000000031',
        'a3000000-0000-4000-8000-000000000005',
        'a2000000-0000-4000-8000-000000000001', 'Idem 3');
set local role authenticated;
select tests_b.as_user('a1000000-0000-4000-8000-000000000001');
select tests_b.expect_true(
  (public.reorder_list_items(
     'a3000000-0000-4000-8000-000000000005',
     array['a4000000-0000-4000-8000-000000000008',
           'a4000000-0000-4000-8000-000000000007']::uuid[],
     'a5000000-0000-4000-8000-000000000021')
   ->> 'alreadyProcessed')::boolean = true,
  'T13d replay continua aceito mesmo após inserção posterior de item');
select tests_b.expect_count(
  $q$ select count(*) from public.card_list_items
      where card_id = 'a3000000-0000-4000-8000-000000000005'
        and ((id = 'a4000000-0000-4000-8000-000000000008' and position = 0)
          or (id = 'a4000000-0000-4000-8000-000000000007' and position = 1)
          or (id = 'a4000000-0000-4000-8000-000000000031' and position = 2)) $q$,
  3, 'T13e replay não reaplicou posições sobre o conjunto alterado');

-- Replay após revogação de membership: não vaza resultado.
reset role;
insert into public.spaces (id, name, created_by, timezone)
values ('c2000000-0000-4000-8000-000000000002', 'Espaço Revogado',
        'c1000000-0000-4000-8000-000000000001', 'America/Sao_Paulo');
insert into public.space_members (space_id, user_id, role)
values ('c2000000-0000-4000-8000-000000000002',
        'c1000000-0000-4000-8000-000000000001', 'owner'),
       ('c2000000-0000-4000-8000-000000000002',
        'a1000000-0000-4000-8000-000000000001', 'member');
insert into public.cards (id, space_id, type, title, body, created_by)
values ('c3000000-0000-4000-8000-000000000001',
        'c2000000-0000-4000-8000-000000000002', 'list', 'Lista Revogada', null,
        'c1000000-0000-4000-8000-000000000001');
insert into public.card_list_items (id, card_id, space_id, text)
values ('c4000000-0000-4000-8000-000000000001',
        'c3000000-0000-4000-8000-000000000001',
        'c2000000-0000-4000-8000-000000000002', 'Único');
insert into public.card_list_items (id, card_id, space_id, text)
values ('c4000000-0000-4000-8000-000000000002',
        'c3000000-0000-4000-8000-000000000001',
        'c2000000-0000-4000-8000-000000000002', 'Segundo');
set local role authenticated;
select tests_b.as_user('a1000000-0000-4000-8000-000000000001');
select public.reorder_list_items(
  'c3000000-0000-4000-8000-000000000001',
  array['c4000000-0000-4000-8000-000000000002',
        'c4000000-0000-4000-8000-000000000001']::uuid[],
  'a5000000-0000-4000-8000-000000000022');
reset role;
delete from public.space_members
where space_id = 'c2000000-0000-4000-8000-000000000002'
  and user_id = 'a1000000-0000-4000-8000-000000000001';
set local role authenticated;
select tests_b.as_user('a1000000-0000-4000-8000-000000000001');
select tests_b.expect_error(
  $s$ select public.reorder_list_items(
        'c3000000-0000-4000-8000-000000000001',
        array['c4000000-0000-4000-8000-000000000002',
              'c4000000-0000-4000-8000-000000000001']::uuid[],
        'a5000000-0000-4000-8000-000000000022') $s$,
  '42501', 'NOT_MEMBER', 'T13f replay após revogação retorna rejeição genérica');
reset role;

-- 13g) Lista vazia: permutação exata é o array vazio; replay idempotente.
reset role;
insert into public.cards (id, space_id, type, title, body, created_by)
values ('a3000000-0000-4000-8000-0000000000dd',
        'a2000000-0000-4000-8000-000000000001', 'list', 'Lista Vazia Reorder', null,
        'a1000000-0000-4000-8000-000000000001');
set local role authenticated;
select tests_b.as_user('a1000000-0000-4000-8000-000000000001');
select tests_b.expect_true(
  (public.reorder_list_items(
     'a3000000-0000-4000-8000-0000000000dd',
     array[]::uuid[],
     'a5000000-0000-4000-8000-000000000023')
   ->> 'alreadyProcessed')::boolean = false,
  'T13g lista vazia aceita array vazio como permutação exata');
select tests_b.expect_true(
  (public.reorder_list_items(
     'a3000000-0000-4000-8000-0000000000dd',
     array[]::uuid[],
     'a5000000-0000-4000-8000-000000000023')
   ->> 'alreadyProcessed')::boolean = true,
  'T13h replay em lista vazia retorna alreadyProcessed=true');
reset role;

-- 19) Compatibilidade com tombstones de cartões e itens.
select tests_b.expect_true(
  (select pg_get_constraintdef(oid) like '%card_list_items%'
   from pg_catalog.pg_constraint
   where conname = 'sync_tombstones_entity_type_check'
     and conrelid = 'public.sync_tombstones'::regclass),
  'T19a CHECK de sync_tombstones já cobre card_list_items');

insert into public.sync_tombstones (entity_type, entity_id, space_id, operation_id)
values ('card_list_items', 'a4000000-0000-4000-8000-0000000000f1',
        'a2000000-0000-4000-8000-000000000001',
        'a5000000-0000-4000-8000-000000000030');
select tests_b.expect_count(
  $q$ select count(*) from public.sync_tombstones
      where entity_type = 'card_list_items'
        and entity_id = 'a4000000-0000-4000-8000-0000000000f1'
        and space_id = 'a2000000-0000-4000-8000-000000000001' $q$,
  1, 'T19b tombstone próprio de item aceito com CHECK existente');

select tests_b.expect_error(
  $s$ insert into public.card_list_items (id, card_id, space_id, text)
      values ('a4000000-0000-4000-8000-0000000000f1',
              'a3000000-0000-4000-8000-000000000007',
              'a2000000-0000-4000-8000-000000000001', 'Ressurreição') $s$,
  'P0001', 'ENTITY_DELETED', 'T19b2 tombstone próprio de item bloqueia recriação');

select tests_b.expect_error(
  $s$ insert into public.sync_tombstones (entity_type, entity_id, space_id)
      values ('tipo_invalido', 'a4000000-0000-4000-8000-0000000000f2',
              'a2000000-0000-4000-8000-000000000001') $s$,
  '23514', null, 'T19c CHECK de tombstone continua rejeitando tipo inválido');

insert into public.cards (id, space_id, type, title, body, created_by)
values ('a3000000-0000-4000-8000-0000000000bb',
        'a2000000-0000-4000-8000-000000000001', 'list', 'Cartão tombstone', null,
        'a1000000-0000-4000-8000-000000000001');
insert into public.card_list_items (id, card_id, space_id, text)
values ('a4000000-0000-4000-8000-0000000000f3',
        'a3000000-0000-4000-8000-0000000000bb',
        'a2000000-0000-4000-8000-000000000001', 'Filho do tombstone');
delete from public.cards where id = 'a3000000-0000-4000-8000-0000000000bb';
insert into public.sync_tombstones (entity_type, entity_id, space_id, operation_id)
values ('cards', 'a3000000-0000-4000-8000-0000000000bb',
        'a2000000-0000-4000-8000-000000000001',
        'a5000000-0000-4000-8000-000000000031');
select tests_b.expect_true(
  exists (select 1 from public.sync_tombstones
          where entity_type = 'cards'
            and entity_id = 'a3000000-0000-4000-8000-0000000000bb')
  and not exists (select 1 from public.card_list_items
                  where id = 'a4000000-0000-4000-8000-0000000000f3'),
  'T19d tombstone do cartão permanece e item em cascata foi removido');

-- 19e) Reordenação sobre cartão tombstonado: ENTITY_DELETED sem recibo.
set local role authenticated;
select tests_b.as_user('a1000000-0000-4000-8000-000000000001');
select tests_b.expect_error(
  $s$ select public.reorder_list_items(
        'a3000000-0000-4000-8000-0000000000bb',
        array[]::uuid[],
        'a5000000-0000-4000-8000-000000000032') $s$,
  'P0001', 'ENTITY_DELETED',
  'T19e reordenação em cartão com tombstone é rejeitada');
reset role;
select tests_b.expect_count(
  $q$ select count(*) from public.mutation_receipts
      where operation_id = 'a5000000-0000-4000-8000-000000000032' $q$,
  0, 'T19f rejeição por tombstone não deixa recibo');

-- 20) Regressão explícita da Fatia A (create_space com fuso e cards completo).
insert into public.cards (id, space_id, type, title, body, created_by)
values ('a3000000-0000-4000-8000-0000000000cc',
        'a2000000-0000-4000-8000-000000000001', 'list', 'Lista Fatia A', null,
        'a1000000-0000-4000-8000-000000000001');
select tests_b.expect_error(
  $s$ insert into public.cards (id, space_id, type, title, created_by)
      values ('a3000000-0000-4000-8000-0000000000cd',
              'a2000000-0000-4000-8000-000000000001', 'text', 'Sem body',
              'a1000000-0000-4000-8000-000000000001') $s$,
  '23514', null, 'T20a CHECK da Fatia A (text exige body) continua ativo');
set local role authenticated;
select tests_b.as_user('a1000000-0000-4000-8000-000000000001');
select public.create_space('Espaço regressão FB', 'Europe/Lisbon');
select tests_b.expect_count(
  $q$ select count(*) from public.spaces
      where name = 'Espaço regressão FB' and timezone = 'Europe/Lisbon' $q$,
  1, 'T20b RPC create_space(p_name, p_timezone) da Fatia A continua funcionando');
reset role;

-- Contrato de atomicidade de criação (list + itens iniciais) no SQL.
do $atomic$
declare
  v_card uuid := 'a3000000-0000-4000-8000-0000000000ee';
  v_item1 uuid := 'a4000000-0000-4000-8000-0000000000e1';
  v_item2 uuid := 'a4000000-0000-4000-8000-0000000000e2';
begin
  -- Sucesso: cartão + itens na mesma transação, posições atribuídas em ordem.
  insert into public.cards (id, space_id, type, title, body, created_by)
  values (v_card, 'a2000000-0000-4000-8000-000000000001', 'list', 'Atômica', null,
          'a1000000-0000-4000-8000-000000000001');
  insert into public.card_list_items (id, card_id, space_id, text, position)
  values (v_item1, v_card, 'a2000000-0000-4000-8000-000000000001', 'Inicial 1', 10);
  insert into public.card_list_items (id, card_id, space_id, text, position)
  values (v_item2, v_card, 'a2000000-0000-4000-8000-000000000001', 'Inicial 2', 20);
  if (select count(*)
      from public.card_list_items
      where card_id = v_card) <> 2
     or (select count(distinct position)
         from public.card_list_items
         where card_id = v_card) <> 2
     or (select min(position) from public.card_list_items
         where card_id = v_card) <> 0
     or (select max(position) from public.card_list_items
         where card_id = v_card) <> 1 then
    raise exception 'FALHOU: criação composta não atribuiu posições 0 e 1';
  end if;
  raise notice 'PASSOU: T18a criação de lista + itens iniciais na mesma transação';
end;
$atomic$;

do $atomic_rollback$
declare
  v_card uuid := 'a3000000-0000-4000-8000-0000000000ef';
  v_item1 uuid := 'a4000000-0000-4000-8000-0000000000e3';
begin
  begin
    insert into public.cards (id, space_id, type, title, body, created_by)
    values (v_card, 'a2000000-0000-4000-8000-000000000001', 'list', 'Rollback', null,
            'a1000000-0000-4000-8000-000000000001');
    insert into public.card_list_items (id, card_id, space_id, text, position)
    values (v_item1, v_card, 'a2000000-0000-4000-8000-000000000001', 'Válido', 0);
    insert into public.card_list_items (id, card_id, space_id, text, position)
    values ('a4000000-0000-4000-8000-0000000000e4', v_card,
            'a2000000-0000-4000-8000-000000000001', '', 1);
    raise exception 'FALHOU: item inválido passou na criação composta';
  exception
    when check_violation then
      if exists (select 1 from public.cards where id = v_card)
         or exists (select 1 from public.card_list_items where card_id = v_card) then
        raise exception 'FALHOU: rollback parcial deixou cartão ou item';
      end if;
      raise notice 'PASSOU: T18b falha em item inicial desfaz cartão e itens (atomicidade SQL)';
  end;
end;
$atomic_rollback$;

-- Contagem global de PASS para conferência no log.
select 'PASSOU: T_FIM suíte sequencial Fatia B concluída' as resultado;

rollback;
