-- =============================================================================
-- Testes de segurança da prova de revogação (RLS + integridade + RPC)
-- =============================================================================
--
-- ATENÇÃO:
--   * este script cria usuários fictícios em auth.users SOMENTE dentro de uma
--     transação e termina com ROLLBACK;
--   * execute apenas no projeto Supabase de TESTE ou no banco local;
--   * não execute em produção;
--   * nada aqui é executado automaticamente pelo aplicativo.
--
-- Pré-requisitos:
--   1. migração 20261211190000_revocation_poc_schema.sql aplicada;
--   2. sessão com permissão para assumir os roles anon/authenticated e para
--      ignorar RLS nos inserts de fixture (owner das tabelas, superuser ou
--      role com BYPASSRLS);
--   3. schema "tests" inexistente (o script cria e o ROLLBACK remove).
--
-- Como executar (banco local ou projeto de teste):
--
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 \
--     -f supabase/tests/revocation_poc_security.sql
--
--   Ou cole o arquivo inteiro no SQL Editor do projeto de TESTE e execute de
--   uma vez. O script roda em uma única transação.
--
-- Resultado esperado: mensagens "PASSOU: T01..." a "T13..." e, no final,
-- "OK: todos os testes de segurança passaram". Qualquer falha interrompe.
--
-- Distinção importante:
--   * INSERT barrado por WITH CHECK de RLS -> erro 42501;
--   * SELECT/UPDATE/DELETE filtrados por RLS (sem política aplicável ou linha
--     invisível) -> zero linhas, sem erro;
--   * falta de privilégio de tabela/função/schema -> erro 42501.
-- Os testes usam os dois comportamentos de propósito.
--
-- Estes testes NÃO substituem testes HTTP pela Data API com sessões reais do
-- Supabase Auth. Eles simulam o JWT via request.jwt.claims, como o PostgREST
-- faz, mas não validam o caminho HTTP, o schema cache, CORS nem o GoTrue.
--
-- Limitação conhecida: o schema de auth.users pertence ao Supabase/GoTrue.
-- Se uma atualização adicionar colunas NOT NULL sem default, ou se o projeto
-- tiver um trigger em auth.users que dependa de tabelas do aplicativo, o
-- INSERT de fixture abaixo precisará ser ajustado.
-- =============================================================================

begin;

-- Desde 20261216120000 o cliente não escreve direto em cards. Aqui o grant é
-- devolvido só dentro desta transação (há ROLLBACK no fim), para seguir
-- testando as políticas RLS como segunda camada. O bloqueio em si é testado
-- em upload_hardening.sql.
grant insert, update, delete on public.cards to authenticated;
grant insert, update, delete on public.space_members to authenticated;

-- -----------------------------------------------------------------------------
-- Guardas de ambiente
-- -----------------------------------------------------------------------------

do $schema_guard$
begin
  if exists (
    select 1
    from pg_catalog.pg_namespace
    where nspname = 'tests'
  ) then
    raise exception
      'O schema "tests" já existe. Execute em um banco de teste limpo ou remova esse schema antes.';
  end if;
end;
$schema_guard$;

do $guard$
declare
  spaces_owner name;
  session_is_superuser boolean;
begin
  select pg_catalog.pg_get_userbyid(c.relowner), r.rolsuper
    into spaces_owner, session_is_superuser
    from pg_catalog.pg_class as c
    cross join pg_catalog.pg_roles as r
    where c.oid = 'public.spaces'::regclass
      and r.rolname = current_user;

  if current_user <> spaces_owner
     and not session_is_superuser
     and not exists (
       select 1
       from pg_catalog.pg_roles
       where rolname = current_user
         and rolbypassrls
     ) then
    raise exception
      'Execute como owner de public.spaces (%), superuser ou role com BYPASSRLS. Usuário atual: %.',
      spaces_owner,
      current_user;
  end if;

  if not session_is_superuser
     and not pg_catalog.pg_has_role(current_user, 'authenticated', 'member') then
    raise exception
      'A sessão % não pode assumir o role authenticated. Execute como postgres/supabase_admin ou em um banco local.',
      current_user;
  end if;

  if not session_is_superuser
     and not pg_catalog.pg_has_role(current_user, 'anon', 'member') then
    raise exception
      'A sessão % não pode assumir o role anon. Execute como postgres/supabase_admin ou em um banco local.',
      current_user;
  end if;
end;
$guard$;

create schema tests;

-- -----------------------------------------------------------------------------
-- Harness mínimo (sem pgTAP)
-- -----------------------------------------------------------------------------

create or replace function tests.as_user(target_user uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $function$
begin
  perform pg_catalog.set_config(
    'request.jwt.claims',
    pg_catalog.json_build_object(
      'sub', target_user::text,
      'role', 'authenticated'
    )::text,
    true
  );
  perform pg_catalog.set_config('request.jwt.claim.sub', target_user::text, true);
  perform pg_catalog.set_config('request.jwt.claim.role', 'authenticated', true);
end;
$function$;

create or replace function tests.as_authenticated_without_sub()
returns void
language plpgsql
security invoker
set search_path = ''
as $function$
begin
  perform pg_catalog.set_config(
    'request.jwt.claims',
    pg_catalog.json_build_object('role', 'authenticated')::text,
    true
  );
  perform pg_catalog.set_config('request.jwt.claim.role', 'authenticated', true);
  perform pg_catalog.set_config('request.jwt.claim.sub', '', true);
end;
$function$;

create or replace function tests.as_anon()
returns void
language plpgsql
security invoker
set search_path = ''
as $function$
begin
  perform pg_catalog.set_config(
    'request.jwt.claims',
    pg_catalog.json_build_object('role', 'anon')::text,
    true
  );
  perform pg_catalog.set_config('request.jwt.claim.role', 'anon', true);
  perform pg_catalog.set_config('request.jwt.claim.sub', '', true);
end;
$function$;

create or replace function tests.expect_error(
  sql_text text,
  expected_sqlstates text[],
  label text
)
returns void
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  raised_sqlstate text;
begin
  begin
    execute sql_text;
  exception
    when others then
      get stacked diagnostics raised_sqlstate = returned_sqlstate;

      if raised_sqlstate = any (expected_sqlstates) then
        raise notice 'PASSOU: %', label;
        return;
      end if;

      raise exception
        'FALHOU: % (erro %, esperado %)',
        label,
        raised_sqlstate,
        pg_catalog.array_to_string(expected_sqlstates, ', ');
  end;

  raise exception
    'FALHOU: % (nenhum erro; esperado %)',
    label,
    pg_catalog.array_to_string(expected_sqlstates, ', ');
end;
$function$;

create or replace function tests.expect_count(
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

create or replace function tests.expect_affected(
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
  execute sql_text;
  get diagnostics actual = row_count;

  if actual is distinct from expected then
    raise exception
      'FALHOU: % (esperado % linha(s), obtido %)',
      label,
      expected,
      actual;
  end if;

  raise notice 'PASSOU: %', label;
end;
$function$;

revoke all on all functions in schema tests from public, anon, authenticated;
grant usage on schema tests to anon, authenticated;
grant execute on function tests.as_anon() to anon, authenticated;
grant execute on function tests.expect_error(text, text[], text) to anon, authenticated;
grant execute on function tests.expect_count(text, bigint, text) to anon, authenticated;
grant execute on function tests.expect_affected(text, bigint, text) to anon, authenticated;
grant execute on function tests.as_user(uuid) to authenticated;
grant execute on function tests.as_authenticated_without_sub() to authenticated;

-- -----------------------------------------------------------------------------
-- Guarda de fixtures
-- -----------------------------------------------------------------------------

do $fixture_guard$
begin
  if exists (
    select 1
    from auth.users
    where id in (
      '11111111-1111-4111-8111-111111111111',
      '22222222-2222-4222-8222-222222222222'
    )
  ) then
    raise exception
      'Os IDs de fixture já existem em auth.users. Abortando para não alterar usuários reais.';
  end if;

  if exists (
    select 1
    from public.spaces
    where id in (
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
    )
  ) then
    raise exception
      'Os IDs de fixture já existem em public.spaces. Abortando.';
  end if;

  if exists (
    select 1
    from public.cards
    where id in (
      '11111111-aaaa-4aaa-8aaa-111111111111',
      '22222222-bbbb-4bbb-8bbb-222222222222',
      '33333333-cccc-4ccc-8ccc-333333333333'
    )
  ) then
    raise exception
      'Os IDs de fixture já existem em public.cards. Abortando.';
  end if;
end;
$fixture_guard$;

-- -----------------------------------------------------------------------------
-- Fixtures (executadas como owner; não passam por RLS)
-- -----------------------------------------------------------------------------

insert into auth.users (
  id,
  instance_id,
  aud,
  role,
  email,
  encrypted_password,
  email_confirmed_at,
  created_at,
  updated_at
)
values
  (
    '11111111-1111-4111-8111-111111111111',
    '00000000-0000-0000-0000-000000000000',
    'authenticated',
    'authenticated',
    'teste-a@example.invalid',
    '',
    now(),
    now(),
    now()
  ),
  (
    '22222222-2222-4222-8222-222222222222',
    '00000000-0000-0000-0000-000000000000',
    'authenticated',
    'authenticated',
    'teste-b@example.invalid',
    '',
    now(),
    now(),
    now()
  );

insert into public.spaces (id, name, created_by, timezone)
values
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'Espaço A',
    '11111111-1111-4111-8111-111111111111',
    'America/Sao_Paulo'
  ),
  (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    'Espaço B',
    '22222222-2222-4222-8222-222222222222',
    'America/Sao_Paulo'
  ),
  (
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    'Espaço C (A nunca participou)',
    '22222222-2222-4222-8222-222222222222',
    'America/Sao_Paulo'
  );

-- joined_at explícito no passado: o arquivo roda numa única transação,
-- onde now() é constante e igual ao DEFAULT das sementes; sem isto o
-- UPDATE de T12g atribuiria o mesmo valor e o trigger (corretamente)
-- não dispararia, mascarando a intenção do teste.
insert into public.space_members (space_id, user_id, role, joined_at)
values
  (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    '11111111-1111-4111-8111-111111111111',
    'owner',
    pg_catalog.now() - interval '1 day'
  ),
  (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    '22222222-2222-4222-8222-222222222222',
    'owner',
    pg_catalog.now() - interval '1 day'
  ),
  (
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    '22222222-2222-4222-8222-222222222222',
    'owner',
    pg_catalog.now() - interval '1 day'
  );

insert into public.cards (id, space_id, title, body, created_by)
values
  (
    '11111111-aaaa-4aaa-8aaa-111111111111',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    'Cartão A',
    'Conteúdo do cartão A',
    '11111111-1111-4111-8111-111111111111'
  ),
  (
    '22222222-bbbb-4bbb-8bbb-222222222222',
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    'Cartão B',
    'Conteúdo do cartão B',
    '22222222-2222-4222-8222-222222222222'
  ),
  (
    '33333333-cccc-4ccc-8ccc-333333333333',
    'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    'Cartão C',
    'Conteúdo do cartão C',
    '22222222-2222-4222-8222-222222222222'
  );

-- =============================================================================
-- Fase 1 — usuário A
-- =============================================================================

set local role authenticated;
select tests.as_user('11111111-1111-4111-8111-111111111111');

-- T11: criação atômica de espaço via RPC.
select pg_catalog.set_config(
  'tests.space_a2',
  public.create_space('Espaço A2', 'America/Sao_Paulo')::text,
  true
);

select tests.expect_count(
  $q$
    select count(*)
    from public.spaces
    where id = pg_catalog.current_setting('tests.space_a2')::uuid
      and created_by = '11111111-1111-4111-8111-111111111111'
  $q$,
  1,
  'T11a A criou o espaço A2 via RPC com created_by derivado do JWT'
);

select tests.expect_count(
  $q$
    select count(*)
    from public.space_members
    where space_id = pg_catalog.current_setting('tests.space_a2')::uuid
      and user_id = '11111111-1111-4111-8111-111111111111'
      and role = 'owner'
  $q$,
  1,
  'T11b A RPC criou a associação de owner para A'
);

select tests.expect_count(
  $q$
    select count(*)
    from public.space_members
    where space_id = pg_catalog.current_setting('tests.space_a2')::uuid
  $q$,
  1,
  'T11c A RPC criou exatamente uma associação'
);

select tests.expect_error(
  $stmt$
    insert into public.spaces (name)
    values ('Espaço por INSERT direto')
  $stmt$,
  array['42501'],
  'T11d A não cria espaço por INSERT direto; a RPC é o caminho suportado'
);

select tests.expect_error(
  $stmt$ select public.create_space('   ', 'America/Sao_Paulo') $stmt$,
  array['22023'],
  'T11e A RPC rejeita nome vazio'
);

select tests.expect_error(
  $stmt$ select public.create_space(repeat('a', 121), 'America/Sao_Paulo') $stmt$,
  array['22023'],
  'T11f A RPC rejeita nome com mais de 120 caracteres'
);

select tests.expect_error(
  $stmt$ select public.create_space('Espaço sem fuso', null) $stmt$,
  array['22023'],
  'T11f2 A RPC rejeita fuso nulo (parâmetro obrigatório)'
);

select tests.expect_error(
  $stmt$ select public.create_space('Espaço fuso vazio', '   ') $stmt$,
  array['22023'],
  'T11f3 A RPC rejeita fuso vazio ou só com espaços'
);

select tests.expect_count(
  $q$
    select count(*)
    from pg_catalog.pg_proc as p
    join pg_catalog.pg_namespace as n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'create_space'
      and p.pronargs = 2
      and p.proargtypes[0] = 'text'::regtype
      and p.proargtypes[1] = 'text'::regtype
      and p.prosecdef
      and p.proconfig::text like '%search_path=%'
  $q$,
  1,
  'T11g create_space tem 2 parâmetros text (nome, fuso), é SECURITY DEFINER e fixa search_path'
);

select tests.expect_count(
  $q$
    select count(*)
    from pg_catalog.pg_proc as p
    join pg_catalog.pg_namespace as n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'create_space'
      and p.pronargs = 2
      and p.proowner = (
        select c.relowner
        from pg_catalog.pg_class as c
        where c.oid = 'public.spaces'::regclass
      )
  $q$,
  1,
  'T11h create_space pertence ao mesmo role que public.spaces'
);

select tests.expect_count(
  $q$
    select case
      when pg_catalog.has_function_privilege(
        'anon',
        'public.create_space(text, text)',
        'execute'
      ) then 1 else 0
    end
  $q$,
  0,
  'T11i anon não executa create_space'
);

select tests.expect_count(
  $q$
    select case
      when pg_catalog.has_function_privilege(
        'authenticated',
        'public.create_space(text, text)',
        'execute'
      ) then 1 else 0
    end
  $q$,
  1,
  'T11j authenticated executa create_space'
);

select tests.expect_count(
  $q$
    select case
      when pg_catalog.has_table_privilege(
        'authenticated',
        'public.spaces',
        'truncate'
      ) then 1 else 0
    end
  $q$,
  0,
  'T11k authenticated não tem TRUNCATE em spaces'
);

select tests.expect_count(
  $q$
    select case
      when pg_catalog.has_table_privilege(
        'anon',
        'public.spaces',
        'select'
      ) then 1 else 0
    end
  $q$,
  0,
  'T11l anon não tem SELECT em spaces'
);

-- Cartão inicial de A2, criado diretamente pela RLS de membro.
insert into public.cards (id, space_id, title, body)
values (
  '44444444-dddd-4ddd-8ddd-444444444444',
  pg_catalog.current_setting('tests.space_a2')::uuid,
  'Cartão A2',
  'Criado por A no espaço A2'
);

-- T01: A vê os espaços e cartões dos quais participa.
select tests.expect_count(
  $q$ select count(*) from public.spaces $q$,
  2,
  'T01a A vê exatamente os dois espaços de que participa'
);

select tests.expect_count(
  $q$ select count(*) from public.cards $q$,
  2,
  'T01b A vê exatamente os dois cartões dos seus espaços'
);

select tests.expect_count(
  $q$ select count(*) from public.cards where space_id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' $q$,
  0,
  'T01c A não vê cartões do espaço C'
);

-- T02: isolamento de leitura em relação ao espaço C (B é o criador).
select tests.expect_count(
  $q$ select count(*) from public.spaces where id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' $q$,
  0,
  'T02a A não vê o espaço C'
);

select tests.expect_count(
  $q$ select count(*) from public.cards where id = '33333333-cccc-4ccc-8ccc-333333333333' $q$,
  0,
  'T02b A não vê o cartão C'
);

select tests.expect_count(
  $q$ select count(*) from public.space_members where space_id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' $q$,
  0,
  'T02c A não vê os participantes do espaço C'
);

-- T03: A não consegue inserir cartão em espaço alheio.
select tests.expect_error(
  $stmt$
    insert into public.cards (space_id, title)
    values ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'invasão')
  $stmt$,
  array['42501'],
  'T03 A não insere cartão no espaço C'
);

-- T04: space_id, criador e id são imutáveis, mesmo entre espaços de A.
select tests.expect_error(
  $stmt$
    update public.cards
    set space_id = pg_catalog.current_setting('tests.space_a2')::uuid
    where id = '11111111-aaaa-4aaa-8aaa-111111111111'
  $stmt$,
  array['P0001'],
  'T04a A não move cartão para outro espaço'
);

select tests.expect_error(
  $stmt$
    update public.cards
    set created_by = '22222222-2222-4222-8222-222222222222'
    where id = '11111111-aaaa-4aaa-8aaa-111111111111'
  $stmt$,
  array['P0001'],
  'T04b A não altera a autoria do cartão'
);

select tests.expect_error(
  $stmt$
    update public.cards
    set id = '55555555-5555-4555-8555-555555555555'
    where id = '11111111-aaaa-4aaa-8aaa-111111111111'
  $stmt$,
  array['P0001'],
  'T04c A não altera o id do cartão'
);

select tests.expect_affected(
  $stmt$
    update public.cards
    set title = 'Cartão A (editado)'
    where id = '11111111-aaaa-4aaa-8aaa-111111111111'
  $stmt$,
  1,
  'T04d Controle positivo: A edita o título do próprio cartão'
);

select tests.expect_count(
  $q$
    select count(*)
    from public.cards
    where id = '11111111-aaaa-4aaa-8aaa-111111111111'
      and space_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  $q$,
  1,
  'T04e O cartão permanece no espaço original após as tentativas'
);

-- T08: funções de autorização derivam o usuário de auth.uid() e estão
-- protegidas (SECURITY DEFINER + search_path fixo + owner alinhado).
select tests.expect_count(
  $q$
    select case
      when private.is_space_member('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')
        then 1
      else 0
    end
  $q$,
  1,
  'T08a is_space_member reconhece o espaço de A pelo JWT'
);

select tests.expect_count(
  $q$
    select case
      when private.is_space_member('cccccccc-cccc-4ccc-8ccc-cccccccccccc')
        then 1
      else 0
    end
  $q$,
  0,
  'T08b is_space_member nega o espaço C para A'
);

select tests.expect_count(
  $q$
    select case
      when private.is_space_creator('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')
        then 1
      else 0
    end
  $q$,
  1,
  'T08c is_space_creator reconhece o espaço criado por A'
);

select tests.expect_count(
  $q$
    select count(*)
    from pg_catalog.pg_proc as p
    join pg_catalog.pg_namespace as n on n.oid = p.pronamespace
    where n.nspname = 'private'
      and p.proname = 'is_space_member'
      and p.pronargs = 1
      and p.proargtypes[0] = 'uuid'::regtype
      and p.prosecdef
      and p.proconfig::text like '%search_path=%'
      and p.proowner = (
        select c.relowner
        from pg_catalog.pg_class as c
        where c.oid = 'public.spaces'::regclass
      )
  $q$,
  1,
  'T08d is_space_member tem 1 uuid, SECURITY DEFINER, search_path fixo e owner alinhado'
);

select tests.expect_count(
  $q$
    select count(*)
    from pg_catalog.pg_proc as p
    join pg_catalog.pg_namespace as n on n.oid = p.pronamespace
    where n.nspname = 'private'
      and p.proname in (
        'is_space_member',
        'is_space_creator',
        'prevent_creator_membership_removal'
      )
      and p.prosecdef
      and p.proconfig::text like '%search_path=%'
      and p.proowner = (
        select c.relowner
        from pg_catalog.pg_class as c
        where c.oid = 'public.spaces'::regclass
      )
  $q$,
  3,
  'T08e funções SECURITY DEFINER têm owner alinhado e search_path fixo'
);

select tests.expect_count(
  $q$
    select case
      when pg_catalog.has_function_privilege(
        'anon',
        'private.is_space_member(uuid)',
        'execute'
      ) then 1 else 0
    end
  $q$,
  0,
  'T08f anon não executa is_space_member'
);

select tests.expect_count(
  $q$
    select case
      when pg_catalog.has_schema_privilege('anon', 'private', 'usage')
        then 1 else 0
    end
  $q$,
  0,
  'T08g anon não tem USAGE no schema private'
);

select tests.expect_count(
  $q$
    select case
      when pg_catalog.has_schema_privilege('authenticated', 'private', 'usage')
        then 1 else 0
    end
  $q$,
  1,
  'T08h authenticated tem USAGE no schema private'
);

-- T09: A não consegue se matricular no espaço C nem promover ninguém a owner.
select tests.expect_error(
  $stmt$
    insert into public.space_members (space_id, user_id, role)
    values (
      'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      '11111111-1111-4111-8111-111111111111',
      'member'
    )
  $stmt$,
  array['42501'],
  'T09a A não se adiciona ao espaço C'
);

select tests.expect_error(
  $stmt$
    insert into public.space_members (space_id, user_id, role)
    values (
      'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      '11111111-1111-4111-8111-111111111111',
      'owner'
    )
  $stmt$,
  array['42501'],
  'T09b A não se promove a owner no espaço C'
);

select tests.expect_error(
  $stmt$
    insert into public.space_members (space_id, user_id, role)
    values (
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      '22222222-2222-4222-8222-222222222222',
      'owner'
    )
  $stmt$,
  array['42501'],
  'T09c A não adiciona B como owner no próprio espaço'
);

-- T12: UPDATE em space_members não tem política; authenticated afeta 0 linhas.
select tests.expect_affected(
  $stmt$
    update public.space_members
    set role = 'member'
    where space_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
      and user_id = '11111111-1111-4111-8111-111111111111'
  $stmt$,
  0,
  'T12a A não altera o próprio papel (0 linhas, sem política de UPDATE)'
);

select tests.expect_affected(
  $stmt$
    update public.space_members
    set user_id = '22222222-2222-4222-8222-222222222222'
    where space_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
      and user_id = '11111111-1111-4111-8111-111111111111'
  $stmt$,
  0,
  'T12b A não altera user_id da própria associação'
);

select tests.expect_affected(
  $stmt$
    update public.space_members
    set space_id = pg_catalog.current_setting('tests.space_a2')::uuid
    where space_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
      and user_id = '11111111-1111-4111-8111-111111111111'
  $stmt$,
  0,
  'T12c A não move a própria associação para outro espaço'
);

select tests.expect_count(
  $q$
    select count(*)
    from public.space_members
    where space_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
      and user_id = '11111111-1111-4111-8111-111111111111'
      and role = 'owner'
  $q$,
  1,
  'T12d O papel de A no espaço A continua owner após as tentativas'
);

-- =============================================================================
-- Fase 2 — usuário B, revogação e administração
-- =============================================================================

select tests.as_user('22222222-2222-4222-8222-222222222222');

-- T10 (parte 1): B não escreve no espaço de A.
select tests.expect_affected(
  $stmt$ delete from public.cards where id = '11111111-aaaa-4aaa-8aaa-111111111111' $stmt$,
  0,
  'T10a B não exclui cartão do espaço A'
);

select tests.expect_affected(
  $stmt$ delete from public.spaces where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' $stmt$,
  0,
  'T10b B não exclui o espaço A'
);

select tests.expect_affected(
  $stmt$
    delete from public.space_members
    where space_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
      and user_id = '11111111-1111-4111-8111-111111111111'
  $stmt$,
  0,
  'T10c B não remove A do espaço A'
);

-- T05: B (criador) adiciona A ao espaço B; A passa a ver o conteúdo.
select tests.expect_affected(
  $stmt$
    insert into public.space_members (space_id, user_id, role)
    values (
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      '11111111-1111-4111-8111-111111111111',
      'member'
    )
  $stmt$,
  1,
  'T05a B adiciona A ao espaço B'
);

select tests.as_user('11111111-1111-4111-8111-111111111111');

select tests.expect_count(
  $q$ select count(*) from public.cards where id = '22222222-bbbb-4bbb-8bbb-222222222222' $q$,
  1,
  'T05b A vê o cartão B enquanto é membro'
);

select tests.expect_count(
  $q$ select count(*) from public.spaces $q$,
  3,
  'T05c A vê os três espaços enquanto é membro do espaço B'
);

-- T13 (parte 1): como membro, A não altera papéis nem remove o criador.
select tests.expect_affected(
  $stmt$
    update public.space_members
    set role = 'owner'
    where space_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
      and user_id = '11111111-1111-4111-8111-111111111111'
  $stmt$,
  0,
  'T13a A não se promove a owner no espaço B'
);

select tests.expect_count(
  $q$
    select count(*)
    from public.space_members
    where space_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
      and user_id = '11111111-1111-4111-8111-111111111111'
      and role = 'member'
  $q$,
  1,
  'T13b O papel de A no espaço B continua member'
);

select tests.expect_affected(
  $stmt$
    update public.space_members
    set role = 'member'
    where space_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
      and user_id = '22222222-2222-4222-8222-222222222222'
  $stmt$,
  0,
  'T13c A não altera o papel do criador B'
);

select tests.expect_affected(
  $stmt$
    update public.space_members
    set user_id = '22222222-2222-4222-8222-222222222222'
    where space_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
      and user_id = '11111111-1111-4111-8111-111111111111'
  $stmt$,
  0,
  'T13d A não altera user_id da própria associação no espaço B'
);

select tests.expect_affected(
  $stmt$
    delete from public.space_members
    where space_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
      and user_id = '22222222-2222-4222-8222-222222222222'
  $stmt$,
  0,
  'T13e A não remove o criador B do espaço B'
);

-- B revoga o acesso de A removendo a associação.
select tests.as_user('22222222-2222-4222-8222-222222222222');

select tests.expect_affected(
  $stmt$
    delete from public.space_members
    where space_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
      and user_id = '11111111-1111-4111-8111-111111111111'
  $stmt$,
  1,
  'T05d B remove A do espaço B'
);

select tests.as_user('11111111-1111-4111-8111-111111111111');

select tests.expect_count(
  $q$ select count(*) from public.cards where id = '22222222-bbbb-4bbb-8bbb-222222222222' $q$,
  0,
  'T05e A perde a leitura do cartão B após a revogação'
);

select tests.expect_error(
  $stmt$
    insert into public.cards (space_id, title)
    values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'tentativa após revogação')
  $stmt$,
  array['42501'],
  'T05f A perde a escrita no espaço B após a revogação'
);

-- T06: a revogação de um espaço não afeta o outro espaço de A.
select tests.expect_count(
  $q$ select count(*) from public.cards where id = '11111111-aaaa-4aaa-8aaa-111111111111' $q$,
  1,
  'T06a A continua vendo o cartão do espaço A'
);

select tests.expect_count(
  $q$ select count(*) from public.spaces $q$,
  2,
  'T06b A continua vendo apenas os próprios espaços'
);

-- T10 (parte 2): o criador não pode sair do próprio espaço pela RLS.
select tests.expect_affected(
  $stmt$
    delete from public.space_members
    where space_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
      and user_id = '11111111-1111-4111-8111-111111111111'
  $stmt$,
  0,
  'T10d O criador não consegue remover a própria associação pela RLS'
);

-- Defesa em profundidade: mesmo como owner, o trigger bloqueia.
reset role;

select tests.expect_error(
  $stmt$
    delete from public.space_members
    where space_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
      and user_id = '11111111-1111-4111-8111-111111111111'
  $stmt$,
  array['P0001'],
  'T10e O trigger bloqueia a remoção do criador mesmo para o owner'
);

select tests.expect_error(
  $stmt$
    update public.space_members
    set user_id = '22222222-2222-4222-8222-222222222222'
    where space_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
      and user_id = '11111111-1111-4111-8111-111111111111'
  $stmt$,
  array['P0001'],
  'T12e O trigger bloqueia alteração de user_id mesmo para o owner'
);

select tests.expect_error(
  $stmt$
    update public.space_members
    set space_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
    where space_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
      and user_id = '11111111-1111-4111-8111-111111111111'
  $stmt$,
  array['P0001'],
  'T12f O trigger bloqueia alteração de space_id mesmo para o owner'
);

select tests.expect_error(
  $stmt$
    update public.space_members
    set joined_at = pg_catalog.now()
    where space_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
      and user_id = '11111111-1111-4111-8111-111111111111'
  $stmt$,
  array['P0001'],
  'T12g O trigger bloqueia alteração de joined_at mesmo para o owner'
);

set local role authenticated;

-- T10 (parte 3): exclusão do espaço pelo criador funciona e o cascade remove
-- associação e cartões. A marca de exclusão permite a remoção do criador.
select tests.expect_affected(
  $stmt$
    delete from public.spaces
    where id = pg_catalog.current_setting('tests.space_a2')::uuid
  $stmt$,
  1,
  'T10f O criador exclui o próprio espaço A2'
);

reset role;

select tests.expect_count(
  $q$
    select count(*)
    from public.space_members
    where space_id = pg_catalog.current_setting('tests.space_a2')::uuid
  $q$,
  0,
  'T10g O cascade removeu a associação do espaço A2'
);

select tests.expect_count(
  $q$
    select count(*)
    from public.cards
    where space_id = pg_catalog.current_setting('tests.space_a2')::uuid
  $q$,
  0,
  'T10h O cascade removeu o cartão do espaço A2'
);

set local role authenticated;

-- T13 (parte 2): membro pode sair do espaço removendo a própria associação.
select tests.as_user('22222222-2222-4222-8222-222222222222');

select pg_catalog.set_config(
  'tests.space_b2',
  public.create_space('Espaço B2', 'America/Sao_Paulo')::text,
  true
);

select tests.expect_affected(
  $stmt$
    insert into public.space_members (space_id, user_id, role)
    values (
      pg_catalog.current_setting('tests.space_b2')::uuid,
      '11111111-1111-4111-8111-111111111111',
      'member'
    )
  $stmt$,
  1,
  'T13f B adiciona A ao espaço B2'
);

select tests.as_user('11111111-1111-4111-8111-111111111111');

select tests.expect_count(
  $q$
    select count(*)
    from public.spaces
    where id = pg_catalog.current_setting('tests.space_b2')::uuid
  $q$,
  1,
  'T13g A vê o espaço B2 antes de sair'
);

select tests.expect_affected(
  $stmt$
    delete from public.space_members
    where space_id = pg_catalog.current_setting('tests.space_b2')::uuid
      and user_id = '11111111-1111-4111-8111-111111111111'
  $stmt$,
  1,
  'T13h A sai do espaço B2 removendo a própria associação'
);

select tests.expect_count(
  $q$
    select count(*)
    from public.spaces
    where id = pg_catalog.current_setting('tests.space_b2')::uuid
  $q$,
  0,
  'T13i A deixa de ver o espaço B2 após sair'
);

select tests.expect_error(
  $stmt$
    insert into public.space_members (space_id, user_id, role)
    values (
      pg_catalog.current_setting('tests.space_b2')::uuid,
      '11111111-1111-4111-8111-111111111111',
      'member'
    )
  $stmt$,
  array['42501'],
  'T13j A não se readiciona ao espaço B2 sem ser o criador'
);

select tests.as_user('22222222-2222-4222-8222-222222222222');

select tests.expect_count(
  $q$
    select count(*)
    from public.space_members
    where space_id = pg_catalog.current_setting('tests.space_b2')::uuid
      and user_id = '22222222-2222-4222-8222-222222222222'
      and role = 'owner'
  $q$,
  1,
  'T13k O criador B continua owner do espaço B2 após A sair'
);

select tests.expect_count(
  $q$
    select count(*)
    from public.space_members
    where space_id = pg_catalog.current_setting('tests.space_b2')::uuid
      and user_id = '11111111-1111-4111-8111-111111111111'
  $q$,
  0,
  'T13l A associação de A no espaço B2 foi removida'
);

-- T11 (parte 2): atomicidade da RPC. Um trigger temporário faz o INSERT em
-- space_members falhar; o espaço criado antes deve ser desfeito.
reset role;

create or replace function tests.fail_space_members_insert()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $function$
begin
  raise exception using
    errcode = 'P0001',
    message = 'falha simulada na associação';
end;
$function$;

revoke all on function tests.fail_space_members_insert()
  from public, anon, authenticated;

-- Função de trigger: não precisa de EXECUTE para authenticated. O PostgreSQL
-- não verifica EXECUTE no disparo; a permissão só é exigida ao criar o
-- trigger, feito como owner abaixo.
create trigger tests_fail_space_members_insert
  before insert on public.space_members
  for each row
  execute function tests.fail_space_members_insert();

set local role authenticated;
select tests.as_user('11111111-1111-4111-8111-111111111111');

select tests.expect_error(
  $stmt$ select public.create_space('Espaço atômico', 'America/Sao_Paulo') $stmt$,
  array['P0001'],
  'T11m A RPC desfaz o espaço quando a associação falha'
);

reset role;

select tests.expect_count(
  $q$ select count(*) from public.spaces where name = 'Espaço atômico' $q$,
  0,
  'T11n O espaço não ficou órfão após a falha da associação'
);

drop trigger tests_fail_space_members_insert on public.space_members;
drop function tests.fail_space_members_insert();

set local role authenticated;
select tests.as_user('11111111-1111-4111-8111-111111111111');

-- T11 (parte 3): sem "sub" no JWT, a RPC não cria espaço.
select tests.as_authenticated_without_sub();

select tests.expect_error(
  $stmt$ select public.create_space('Sem JWT', 'America/Sao_Paulo') $stmt$,
  array['42501'],
  'T11o A RPC rejeita chamada sem usuário autenticado'
);

select tests.as_user('11111111-1111-4111-8111-111111111111');

-- =============================================================================
-- Fase 3 — anônimo
-- =============================================================================

set local role anon;
select tests.as_anon();

-- T07: sem JWT de usuário, a Data API não acessa as tabelas nem as funções.
select tests.expect_error(
  $stmt$ select count(*) from public.spaces $stmt$,
  array['42501'],
  'T07a Anônimo não lê public.spaces'
);

select tests.expect_error(
  $stmt$ select count(*) from public.cards $stmt$,
  array['42501'],
  'T07b Anônimo não lê public.cards'
);

select tests.expect_error(
  $stmt$
    insert into public.cards (space_id, title)
    values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'anônimo')
  $stmt$,
  array['42501'],
  'T07c Anônimo não escreve em public.cards'
);

select tests.expect_error(
  $stmt$ select private.is_space_member('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') $stmt$,
  array['42501'],
  'T07d Anônimo não executa a função de associação'
);

select tests.expect_error(
  $stmt$ select count(*) from public.space_members $stmt$,
  array['42501'],
  'T07e Anônimo não lê public.space_members'
);

select tests.expect_error(
  $stmt$ select public.create_space('Espaço anônimo', 'America/Sao_Paulo') $stmt$,
  array['42501'],
  'T07f Anônimo não executa a RPC de criação de espaço'
);

select tests.expect_error(
  $stmt$ select private.is_space_creator('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') $stmt$,
  array['42501'],
  'T07g Anônimo não executa a função de criador'
);

reset role;

select 'OK: todos os testes de segurança passaram.' as resultado;

rollback;
