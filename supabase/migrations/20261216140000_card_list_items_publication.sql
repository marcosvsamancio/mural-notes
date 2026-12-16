-- =============================================================================
-- Tarefa 8.3 (Fatia B, Entrega 2) — Publicação PostgreSQL explícita de
-- `card_list_items` para o PowerSync e privilégio mínimo do papel de
-- replicação.
--
-- Escopo LOCAL (nenhuma operação remota):
--   * adiciona SOMENTE public.card_list_items à publicação `powersync`,
--     mantendo a lista explícita (nunca FOR ALL TABLES / FOR TABLES IN
--     SCHEMA) e sem row filter/lista de colunas;
--   * exige que a publicação já contenha exatamente as tabelas anteriores
--     (`spaces`, `space_members`, `cards`) ou já a nova tabela, e falha se
--     houver tabela extra, opção DML incompatível ou filtros;
--   * concede apenas SELECT em public.card_list_items ao papel de replicação
--     `powersync_role`, se ele existir. O role/senha continuam sendo criados
--     manualmente e nunca são versionados.
--
-- `card_activity` e `user_activity_state` (D3) NÃO são publicados.
-- =============================================================================

do $publication_scope$
declare
  has_schema_publication boolean := false;
  has_row_filter_or_columns boolean := false;
  expected_tables text[] := array['spaces', 'space_members', 'cards', 'card_list_items'];
begin
  if not exists (
    select 1 from pg_catalog.pg_publication where pubname = 'powersync'
  ) then
    raise exception
      'A publicação powersync não existe. Aplique a migration da POC antes desta migration.';
  end if;

  if exists (
    select 1 from pg_catalog.pg_publication
    where pubname = 'powersync' and puballtables
  ) then
    raise exception
      'A publicação powersync usa FOR ALL TABLES. Substitua por uma publicação explícita com spaces, space_members, cards e card_list_items.';
  end if;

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
        'A publicação powersync usa FOR TABLES IN SCHEMA. Substitua por uma publicação explícita com spaces, space_members, cards e card_list_items.';
    end if;
  end if;

  if exists (
    select 1
    from pg_catalog.pg_publication_tables
    where pubname = 'powersync'
      and not (schemaname = 'public' and tablename = any (expected_tables))
  ) then
    raise exception
      'A publicação powersync já contém tabelas fora do escopo da Fatia B. Remova-as antes de aplicar esta migration.';
  end if;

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
        'A publicação powersync usa row filter ou lista de colunas. O PowerSync precisa replicar as colunas completas das tabelas publicadas.';
    end if;
  end if;

  if exists (
    select 1
    from pg_catalog.pg_publication
    where pubname = 'powersync'
      and (not pubinsert or not pubupdate or not pubdelete)
  ) then
    raise exception
      'A publicação powersync precisa publicar INSERT, UPDATE e DELETE. Ajuste as opções da publicação manualmente.';
  end if;
end;
$publication_scope$;

do $publication_add$
begin
  if not exists (
    select 1
    from pg_catalog.pg_publication_tables
    where pubname = 'powersync'
      and schemaname = 'public'
      and tablename = 'card_list_items'
  ) then
    alter publication powersync add table public.card_list_items;
  end if;
end;
$publication_add$;

do $publication_postcheck$
declare
  expected_tables text[] := array['spaces', 'space_members', 'cards', 'card_list_items'];
begin
  if (select count(*)
      from pg_catalog.pg_publication_tables
      where pubname = 'powersync'
        and schemaname = 'public'
        and tablename = any (expected_tables)) <> 4 then
    raise exception
      'A publicação powersync não contém exatamente spaces, space_members, cards e card_list_items após a migration.';
  end if;

  if exists (
    select 1
    from pg_catalog.pg_publication_tables
    where pubname = 'powersync'
      and not (schemaname = 'public' and tablename = any (expected_tables))
  ) then
    raise exception
      'A publicação powersync contém tabelas fora do escopo após a migration.';
  end if;
end;
$publication_postcheck$;

-- Logical replication exige REPLICA IDENTITY compatível. A PK de
-- card_list_items (id) já é suficiente; não alteramos tabelas anteriores.
do $replication_identity$
begin
  if not exists (
    select 1
    from pg_catalog.pg_index
    where indrelid = 'public.card_list_items'::regclass
      and indisprimary
  ) then
    raise exception
      'card_list_items precisa de chave primária para replicação lógica.';
  end if;
end;
$replication_identity$;

-- Privilégio mínimo de replicação: somente SELECT, e somente se o role já
-- existir. A criação do role e a senha permanecem manuais (README).
do $replication_grant$
begin
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'powersync_role') then
    revoke all on table public.card_list_items from powersync_role;
    grant select on table public.card_list_items to powersync_role;
  end if;
end;
$replication_grant$;

notify pgrst, 'reload schema';
