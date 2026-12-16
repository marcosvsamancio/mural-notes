-- =============================================================================
-- Prova técnica 2 — revogação de acesso (Supabase + PowerSync)
-- Schema MÍNIMO e DESCARTÁVEL: spaces, space_members, cards.
-- =============================================================================
--
-- Este arquivo NÃO é o schema definitivo do Mural. Ele existe apenas para
-- validar, com dois usuários e mais de um espaço:
--
--   * criação atômica de espaço pela RPC public.create_space(text);
--   * RLS por associação (space_members é a fonte de acesso);
--   * isolamento entre espaços;
--   * imutabilidade de space_id / autoria;
--   * revogação de acesso pela remoção da associação;
--   * replication/publication para o PowerSync.
--
-- O que este arquivo NÃO faz (por decisão de escopo):
--   * não cria o role de replicação nem grava senha (ver supabase/README.md);
--   * não cria usuários de teste;
--   * não configura o PowerSync Cloud;
--   * não implementa convites, etiquetas, lixeira, comentários nem as demais
--     tabelas descritas em AGENTS.md, seção 22.
--
-- Pré-requisitos do ambiente Supabase (já existentes no projeto):
--   * schema auth e função auth.uid();
--   * wal_level = logical;
--   * roles anon, authenticated e service_role.
--
-- Execução: uma única vez, como o owner das tabelas (normalmente postgres no
-- SQL Editor) ou via `supabase db push` com o projeto de TESTE vinculado.
-- Não executar ainda: veja o checklist em supabase/README.md.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Schema privado para funções auxiliares
-- -----------------------------------------------------------------------------
-- Funções SECURITY DEFINER ficam em `private` para não serem expostas como
-- RPC pela Data API (PostgREST expõe apenas os schemas configurados, por
-- padrão public/graphql_public).
--
-- Revogamos de public/anon/authenticated e devolvemos apenas USAGE a
-- authenticated. CREATE em private fica restrito ao owner do schema.

create schema if not exists private;

revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

-- -----------------------------------------------------------------------------
-- 2. Tabelas
-- -----------------------------------------------------------------------------

create table public.spaces (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_by uuid not null default auth.uid()
    references auth.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint spaces_name_length check (char_length(btrim(name)) between 1 and 120)
);

comment on table public.spaces is
  'Prova de revogação: espaço compartilhado mínimo. Não é a tabela definitiva.';

create table public.space_members (
  space_id uuid not null references public.spaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'member',
  joined_at timestamptz not null default now(),
  primary key (space_id, user_id),
  constraint space_members_role_check check (role in ('owner', 'member'))
);

comment on table public.space_members is
  'Fonte de autorização: só existe acesso a um espaço para quem tem linha aqui.';

create table public.cards (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references public.spaces (id) on delete cascade,
  type text not null default 'text',
  title text not null default '',
  body text not null default '',
  created_by uuid not null default auth.uid()
    references auth.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint cards_type_check check (type in ('text', 'list', 'link', 'event')),
  constraint cards_title_length check (char_length(title) <= 200),
  constraint cards_body_length check (char_length(body) <= 20000)
);

comment on table public.cards is
  'Cartão mínimo da prova: apenas id, espaço, tipo, texto e autoria.';

-- Índices de apoio às políticas RLS e à sincronização.
create index spaces_created_by_idx
  on public.spaces (created_by);

create index space_members_user_id_idx
  on public.space_members (user_id);

create index cards_space_id_updated_at_idx
  on public.cards (space_id, updated_at desc);

create index cards_space_id_created_by_idx
  on public.cards (space_id, created_by);

-- -----------------------------------------------------------------------------
-- 3. Funções auxiliares de autorização
-- -----------------------------------------------------------------------------
-- SECURITY DEFINER é necessário para consultar space_members/spaces sem
-- recursão de RLS. O owner das funções precisa ser o owner das tabelas (ou
-- ter BYPASSRLS); o bloco 7 alinha o owner e falha de forma explícita se não
-- for possível.
--
-- search_path fixo em '' e nomes totalmente qualificados evitam sequestro de
-- funções/objetos. auth.uid() nunca é recebido como parâmetro: o usuário é
-- sempre derivado do JWT validado pelo PostgREST.

create or replace function private.is_space_member(target_space_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1
    from public.space_members as m
    where m.space_id = target_space_id
      and m.user_id = (select auth.uid())
  );
$function$;

create or replace function private.is_space_creator(target_space_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1
    from public.spaces as s
    where s.id = target_space_id
      and s.created_by = (select auth.uid())
  );
$function$;

-- -----------------------------------------------------------------------------
-- 4. Funções de trigger
-- -----------------------------------------------------------------------------

-- Bloqueia alteração de colunas imutáveis. Recebe os nomes das colunas em
-- TG_ARGV para poder ser reutilizada nas três tabelas.
create or replace function private.enforce_immutable_columns()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  column_name text;
  old_row jsonb := pg_catalog.to_jsonb(old);
  new_row jsonb := pg_catalog.to_jsonb(new);
begin
  foreach column_name in array tg_argv loop
    if old_row ? column_name
       and new_row ? column_name
       and (new_row -> column_name) is distinct from (old_row -> column_name) then
      raise exception using
        errcode = 'P0001',
        message = pg_catalog.format(
          'Coluna %s é imutável em %s.',
          column_name,
          tg_table_name
        );
    end if;
  end loop;

  return new;
end;
$function$;

-- updated_at é sempre definido pelo servidor; o cliente não decide o valor.
create or replace function private.set_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $function$
begin
  new.updated_at := pg_catalog.now();
  return new;
end;
$function$;

-- Marca, na transação, qual espaço está sendo excluído. O trigger de proteção
-- do criador usa essa marca para permitir a remoção em cascata da associação
-- do criador sem abrir uma exceção para exclusões diretas de space_members.
--
-- A marca é local à transação e contém o id do espaço. Ela não concede acesso
-- por si só: a política de DELETE continua valendo para clientes.
create or replace function private.mark_space_deletion()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $function$
begin
  perform pg_catalog.set_config(
    'mural.deleting_space_id',
    old.id::text,
    true
  );
  return old;
end;
$function$;

-- Defesa em profundidade: o criador do espaço não pode ser removido de
-- space_members. A política de DELETE já impede o caso normal; este trigger
-- cobre chamadas com privilégios elevados (service_role) ou políticas futuras.
--
-- Durante a exclusão do espaço, o trigger private.mark_space_deletion (BEFORE
-- DELETE em spaces) registra o id do espaço; a remoção em cascata da
-- associação do criador é então permitida.
create or replace function private.prevent_creator_membership_removal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  space_creator uuid;
  deleting_space_id text;
begin
  deleting_space_id := pg_catalog.current_setting(
    'mural.deleting_space_id',
    true
  );

  if deleting_space_id = old.space_id::text then
    return old;
  end if;

  select s.created_by
    into space_creator
    from public.spaces as s
    where s.id = old.space_id;

  if space_creator = old.user_id then
    raise exception using
      errcode = 'P0001',
      message = 'O criador do espaço não pode ser removido; transfira a propriedade ou exclua o espaço.';
  end if;

  return old;
end;
$function$;

-- -----------------------------------------------------------------------------
-- 5. Triggers
-- -----------------------------------------------------------------------------

create trigger spaces_immutable_columns
  before update on public.spaces
  for each row
  execute function private.enforce_immutable_columns('id', 'created_by', 'created_at');

create trigger spaces_mark_deletion
  before delete on public.spaces
  for each row
  execute function private.mark_space_deletion();

create trigger space_members_immutable_columns
  before update on public.space_members
  for each row
  execute function private.enforce_immutable_columns('space_id', 'user_id', 'joined_at');

create trigger space_members_prevent_creator_removal
  before delete on public.space_members
  for each row
  execute function private.prevent_creator_membership_removal();

create trigger cards_immutable_columns
  before update on public.cards
  for each row
  execute function private.enforce_immutable_columns('id', 'space_id', 'created_by', 'created_at');

create trigger cards_set_updated_at
  before update on public.cards
  for each row
  execute function private.set_updated_at();

-- -----------------------------------------------------------------------------
-- 6. RLS
-- -----------------------------------------------------------------------------
-- space_members é a fonte de acesso: todas as operações de leitura/escrita
-- exigem associação. O criador recebe apenas permissões administrativas
-- adicionais (excluir o espaço e adicionar/remover participantes), sempre
-- combinadas com a associação.
--
-- Não use FORCE ROW LEVEL SECURITY: as funções SECURITY DEFINER dependem do
-- owner ignorar RLS para consultar space_members/spaces sem recursão.

alter table public.spaces enable row level security;
alter table public.space_members enable row level security;
alter table public.cards enable row level security;

-- spaces ---------------------------------------------------------------------

create policy spaces_select_member
  on public.spaces
  for select
  to authenticated
  using (private.is_space_member(id));

-- Não existe política de INSERT em spaces. A criação é feita exclusivamente
-- pela RPC public.create_space(text), que cria espaço + associação de owner
-- na mesma transação. Um INSERT direto de authenticated falha com 42501.

create policy spaces_update_member
  on public.spaces
  for update
  to authenticated
  using (private.is_space_member(id))
  with check (private.is_space_member(id));

create policy spaces_delete_creator
  on public.spaces
  for delete
  to authenticated
  using (
    created_by = (select auth.uid())
    and private.is_space_member(id)
  );

-- space_members --------------------------------------------------------------

create policy space_members_select_member
  on public.space_members
  for select
  to authenticated
  using (private.is_space_member(space_id));

-- Nesta prova, somente o criador adiciona participantes. A versão definitiva
-- usará convite/RPC; este INSERT direto é uma simulação de aceite de convite.
--
-- O criador não pode se adicionar (já é owner pela RPC) nem adicionar outra
-- pessoa como owner. Ninguém se adiciona a espaço alheio.
create policy space_members_insert_creator_adds_member
  on public.space_members
  for insert
  to authenticated
  with check (
    role = 'member'
    and user_id <> (select auth.uid())
    and private.is_space_creator(space_id)
    and private.is_space_member(space_id)
  );

-- Criador remove qualquer um, exceto a própria linha; member só pode sair.
-- Não existe política de UPDATE: alteração de papel/transferência de
-- propriedade fica fora desta prova.
create policy space_members_delete_creator_or_self_leave
  on public.space_members
  for delete
  to authenticated
  using (
    case
      when private.is_space_creator(space_id)
        and private.is_space_member(space_id)
        then user_id <> (select auth.uid())
      else
        user_id = (select auth.uid())
    end
  );

-- cards ----------------------------------------------------------------------

create policy cards_select_member
  on public.cards
  for select
  to authenticated
  using (private.is_space_member(space_id));

create policy cards_insert_member
  on public.cards
  for insert
  to authenticated
  with check (
    private.is_space_member(space_id)
    and created_by = (select auth.uid())
  );

create policy cards_update_member
  on public.cards
  for update
  to authenticated
  using (private.is_space_member(space_id))
  with check (private.is_space_member(space_id));

create policy cards_delete_member
  on public.cards
  for delete
  to authenticated
  using (private.is_space_member(space_id));

-- -----------------------------------------------------------------------------
-- 7. RPC transacional de criação de espaço
-- -----------------------------------------------------------------------------
-- A função recebe apenas o nome. created_by e owner são derivados de
-- auth.uid(); o cliente não pode informar outro criador ou proprietário.
--
-- SECURITY DEFINER + owner alinhado ao owner das tabelas: os dois INSERTs
-- ignoram RLS e rodam na mesma transação. Se o segundo falhar, o primeiro é
-- desfeito.

create or replace function public.create_space(space_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  normalized_name text;
  new_space_id uuid;
  current_user_id uuid;
begin
  current_user_id := auth.uid();

  if current_user_id is null then
    raise exception using
      errcode = '42501',
      message = 'É necessário estar autenticado para criar um espaço.';
  end if;

  normalized_name := pg_catalog.btrim(space_name);

  if normalized_name is null
     or pg_catalog.char_length(normalized_name) = 0 then
    raise exception using
      errcode = '22023',
      message = 'O nome do espaço é obrigatório.';
  end if;

  if pg_catalog.char_length(normalized_name) > 120 then
    raise exception using
      errcode = '22023',
      message = 'O nome do espaço deve ter no máximo 120 caracteres.';
  end if;

  insert into public.spaces (name, created_by)
  values (normalized_name, current_user_id)
  returning id into new_space_id;

  insert into public.space_members (space_id, user_id, role)
  values (new_space_id, current_user_id, 'owner');

  return new_space_id;
end;
$function$;

comment on function public.create_space(text) is
  'Cria espaço e associação de owner do usuário autenticado na mesma transação. Não aceita criador/proprietário do cliente.';

-- -----------------------------------------------------------------------------
-- 8. Alinhamento de owner das funções SECURITY DEFINER
-- -----------------------------------------------------------------------------
-- Não assumimos que o owner se chama postgres. As funções SECURITY DEFINER
-- precisam pertencer ao owner das tabelas (ou a um role com BYPASSRLS) para
-- consultar space_members/spaces sem RLS. Se o owner atual não puder ser
-- alterado, a migração falha com mensagem clara em vez de deixar políticas
-- quebradas.
--
-- Também verificamos FORCE RLS: se estiver habilitado, o owner deixa de
-- ignorar RLS e as funções não funcionam como esperado.

do $function_owner$
declare
  table_owner name;
  function_owner name;
  target_function regprocedure;
  function_signature text;
begin
  select pg_catalog.pg_get_userbyid(c.relowner)
    into table_owner
    from pg_catalog.pg_class as c
    where c.oid = 'public.spaces'::regclass;

  if exists (
    select 1
    from pg_catalog.pg_class as c
    where c.oid in (
      'public.spaces'::regclass,
      'public.space_members'::regclass,
      'public.cards'::regclass
    )
      and c.relforcerowsecurity
  ) then
    raise exception
      'FORCE ROW LEVEL SECURITY está habilitado. As funções SECURITY DEFINER desta prova precisam que o owner ignore RLS.';
  end if;

  -- O owner das tabelas precisa de USAGE/CREATE no schema private para
  -- receber a propriedade das funções e poder acessá-las.
  execute pg_catalog.format(
    'grant usage, create on schema private to %I',
    table_owner
  );

  foreach function_signature in array array[
    'private.is_space_member(uuid)',
    'private.is_space_creator(uuid)',
    'private.prevent_creator_membership_removal()',
    'public.create_space(text)'
  ] loop
    target_function := function_signature::regprocedure;

    select pg_catalog.pg_get_userbyid(p.proowner)
      into function_owner
      from pg_catalog.pg_proc as p
      where p.oid = target_function;

    if function_owner <> table_owner then
      execute pg_catalog.format(
        'alter function %s owner to %I',
        target_function,
        table_owner
      );
    end if;
  end loop;
end;
$function_owner$;

-- -----------------------------------------------------------------------------
-- 9. Privilégios
-- -----------------------------------------------------------------------------
-- A Data API usa os roles anon/authenticated. No Supabase, tabelas novas em
-- public podem herdar TODOS os privilégios para anon/authenticated (inclusive
-- TRUNCATE, que ignora RLS). Revogamos de ambos e devolvemos apenas o
-- necessário para authenticated.

revoke all
  on table public.spaces, public.space_members, public.cards
  from anon, authenticated;

grant select, insert, update, delete
  on table public.spaces, public.space_members, public.cards
  to authenticated;

-- Funções: revogamos de public, anon e authenticated antes de conceder apenas
-- o necessário. Isso remove grants diretos que possam vir dos default
-- privileges do Supabase, não apenas o grant implícito a PUBLIC. As funções de
-- trigger permanecem sem EXECUTE para os roles do cliente (ver abaixo).

revoke all on function private.is_space_member(uuid)
  from public, anon, authenticated;
revoke all on function private.is_space_creator(uuid)
  from public, anon, authenticated;
revoke all on function private.enforce_immutable_columns()
  from public, anon, authenticated;
revoke all on function private.set_updated_at()
  from public, anon, authenticated;
revoke all on function private.mark_space_deletion()
  from public, anon, authenticated;
revoke all on function private.prevent_creator_membership_removal()
  from public, anon, authenticated;
revoke all on function public.create_space(text)
  from public, anon, authenticated;

grant execute on function private.is_space_member(uuid) to authenticated;
grant execute on function private.is_space_creator(uuid) to authenticated;
grant execute on function public.create_space(text) to authenticated;

-- Funções de trigger (enforce_immutable_columns, set_updated_at,
-- mark_space_deletion e prevent_creator_membership_removal) não recebem
-- EXECUTE para anon/authenticated. O PostgreSQL não verifica EXECUTE no
-- disparo do trigger; a permissão só é exigida ao criar o trigger, feito pelo
-- owner da tabela nesta migração. O owner mantém os privilégios implicitamente.

-- -----------------------------------------------------------------------------
-- 10. Publicação de replicação para o PowerSync
-- -----------------------------------------------------------------------------
-- A publicação é intencionalmente restrita às três tabelas da prova. Não usar
-- FOR ALL TABLES: o PowerSync lê todo o WAL publicado, mesmo de tabelas fora
-- das Sync Streams.
--
-- O role de replicação (powersync_role) precisa de REPLICATION BYPASSRLS e
-- GRANT SELECT nestas tabelas. Isso é configurado manualmente, fora da
-- migração, para não versionar senha. Ver supabase/README.md.
--
-- Publicações pré-existentes NÃO são alteradas silenciosamente: se houver
-- FOR ALL TABLES, FOR TABLES IN SCHEMA, tabelas extras, row filter, lista de
-- colunas ou opções de DML incompatíveis, a migração falha e pede ajuste
-- manual.

do $publication$
declare
  has_schema_publication boolean := false;
  has_row_filter_or_columns boolean := false;
begin
  if not exists (
    select 1 from pg_catalog.pg_publication where pubname = 'powersync'
  ) then
    execute 'create publication powersync';
  end if;

  if exists (
    select 1
    from pg_catalog.pg_publication
    where pubname = 'powersync'
      and puballtables
  ) then
    raise exception
      'A publicação powersync já existe com FOR ALL TABLES. Ajuste-a manualmente para publicar apenas spaces, space_members e cards.';
  end if;

  -- Publicação por schema (FOR TABLES IN SCHEMA) também amplia o escopo para
  -- tabelas futuras. pg_publication_namespace existe no PG 15+; o bloco usa
  -- SQL dinâmico para não quebrar em versões anteriores.
  if pg_catalog.to_regclass('pg_catalog.pg_publication_namespace') is not null then
    execute $sql$
      select exists (
        select 1
        from pg_catalog.pg_publication_namespace as pn
        join pg_catalog.pg_publication as p on p.oid = pn.pnpubid
        where p.pubname = 'powersync'
      )
    $sql$ into has_schema_publication;

    if has_schema_publication then
      raise exception
        'A publicação powersync usa FOR TABLES IN SCHEMA. Substitua por uma publicação explícita com apenas spaces, space_members e cards.';
    end if;
  end if;

  if exists (
    select 1
    from pg_catalog.pg_publication_tables
    where pubname = 'powersync'
      and not (
        schemaname = 'public'
        and tablename in ('spaces', 'space_members', 'cards')
      )
  ) then
    raise exception
      'A publicação powersync já contém outras tabelas. Remova-as antes de rodar esta migração.';
  end if;

  -- Row filters e listas de colunas (PG 15+) reduzem o conjunto replicado e
  -- não são compatíveis com o PowerSync. Os catálogos só expõem prqual/prattrs
  -- a partir do PG 15; em versões anteriores o recurso não existe.
  if exists (
    select 1
    from pg_catalog.pg_attribute
    where attrelid = 'pg_catalog.pg_publication_rel'::regclass
      and attname in ('prqual', 'prattrs')
      and attnum > 0
      and not attisdropped
  ) then
    execute $sql$
      select exists (
        select 1
        from pg_catalog.pg_publication_rel as pr
        join pg_catalog.pg_publication as p on p.oid = pr.prpubid
        where p.pubname = 'powersync'
          and (pr.prqual is not null or pr.prattrs is not null)
      )
    $sql$ into has_row_filter_or_columns;

    if has_row_filter_or_columns then
      raise exception
        'A publicação powersync usa row filter ou lista de colunas em alguma tabela. Remova esses filtros: o PowerSync precisa replicar as colunas completas das três tabelas.';
    end if;
  end if;

  if exists (
    select 1
    from pg_catalog.pg_publication
    where pubname = 'powersync'
      and (not pubinsert or not pubupdate or not pubdelete)
  ) then
    raise exception
      'A publicação powersync precisa publicar INSERT, UPDATE e DELETE para o PowerSync. Ajuste as opções da publicação manualmente.';
  end if;

  if exists (
    select 1
    from pg_catalog.pg_publication
    where pubname = 'powersync'
      and pubtruncate
  ) then
    raise warning
      'A publicação powersync publica TRUNCATE (padrão do PostgreSQL). O aplicativo não usa TRUNCATE; nenhuma ação necessária.';
  end if;
end;
$publication$;

do $publication_tables$
declare
  target_table text;
begin
  foreach target_table in array array['spaces', 'space_members', 'cards'] loop
    if not exists (
      select 1
      from pg_catalog.pg_publication_tables
      where pubname = 'powersync'
        and schemaname = 'public'
        and tablename = target_table
    ) then
      execute pg_catalog.format(
        'alter publication powersync add table public.%I',
        target_table
      );
    end if;
  end loop;
end;
$publication_tables$;

do $publication_postcheck$
begin
  if (select count(*)
      from pg_catalog.pg_publication_tables
      where pubname = 'powersync'
        and schemaname = 'public'
        and tablename in ('spaces', 'space_members', 'cards')) <> 3 then
    raise exception
      'A publicação powersync não contém exatamente spaces, space_members e cards após a migração.';
  end if;

  if exists (
    select 1
    from pg_catalog.pg_publication_tables
    where pubname = 'powersync'
      and not (
        schemaname = 'public'
        and tablename in ('spaces', 'space_members', 'cards')
      )
  ) then
    raise exception
      'A publicação powersync contém tabelas fora do escopo após a migração.';
  end if;
end;
$publication_postcheck$;

-- Logical replication exige chave primária e REPLICA IDENTITY compatível com
-- UPDATE/DELETE. As três tabelas usam a PK (default), o que é suficiente.
do $replication_identity$
declare
  target_table regclass;
begin
  foreach target_table in array array[
    'public.spaces'::regclass,
    'public.space_members'::regclass,
    'public.cards'::regclass
  ] loop
    if not exists (
      select 1
      from pg_catalog.pg_index
      where indrelid = target_table
        and indisprimary
    ) then
      raise exception
        'A tabela % precisa de chave primária para replicação lógica.',
        target_table;
    end if;

    if exists (
      select 1
      from pg_catalog.pg_class
      where oid = target_table
        and relreplident = 'n'
    ) then
      raise exception
        'A tabela % está com REPLICA IDENTITY NOTHING; o PowerSync não conseguiria aplicar UPDATE/DELETE.',
        target_table;
    end if;
  end loop;
end;
$replication_identity$;

do $wal_level$
declare
  current_wal_level text;
begin
  current_wal_level := pg_catalog.current_setting('wal_level');

  if current_wal_level <> 'logical' then
    raise exception
      'wal_level atual é %, mas o PowerSync exige logical.',
      current_wal_level;
  end if;
end;
$wal_level$;

-- Recarrega o schema cache do PostgREST para expor a nova RPC.
notify pgrst, 'reload schema';
