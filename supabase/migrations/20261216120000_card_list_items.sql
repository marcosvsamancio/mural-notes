-- =============================================================================
-- Tarefa 8.3 (Fatia B, Entrega 1) — Tabela `card_list_items`, reordenação
-- atômica/idempotente e proteções de integridade/segurança.
--
-- Escopo desta entrega (LOCAL):
--   * public.card_list_items conforme especificação v1.1.0 §2.7;
--   * PK UUID sem default (identidade gerada pelo cliente);
--   * FK composta (card_id, space_id) -> cards(id, space_id) ON DELETE CASCADE;
--   * UNIQUE (card_id, position) DEFERRABLE INITIALLY DEFERRED;
--   * CHECK de texto (não vazio após btrim, <= 2000) e position >= 0;
--   * índices de consulta/sincronização;
--   * triggers de imutabilidade (id, card_id, space_id, created_at),
--     updated_at do servidor e guarda do pai type='list';
--   * atribuição da posição inicial pelo servidor:
--       COALESCE(MAX(position), -1) + 1, sob lock do cartão, ignorando a
--       posição provisória enviada pelo cliente;
--   * RLS: SELECT apenas para membros via private.is_space_member; escrita
--     direta do cliente revogada (fluxo é o upload/RPC do servidor);
--   * RPC public.reorder_list_items(p_card_id, p_ordered_item_ids,
--     p_operation_id) — SECURITY DEFINER, identidade auth.uid(), locks na
--     ordem global (espaço FOR KEY SHARE -> cartão FOR UPDATE), validação de
--     permutação exata, gravação atômica, recibo em mutation_receipts;
--   * tombstones: o CHECK existente de sync_tombstones já cobre
--     'card_list_items'; nenhuma alteração nesse contrato é necessária.
--
-- Fora do escopo (Entrega 2): alterar upload_crud_transaction, publicação,
-- Sync Streams, schema local PowerSync, Edge Function ou UI.
-- Nenhuma alteração remota é feita por este arquivo.
--
-- Contrato SQL acordado para a Entrega 2 (criação de lista + itens iniciais):
--   * a criação de um cartão `list` com itens iniciais é UMA operação lógica
--     de upload (mesmo operation_id/recibo), não um caminho paralelo de
--     escrita nem uma sequência de transações independentes;
--   * a transação deve inserir o cartão `list` e todos os itens iniciais na
--     MESMA transação do upload, sob o lock do cartão (ordem global §3.6);
--   * cada item inicial recebe posição 0..k-1 pela ordem das entradas da
--     operação (o trigger BEFORE INSERT já atribui MAX+1 sob o lock do
--     cartão, ignorando a posição provisória do cliente);
--   * qualquer item inválido (texto/CHECK, pai não-list, espaço divergente,
--     id tombstonado) deve rejeitar a operação inteira dentro da
--     subtransação do uploader: recibo, cartão e TODOS os itens são
--     desfeitos — nunca pode persistir cartão remoto sem seus itens;
--   * replay do mesmo operation_id retorna alreadyProcessed sem reaplicar
--     nem criar cartão parcial. A implementação fica para a Entrega 2 em
--     public.upload_crud_transaction (whitelist ampliada), sem nova RPC de
--     escrita para itens.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Tabela
-- -----------------------------------------------------------------------------

create table if not exists public.card_list_items (
  id uuid primary key,
  card_id uuid not null,
  space_id uuid not null,
  text text not null,
  is_checked boolean not null default false,
  position integer not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint card_list_items_text_check
    check (btrim(text) <> '' and char_length(text) <= 2000),
  constraint card_list_items_position_check
    check (position >= 0),
  constraint card_list_items_card_space_fk
    foreign key (card_id, space_id)
    references public.cards (id, space_id) on delete cascade,
  constraint card_list_items_card_position_unique
    unique (card_id, position) deferrable initially deferred
);

comment on table public.card_list_items is
  'Itens de cartões Lista (spec §2.7). Posição inicial atribuída pelo servidor sob lock do cartão; escrita somente via upload/RPC backend.';

comment on column public.card_list_items.position is
  'Ordem persistida no cartão (>= 0). Ignora a posição provisória do cliente; atribuída pelo servidor (MAX+1) ou definida por reorder_list_items.';

-- O índice da UNIQUE (card_id, position) cobre a consulta ordenada e a
-- validação de permutação. Índice adicional por espaço para RLS/consultas
-- filtradas e para o filtro das Sync Streams (quando a tabela for publicada).
create index if not exists card_list_items_space_idx
  on public.card_list_items (space_id);

-- -----------------------------------------------------------------------------
-- 2. Funções de trigger (schema privado, sem EXECUTE para roles do cliente)
-- -----------------------------------------------------------------------------

-- Guarda do pai e atribuição server-side de posição/timestamps na inserção.
-- Locks na ordem global (§3.6): espaço FOR KEY SHARE -> cartão FOR UPDATE.
-- Serializa inserções concorrentes no mesmo cartão (posições distintas) e
-- inserção x reordenação x exclusão do cartão (sem deadlock por inversão).
create or replace function private.card_list_items_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_card_type text;
  v_card_found boolean;
  v_next_position integer;
begin
  -- (1) Espaço primeiro (FOR KEY SHARE): compatível com outras mutações
  -- comuns e incompatível com exclusão do espaço (FOR UPDATE).
  perform 1
  from public.spaces as s
  where s.id = new.space_id
  for key share;

  if not found then
    if exists (
      select 1 from public.sync_tombstones as t
      where t.entity_type = 'spaces' and t.entity_id = new.space_id
    ) or exists (
      select 1 from public.sync_tombstones as t
      where t.entity_type = 'cards' and t.entity_id = new.card_id
    ) then
      raise exception using errcode = 'P0001', message = 'ENTITY_DELETED';
    end if;
    raise exception using errcode = '23503',
      message = 'Espaço do item inexistente.';
  end if;

  -- (2) Cartão: FOR UPDATE serializa todas as escritas de itens/reordenação.
  select c.type
  into v_card_type
  from public.cards as c
  where c.id = new.card_id
    and c.space_id = new.space_id
  for update;

  v_card_found := found;

  -- (3) Advisory lock da entidade-alvo (item) na ordem global
  -- espaço -> cartão -> advisory, antes de consultar tombstone próprio.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('card_list_items:' || new.id::text, 0));

  if not v_card_found then
    if exists (
      select 1 from public.sync_tombstones as t
      where (t.entity_type = 'cards' and t.entity_id = new.card_id)
         or (t.entity_type = 'spaces' and t.entity_id = new.space_id)
    ) then
      raise exception using errcode = 'P0001', message = 'ENTITY_DELETED';
    end if;
    raise exception using errcode = '23503',
      message = 'Cartão pai inexistente ou em outro espaço.';
  end if;

  if exists (
    select 1 from public.sync_tombstones as t
    where t.entity_type = 'card_list_items' and t.entity_id = new.id
  ) then
    raise exception using errcode = 'P0001', message = 'ENTITY_DELETED';
  end if;

  if v_card_type is distinct from 'list' then
    raise exception using errcode = 'P0001', message = 'CARD_TYPE_MISMATCH';
  end if;

  -- Posição autoritativa: a posição enviada pelo cliente é ignorada.
  select coalesce(max(i.position), -1) + 1
  into v_next_position
  from public.card_list_items as i
  where i.card_id = new.card_id;

  new.position := v_next_position;
  new.created_at := pg_catalog.now();
  new.updated_at := pg_catalog.now();
  return new;
end;
$function$;

-- Guarda do pai em UPDATE que tente/cite card_id ou space_id. A imutabilidade
-- já rejeita mudança real; esta guarda mantém a validação de tipo sob lock e
-- defesa em profundidade (inclusive se um dia a imutabilidade for revista).
create or replace function private.card_list_items_guard_parent_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_card_type text;
begin
  perform 1
  from public.spaces as s
  where s.id = new.space_id
  for key share;

  if not found then
    if exists (
      select 1 from public.sync_tombstones as t
      where t.entity_type = 'spaces' and t.entity_id = new.space_id
    ) then
      raise exception using errcode = 'P0001', message = 'ENTITY_DELETED';
    end if;
    raise exception using errcode = '23503',
      message = 'Espaço do item inexistente.';
  end if;

  select c.type
  into v_card_type
  from public.cards as c
  where c.id = new.card_id
    and c.space_id = new.space_id
  for update;

  if not found then
    if exists (
      select 1 from public.sync_tombstones as t
      where (t.entity_type = 'cards' and t.entity_id = new.card_id)
         or (t.entity_type = 'spaces' and t.entity_id = new.space_id)
    ) then
      raise exception using errcode = 'P0001', message = 'ENTITY_DELETED';
    end if;
    raise exception using errcode = '23503',
      message = 'Cartão pai inexistente ou em outro espaço.';
  end if;

  if v_card_type is distinct from 'list' then
    raise exception using errcode = 'P0001', message = 'CARD_TYPE_MISMATCH';
  end if;

  return new;
end;
$function$;

-- -----------------------------------------------------------------------------
-- 3. Triggers
-- -----------------------------------------------------------------------------

drop trigger if exists card_list_items_immutable_columns on public.card_list_items;
create trigger card_list_items_immutable_columns
  before update on public.card_list_items
  for each row
  execute function private.enforce_immutable_columns(
    'id', 'card_id', 'space_id', 'created_at');

drop trigger if exists card_list_items_set_updated_at on public.card_list_items;
create trigger card_list_items_set_updated_at
  before update on public.card_list_items
  for each row
  execute function private.set_updated_at();

drop trigger if exists card_list_items_before_insert on public.card_list_items;
create trigger card_list_items_before_insert
  before insert on public.card_list_items
  for each row
  execute function private.card_list_items_before_insert();

drop trigger if exists card_list_items_parent_update_guard on public.card_list_items;
create trigger card_list_items_parent_update_guard
  before update of card_id, space_id on public.card_list_items
  for each row
  execute function private.card_list_items_guard_parent_update();

-- -----------------------------------------------------------------------------
-- 4. RLS e privilégios mínimos
-- -----------------------------------------------------------------------------

alter table public.card_list_items enable row level security;

drop policy if exists card_list_items_select_member on public.card_list_items;
create policy card_list_items_select_member
  on public.card_list_items
  for select
  to authenticated
  using (private.is_space_member(space_id));

-- Escrita direta do cliente revogada: não há políticas de INSERT/UPDATE/
-- DELETE; a escrita ocorre somente pelo upload/RPC do servidor. A função
-- SECURITY DEFINER private.is_space_member continua sendo a única fonte de
-- autorização de leitura.
revoke all on table public.card_list_items
  from public, anon, authenticated;
grant select on table public.card_list_items to authenticated;

revoke all on function private.card_list_items_before_insert()
  from public, anon, authenticated;
revoke all on function private.card_list_items_guard_parent_update()
  from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 5. RPC de reordenação (D2 aprovada)
-- -----------------------------------------------------------------------------

create or replace function public.reorder_list_items(
  p_card_id uuid,
  p_ordered_item_ids uuid[],
  p_operation_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_space_id uuid;
  v_card_space_id uuid;
  v_card_type text;
  v_card_found boolean;
  v_inserted integer;
  v_existing_result text;
  v_given_count integer;
  v_distinct_count integer;
  v_expected_count integer;
  v_updated integer;
begin
  -- 1) Identidade sempre derivada do JWT validado.
  if v_actor is null then
    raise exception using errcode = '42501', message = 'NOT_AUTHENTICATED';
  end if;

  -- Validação estrutural mínima (sem recibo em falha).
  if p_card_id is null
     or p_operation_id is null
     or p_ordered_item_ids is null then
    raise exception using errcode = '22023', message = 'INVALID_REORDER';
  end if;

  -- 2) Resolve o espaço sem lock para preservar a ordem global
  -- espaço -> cartão. Se o cartão já foi excluído, o tombstone permite
  -- reconhecer retentativa legítima sem revelar nada a não membro.
  select c.space_id
  into v_space_id
  from public.cards as c
  where c.id = p_card_id;

  if v_space_id is null then
    select t.space_id
    into v_space_id
    from public.sync_tombstones as t
    where t.entity_type = 'cards' and t.entity_id = p_card_id
    limit 1;
  end if;

  if v_space_id is null then
    raise exception using errcode = '42501', message = 'NOT_MEMBER';
  end if;

  if not exists (
    select 1 from public.space_members as m
    where m.space_id = v_space_id and m.user_id = v_actor
  ) then
    raise exception using errcode = '42501', message = 'NOT_MEMBER';
  end if;

  -- 3) Recibo primeiro: ponto de serialização idempotente na PK
  -- (actor_id, operation_id), igual ao contrato do uploader.
  insert into public.mutation_receipts (actor_id, operation_id, result)
  values (v_actor, p_operation_id, 'applied')
  on conflict (actor_id, operation_id) do nothing;

  get diagnostics v_inserted = row_count;

  if v_inserted = 0 then
    -- Reenvio/concorrência da mesma operação: nunca reaplica. Revalida a
    -- autorização atual antes de devolver o resultado mínimo.
    if not exists (
      select 1 from public.space_members as m
      where m.space_id = v_space_id and m.user_id = v_actor
    ) then
      raise exception using errcode = '42501', message = 'NOT_MEMBER';
    end if;

    select r.result
    into v_existing_result
    from public.mutation_receipts as r
    where r.actor_id = v_actor and r.operation_id = p_operation_id;

    return jsonb_build_object(
      'status', 'accepted',
      'operationId', p_operation_id,
      'alreadyProcessed', true,
      'result', coalesce(v_existing_result, 'applied'));
  end if;

  -- 4) Locks na ordem global: (1) espaço FOR KEY SHARE ->
  -- (2) cartão FOR UPDATE.
  perform 1
  from public.spaces as s
  where s.id = v_space_id
  for key share;

  if not found then
    raise exception using errcode = 'P0001', message = 'ENTITY_DELETED';
  end if;

  select c.space_id, c.type
  into v_card_space_id, v_card_type
  from public.cards as c
  where c.id = p_card_id
  for update;

  v_card_found := found;

  -- (3) Advisory lock da entidade (cartão) na ordem global
  -- espaço -> cartão -> advisory.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('cards:' || p_card_id::text, 0));

  if not v_card_found then
    if exists (
      select 1 from public.sync_tombstones as t
      where (t.entity_type = 'cards' and t.entity_id = p_card_id)
         or (t.entity_type = 'spaces' and t.entity_id = v_space_id)
    ) then
      raise exception using errcode = 'P0001', message = 'ENTITY_DELETED';
    end if;
    raise exception using errcode = '42501', message = 'NOT_MEMBER';
  end if;

  -- 3/5) Autorização atual revalidada e tombstones, já sob os locks.
  if not exists (
    select 1 from public.space_members as m
    where m.space_id = v_space_id and m.user_id = v_actor
  ) then
    raise exception using errcode = '42501', message = 'NOT_MEMBER';
  end if;

  if v_card_space_id is distinct from v_space_id then
    raise exception using errcode = '42501', message = 'NOT_MEMBER';
  end if;

  if exists (
    select 1 from public.sync_tombstones as t
    where (t.entity_type = 'cards' and t.entity_id = p_card_id)
       or (t.entity_type = 'spaces' and t.entity_id = v_space_id)
  ) then
    raise exception using errcode = 'P0001', message = 'ENTITY_DELETED';
  end if;

  if v_card_type is distinct from 'list' then
    raise exception using errcode = 'P0001', message = 'CARD_TYPE_MISMATCH';
  end if;

  -- 6) Permutação exata do conjunto atual de itens do cartão.
  if exists (
    select 1 from unnest(p_ordered_item_ids) as u(id) where u.id is null
  ) then
    raise exception using errcode = '22023', message = 'INVALID_REORDER';
  end if;

  v_given_count := coalesce(pg_catalog.cardinality(p_ordered_item_ids), 0);

  select count(distinct u.id)
  into v_distinct_count
  from unnest(p_ordered_item_ids) as u(id);

  select count(*)
  into v_expected_count
  from public.card_list_items as i
  where i.card_id = p_card_id;

  if v_given_count <> v_expected_count
     or v_distinct_count <> v_given_count then
    raise exception using errcode = '22023', message = 'INVALID_REORDER';
  end if;

  if exists (
    select 1
    from unnest(p_ordered_item_ids) as u(id)
    where not exists (
      select 1
      from public.card_list_items as i
      where i.id = u.id
        and i.card_id = p_card_id
        and i.space_id = v_space_id
    )
  ) then
    raise exception using errcode = '22023', message = 'INVALID_REORDER';
  end if;

  -- 7) Aplica a ordem completa atomicamente (posições 0..n-1). A constraint
  -- UNIQUE DEFERRABLE INITIALLY DEFERRED permite a colisão temporária; o
  -- trigger de updated_at grava o timestamp do servidor.
  update public.card_list_items as i
  set position = (u.ord - 1)::integer
  from unnest(p_ordered_item_ids) with ordinality as u(id, ord)
  where i.id = u.id
    and i.card_id = p_card_id
    and i.space_id = v_space_id;

  get diagnostics v_updated = row_count;

  if v_updated <> v_expected_count then
    raise exception using errcode = '22023', message = 'INVALID_REORDER';
  end if;

  return jsonb_build_object(
    'status', 'accepted',
    'operationId', p_operation_id,
    'alreadyProcessed', false,
    'result', 'applied');
end;
$function$;

comment on function public.reorder_list_items(uuid, uuid[], uuid) is
  'Reordenação atômica/idempotente dos itens de um cartão list (§3.3/§6): valida permutação exata sob lock espaço->cartão, posições 0..n-1, updated_at do servidor e recibo em mutation_receipts.';

revoke all on function public.reorder_list_items(uuid, uuid[], uuid)
  from public, anon, authenticated;
grant execute on function public.reorder_list_items(uuid, uuid[], uuid)
  to authenticated;

-- -----------------------------------------------------------------------------
-- 5.1. Alinhamento de owner das funções SECURITY DEFINER e guarda de FORCE RLS
-- -----------------------------------------------------------------------------
-- Segue o padrão da POC: funções SECURITY DEFINER pertencem ao owner da
-- tabela (ou role com BYPASSRLS) para consultar spaces/cards/space_members
-- sem RLS. Se o owner atual não puder ser alterado, a migração falha.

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
    where c.oid = 'public.card_list_items'::regclass;

  if exists (
    select 1
    from pg_catalog.pg_class as c
    where c.oid in (
      'public.spaces'::regclass,
      'public.space_members'::regclass,
      'public.cards'::regclass,
      'public.card_list_items'::regclass
    )
      and c.relforcerowsecurity
  ) then
    raise exception
      'FORCE ROW LEVEL SECURITY está habilitado. As funções SECURITY DEFINER da Fatia B precisam que o owner ignore RLS.';
  end if;

  execute pg_catalog.format(
    'grant usage, create on schema private to %I',
    table_owner
  );

  foreach function_signature in array array[
    'private.card_list_items_before_insert()',
    'private.card_list_items_guard_parent_update()',
    'public.reorder_list_items(uuid, uuid[], uuid)'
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
-- 6. Tombstones compatíveis
-- -----------------------------------------------------------------------------
-- O CHECK sync_tombstones_entity_type_check (migration 20261214210000) já
-- inclui 'card_list_items'. Nenhuma alteração no contrato de `cards` ou em
-- `sync_tombstones` é necessária nesta entrega; a escrita do tombstone de
-- item isolado ocorrerá na mesma transação da operação de upload (Entrega 2),
-- conforme D4 aprovada. O tombstone do cartão continua cobrindo seus filhos.

notify pgrst, 'reload schema';
