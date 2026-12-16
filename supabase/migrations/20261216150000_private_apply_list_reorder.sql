-- =============================================================================
-- Tarefa 8.3 (Fatia B — Etapa 1) — Correção da arquitetura da reordenação.
--
-- Problema corrigido:
--   `public.reorder_list_items` gerenciava seu próprio recibo em
--   `public.mutation_receipts`. Como `public.upload_crud_transaction` insere
--   o recibo da transação externa antes de processar as entradas, chamar
--   `reorder_list_items` com o mesmo `operation_id` na mesma transação
--   causaria falso positivo de operação já processada (`v_inserted = 0`) e
--   não aplicaria a reordenação.
--
-- Arquitetura corrigida (somente esta migration; anteriores intocadas):
--   * `public.upload_crud_transaction` permanece como única responsável pelo
--     recibo da transação em `public.mutation_receipts`;
--   * `private.apply_list_reorder(...)` concentra validação de autorização,
--     tipo `list` imutável, tombstones, locks na ordem global
--     (espaço FOR KEY SHARE -> cartão FOR UPDATE -> advisory cards:<id>),
--     permutação exata e atualização atômica 0..n-1, SEM tocar em
--     `mutation_receipts` nem receber `operation_id`;
--   * `public.reorder_list_items` é removida com segurança;
--   * `private.apply_list_reorder` tem EXECUTE revogado de public, anon,
--     authenticated e service_role (somente owner / SECURITY DEFINER do
--     backend podem invocá-la).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Função interna de reordenação (sem idempotência própria)
-- -----------------------------------------------------------------------------

create or replace function private.apply_list_reorder(
  p_actor_id uuid,
  p_card_id uuid,
  p_ordered_item_ids uuid[],
  p_expected_space_id uuid default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_space_id uuid;
  v_card_space_id uuid;
  v_card_type text;
  v_card_found boolean;
  v_given_count integer;
  v_distinct_count integer;
  v_expected_count integer;
  v_updated integer;
begin
  -- Identidade do ator vem do chamador backend (derivado do JWT validado).
  if p_actor_id is null then
    raise exception using errcode = '42501', message = 'NOT_AUTHENTICATED';
  end if;

  if p_card_id is null
     or p_ordered_item_ids is null
     or (pg_catalog.array_ndims(p_ordered_item_ids) is not null
         and pg_catalog.array_ndims(p_ordered_item_ids) <> 1) then
    raise exception using errcode = '22023', message = 'INVALID_REORDER';
  end if;

  if exists (
    select 1 from unnest(p_ordered_item_ids) as u(id) where u.id is null
  ) then
    raise exception using errcode = '22023', message = 'INVALID_REORDER';
  end if;

  -- Resolve o espaço sem lock prévio para preservar a ordem global
  -- espaço -> cartão -> advisory. Fallback em tombstone de cartão evita
  -- vazar existência para não membros.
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

  if p_expected_space_id is not null
     and v_space_id is distinct from p_expected_space_id then
    raise exception using errcode = '42501', message = 'NOT_MEMBER';
  end if;

  if not exists (
    select 1 from public.space_members as m
    where m.space_id = v_space_id and m.user_id = p_actor_id
  ) then
    raise exception using errcode = '42501', message = 'NOT_MEMBER';
  end if;

  -- Locks na ordem global (§3.6):
  --   (1) espaço FOR KEY SHARE (compatível com lock já obtido pela
  --       transação externa e não serializa cartões distintos do espaço);
  --   (2) cartão FOR UPDATE (serializa reordenações, inserções de itens,
  --       exclusão de itens e exclusão do cartão);
  --   (3) advisory lock cards:<card_id>.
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

  perform private.acquire_entity_lock('cards', p_card_id);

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

  -- Revalidação sob os locks.
  if not exists (
    select 1 from public.space_members as m
    where m.space_id = v_space_id and m.user_id = p_actor_id
  ) then
    raise exception using errcode = '42501', message = 'NOT_MEMBER';
  end if;

  if v_card_space_id is distinct from v_space_id
     or (p_expected_space_id is not null
         and v_card_space_id is distinct from p_expected_space_id) then
    raise exception using errcode = '42501', message = 'NOT_MEMBER';
  end if;

  if exists (
    select 1 from public.sync_tombstones as t
    where (t.entity_type = 'cards' and t.entity_id = p_card_id)
       or (t.entity_type = 'spaces' and t.entity_id = v_space_id)
  ) then
    raise exception using errcode = 'P0001', message = 'ENTITY_DELETED';
  end if;

  -- Imutabilidade do tipo: somente cartões `list` podem ser reordenados.
  if v_card_type is distinct from 'list' then
    raise exception using errcode = 'P0001', message = 'CARD_TYPE_MISMATCH';
  end if;

  -- Permutação exata do conjunto atual de itens do cartão.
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

  -- Atualização atômica: posições sequenciais 0..n-1. UNIQUE DEFERRABLE
  -- INITIALLY DEFERRED permite colisões temporárias; trigger updated_at
  -- grava o timestamp do servidor.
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

  return v_updated;
end;
$function$;

comment on function private.apply_list_reorder(uuid, uuid, uuid[], uuid) is
  'Lógica interna de reordenação atômica de card_list_items (sem recibo nem operation_id): locks espaço->cartão->advisory, validação de membership/tombstone/tipo list e permutação exata 0..n-1. Uso exclusivo do backend dentro da transação externa.';

revoke all on function private.apply_list_reorder(uuid, uuid, uuid[], uuid)
  from public, anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 2. Remoção segura da RPC pública anterior e atualização de comentário
-- -----------------------------------------------------------------------------

drop function if exists public.reorder_list_items(uuid, uuid, uuid[], uuid);
drop function if exists public.reorder_list_items(uuid, uuid[], uuid);

comment on column public.card_list_items.position is
  'Ordem persistida no cartão (>= 0). Ignora a posição provisória do cliente; atribuída pelo servidor (MAX+1) ou definida por private.apply_list_reorder dentro de upload_crud_transaction.';

-- -----------------------------------------------------------------------------
-- 3. Alinhamento de owner da função SECURITY DEFINER e guarda de FORCE RLS
-- -----------------------------------------------------------------------------

do $function_owner$
declare
  table_owner name;
  function_owner name;
  target_function regprocedure;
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

  target_function := 'private.apply_list_reorder(uuid, uuid, uuid[], uuid)'::regprocedure;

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
end;
$function_owner$;

notify pgrst, 'reload schema';
