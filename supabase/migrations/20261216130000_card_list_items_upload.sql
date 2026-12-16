-- =============================================================================
-- Tarefa 8.3 (Fatia B, Entrega 2) — Upload de `card_list_items`, criação
-- atômica de lista + itens iniciais, exclusão individual com tombstone
-- próprio (D4), helper privado de advisory lock e endurecimento da RPC de
-- reordenação (D2).
--
-- Escopo LOCAL (nenhuma operação remota):
--   * amplia public.upload_crud_transaction com whitelist explícita para
--     `cards` e `card_list_items` (PUT/PATCH/DELETE);
--   * criação de cartão `list` + itens iniciais na MESMA operação lógica
--     (mesmo operation_id/recibo), cartão primeiro e itens depois sob lock
--     do cartão; trigger atribui posição MAX+1 na ordem das entradas;
--   * valida ator/membership/espaço/cartão pai `type='list'`, identidade e
--     recibos; imutabilidade de id/card_id/space_id/created_at; ignora
--     position do cliente; updated_at sempre do servidor;
--   * DELETE de item: remoção física + tombstone próprio `card_list_items`
--     na mesma transação lógica; tombstone do cartão continua cobrindo os
--     filhos por cascade;
--   * public.reorder_list_items agora recebe o ator validado pelo backend
--     (p_actor_id, derivado do JWT na Edge Function), é executável apenas
--     por service_role (sem EXECUTE para public/anon/authenticated);
--   * helper privado private.acquire_entity_lock(tipo, id) centraliza
--     pg_advisory_xact_lock(hashtextextended('<tipo>:' || id::text, 0)).
--
-- Fora do escopo: publicação/Sync Streams/schema local/UI (etapa seguinte).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Helper privado de advisory lock por entidade
-- -----------------------------------------------------------------------------

create or replace function private.acquire_entity_lock(
  p_entity_type text,
  p_entity_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if p_entity_type is null or btrim(p_entity_type) = '' or p_entity_id is null then
    raise exception using errcode = '22023', message = 'INVALID_ENTITY_LOCK';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_entity_type || ':' || p_entity_id::text, 0));
end;
$function$;

comment on function private.acquire_entity_lock(text, uuid) is
  'Advisory lock transacional por entidade na ordem global espaço -> cartão -> advisory: hashtextextended(<tipo>:<id>, 0). Uso somente backend/trigger.';

revoke all on function private.acquire_entity_lock(text, uuid)
  from public, anon, authenticated;

-- Reaplica o trigger de inserção de itens usando o helper centralizado
-- (mesmo comportamento da Entrega 1, sem advisory inline duplicado).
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

  select c.type
  into v_card_type
  from public.cards as c
  where c.id = new.card_id
    and c.space_id = new.space_id
  for update;

  v_card_found := found;

  perform private.acquire_entity_lock('card_list_items', new.id);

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

  -- Posição autoritativa: ignora a posição enviada pelo cliente.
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

-- -----------------------------------------------------------------------------
-- 2. RPC de reordenação endurecida (ator explícito do backend autorizado)
-- -----------------------------------------------------------------------------

-- Remove a assinatura antiga que derivava o ator de auth.uid(): um cliente
-- authenticated poderia chamá-la diretamente pelo PostgREST, contornando o
-- uploader/recibos/quarentena. A única porta de entrada é o backend
-- (Edge Function com service_role), que valida o JWT e passa p_actor_id.
drop function if exists public.reorder_list_items(uuid, uuid[], uuid);

create or replace function public.reorder_list_items(
  p_actor_id uuid,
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
  v_actor uuid := p_actor_id;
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
  if v_actor is null then
    raise exception using errcode = '42501', message = 'NOT_AUTHENTICATED';
  end if;

  if p_card_id is null
     or p_operation_id is null
     or p_ordered_item_ids is null then
    raise exception using errcode = '22023', message = 'INVALID_REORDER';
  end if;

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

  -- Recibo primeiro: ponto de serialização idempotente na PK
  -- (actor_id, operation_id), compartilhado com o uploader.
  insert into public.mutation_receipts (actor_id, operation_id, result)
  values (v_actor, p_operation_id, 'applied')
  on conflict (actor_id, operation_id) do nothing;

  get diagnostics v_inserted = row_count;

  if v_inserted = 0 then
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

  -- Locks na ordem global: espaço FOR KEY SHARE -> cartão FOR UPDATE ->
  -- advisory da entidade cartão.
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

comment on function public.reorder_list_items(uuid, uuid, uuid[], uuid) is
  'Reordenação atômica/idempotente chamada SOMENTE pelo backend autorizado (service_role) com ator derivado do JWT na Edge Function; valida permutação exata sob lock espaço->cartão->advisory, grava posições 0..n-1 e recibo em mutation_receipts.';

revoke all on function public.reorder_list_items(uuid, uuid, uuid[], uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.reorder_list_items(uuid, uuid, uuid[], uuid)
  to service_role;

-- -----------------------------------------------------------------------------
-- 3. Rotina transacional de upload ampliada (cards + card_list_items)
-- -----------------------------------------------------------------------------

create or replace function public.upload_crud_transaction(
  p_actor_id uuid,
  p_operation_id uuid,
  p_powersync_client_id text,
  p_crud_client_ids bigint[],
  p_routing_space_id uuid,
  p_entries jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_generic jsonb;
  v_expected uuid;
  v_inserted int;
  v_entry jsonb;
  v_op text;
  v_table text;
  v_id uuid;
  v_data jsonb;
  v_tx_space uuid := null;
  v_entry_space uuid;
  v_card_space uuid;
  v_card_type text;
  v_card_id uuid;
  v_card_found boolean;
  v_existed boolean;
  v_activity_done uuid[] := '{}';
  v_existing_result text;
  v_already_space uuid;
  v_card_type_value text;
  v_card_body text;
  v_item_text text;
  v_item_checked boolean;
  v_item_card_id uuid;
  v_item_space_id uuid;
begin
  v_generic := jsonb_build_object(
    'status', 'permanent-rejection',
    'code', 'rejected',
    'operationId', p_operation_id);

  if p_actor_id is null
     or p_operation_id is null
     or p_powersync_client_id is null
     or btrim(p_powersync_client_id) = ''
     or p_crud_client_ids is null
     or coalesce(array_length(p_crud_client_ids, 1), 0) = 0
     or exists (select 1 from unnest(p_crud_client_ids) as cid where cid <= 0)
     or p_entries is null
     or jsonb_typeof(p_entries) <> 'array'
     or jsonb_array_length(p_entries) = 0
     or jsonb_array_length(p_entries) <> coalesce(array_length(p_crud_client_ids, 1), 0)
  then
    return v_generic;
  end if;

  v_expected := private.derive_operation_id(
    p_actor_id::text, p_powersync_client_id, p_crud_client_ids);
  if v_expected is distinct from p_operation_id then
    return v_generic;
  end if;

  begin
    for v_entry in select value from jsonb_array_elements(p_entries) loop
      if jsonb_typeof(v_entry) <> 'object'
         or (v_entry ->> 'clientId') is null
         or (v_entry ->> 'clientId')::bigint is null
      then
        return v_generic;
      end if;
    end loop;
    if (select array_agg((value ->> 'clientId')::bigint order by ordinality)
          from jsonb_array_elements(p_entries) with ordinality) is distinct
       from p_crud_client_ids then
      return v_generic;
    end if;
  exception when others then
    return v_generic;
  end;

  begin
    insert into public.mutation_receipts (actor_id, operation_id, result)
    values (p_actor_id, p_operation_id, 'applied')
    on conflict do nothing;
    get diagnostics v_inserted = row_count;

    if v_inserted = 0 then
      v_already_space := p_routing_space_id;
      if v_already_space is null then
        select coalesce(c.space_id, (i.space_id))
        into v_already_space
        from jsonb_array_elements(p_entries) as e
        left join public.cards as c on c.id = (e ->> 'id')::uuid
        left join public.card_list_items as i on i.id = (e ->> 'id')::uuid
        where coalesce(c.space_id, i.space_id) is not null
        limit 1;
      end if;
      if v_already_space is null
         or not exists (select 1 from public.space_members as m
                        where m.space_id = v_already_space
                          and m.user_id = p_actor_id) then
        raise exception using errcode = 'P0001',
          message = 'MURAL_PERMANENT_REJECTION';
      end if;
      select result into v_existing_result
      from public.mutation_receipts
      where actor_id = p_actor_id and operation_id = p_operation_id;
      return jsonb_build_object(
        'status', 'accepted',
        'operationId', p_operation_id,
        'alreadyProcessed', true,
        'result', coalesce(v_existing_result, 'applied'));
    end if;

    for v_entry in select value from jsonb_array_elements(p_entries) loop
      v_op := v_entry ->> 'op';
      v_table := v_entry ->> 'table';
      if v_table is null
         or v_table not in ('cards', 'card_list_items')
         or v_op not in ('PUT', 'PATCH', 'DELETE')
         or (v_entry ->> 'id') is null then
        raise exception using errcode = 'P0001',
          message = 'MURAL_PERMANENT_REJECTION';
      end if;
      begin
        v_id := (v_entry ->> 'id')::uuid;
      exception when others then
        raise exception using errcode = 'P0001',
          message = 'MURAL_PERMANENT_REJECTION';
      end;
      v_data := v_entry -> 'opData';

      if v_table = 'cards' then
        if exists (select 1 from public.sync_tombstones as t
                   where t.entity_type = 'cards' and t.entity_id = v_id) then
          raise exception using errcode = 'P0001',
            message = 'MURAL_PERMANENT_REJECTION';
        end if;

        if v_op = 'PUT' then
          if v_data is null or jsonb_typeof(v_data) <> 'object'
             or (v_data ->> 'space_id') is null then
            raise exception using errcode = 'P0001',
              message = 'MURAL_PERMANENT_REJECTION';
          end if;
          begin
            v_entry_space := (v_data ->> 'space_id')::uuid;
          exception when others then
            raise exception using errcode = 'P0001',
              message = 'MURAL_PERMANENT_REJECTION';
          end;
        else
          select c.space_id into v_card_space from public.cards as c where c.id = v_id;
          if v_card_space is null then
            raise exception using errcode = 'P0001',
              message = 'MURAL_PERMANENT_REJECTION';
          end if;
          v_entry_space := v_card_space;
        end if;

        if v_tx_space is null then
          v_tx_space := v_entry_space;
          if not exists (select 1 from public.spaces as s
                         where s.id = v_tx_space for update) then
            raise exception using errcode = 'P0001',
              message = 'MURAL_PERMANENT_REJECTION';
          end if;
          if not exists (select 1 from public.space_members as m
                         where m.space_id = v_tx_space
                           and m.user_id = p_actor_id) then
            raise exception using errcode = 'P0001',
              message = 'MURAL_PERMANENT_REJECTION';
          end if;
        elsif v_entry_space is distinct from v_tx_space then
          raise exception using errcode = 'P0001',
            message = 'MURAL_PERMANENT_REJECTION';
        end if;

        if v_op = 'PUT' then
          select c.space_id into v_card_space from public.cards as c where c.id = v_id for update;
          v_existed := found;
          if v_existed and v_card_space is distinct from v_entry_space then
            raise exception using errcode = 'P0001',
              message = 'MURAL_PERMANENT_REJECTION';
          end if;
          perform private.acquire_entity_lock('cards', v_id);
          if exists (select 1 from public.sync_tombstones as t
                     where t.entity_type = 'cards' and t.entity_id = v_id) then
            raise exception using errcode = 'P0001',
              message = 'MURAL_PERMANENT_REJECTION';
          end if;
          if exists (select 1 from jsonb_object_keys(v_data) as k
                     where k not in ('space_id', 'type', 'title', 'body',
                                     'created_by', 'created_at', 'updated_at')) then
            raise exception using errcode = 'P0001',
              message = 'MURAL_PERMANENT_REJECTION';
          end if;
          v_card_type_value := coalesce(nullif(v_data ->> 'type', ''), 'text');
          if v_card_type_value = 'text' then
            v_card_body := coalesce(v_data ->> 'body', '');
          else
            if v_data ? 'body'
               and jsonb_typeof(v_data -> 'body') <> 'null'
               and (v_data ->> 'body') is not null
               and btrim(v_data ->> 'body') <> '' then
              raise exception using errcode = 'P0001',
                message = 'MURAL_PERMANENT_REJECTION';
            end if;
            v_card_body := null;
          end if;
          insert into public.cards (id, space_id, type, title, body, created_by)
          values (
            v_id,
            v_entry_space,
            v_card_type_value,
            coalesce(v_data ->> 'title', ''),
            v_card_body,
            p_actor_id)
          on conflict (id) do update set
            type = excluded.type,
            title = excluded.title,
            body = excluded.body;
          if not (v_id = any (v_activity_done)) then
            insert into public.card_activity (space_id, card_id, actor_id, activity_type)
            values (v_entry_space, v_id, p_actor_id,
                    case when v_existed then 'updated' else 'created' end);
            v_activity_done := v_activity_done || v_id;
          end if;

        elsif v_op = 'PATCH' then
          if v_data is null or jsonb_typeof(v_data) <> 'object'
             or (select count(*) from jsonb_object_keys(v_data)) = 0 then
            raise exception using errcode = 'P0001',
              message = 'MURAL_PERMANENT_REJECTION';
          end if;
          if exists (select 1 from jsonb_object_keys(v_data) as k
                     where k not in ('space_id', 'type', 'title', 'body',
                                     'created_by', 'created_at', 'updated_at')) then
            raise exception using errcode = 'P0001',
              message = 'MURAL_PERMANENT_REJECTION';
          end if;
          select c.space_id into v_card_space
          from public.cards as c where c.id = v_id for update;
          if not found or v_card_space is distinct from v_tx_space then
            raise exception using errcode = 'P0001',
              message = 'MURAL_PERMANENT_REJECTION';
          end if;
          perform private.acquire_entity_lock('cards', v_id);
          if exists (select 1 from public.sync_tombstones as t
                     where t.entity_type = 'cards' and t.entity_id = v_id) then
            raise exception using errcode = 'P0001',
              message = 'MURAL_PERMANENT_REJECTION';
          end if;
          if (v_data ? 'space_id' and (v_data ->> 'space_id') is distinct from v_card_space::text)
             or (v_data ? 'created_by' and (v_data ->> 'created_by') is distinct from p_actor_id::text) then
            raise exception using errcode = 'P0001',
              message = 'MURAL_PERMANENT_REJECTION';
          end if;
          if (v_data ? 'type' and (v_data ->> 'type') is null)
             or (v_data ? 'title' and (v_data ->> 'title') is null)
             or (v_data ? 'body' and (v_data ->> 'body') is null and (v_data ->> 'type') = 'text') then
            raise exception using errcode = 'P0001',
              message = 'MURAL_PERMANENT_REJECTION';
          end if;
          update public.cards as c set
            type = case when v_data ? 'type' then v_data ->> 'type' else c.type end,
            title = case when v_data ? 'title' then v_data ->> 'title' else c.title end,
            body = case when v_data ? 'body' then v_data ->> 'body' else c.body end
          where c.id = v_id;
          if not (v_id = any (v_activity_done)) then
            insert into public.card_activity (space_id, card_id, actor_id, activity_type)
            values (v_tx_space, v_id, p_actor_id, 'updated');
            v_activity_done := v_activity_done || v_id;
          end if;

        else
          select c.space_id into v_card_space
          from public.cards as c where c.id = v_id for update;
          if not found or v_card_space is distinct from v_tx_space then
            raise exception using errcode = 'P0001',
              message = 'MURAL_PERMANENT_REJECTION';
          end if;
          perform private.acquire_entity_lock('cards', v_id);
          if exists (select 1 from public.sync_tombstones as t
                     where t.entity_type = 'cards' and t.entity_id = v_id) then
            raise exception using errcode = 'P0001',
              message = 'MURAL_PERMANENT_REJECTION';
          end if;
          delete from public.cards as c where c.id = v_id;
          insert into public.sync_tombstones (entity_type, entity_id, space_id, operation_id)
          values ('cards', v_id, v_tx_space, p_operation_id)
          on conflict do nothing;
        end if;

      else
        -- card_list_items
        if v_op = 'PUT' then
          if v_data is null or jsonb_typeof(v_data) <> 'object'
             or (v_data ->> 'card_id') is null
             or (v_data ->> 'space_id') is null
             or (v_data ->> 'text') is null then
            raise exception using errcode = 'P0001',
              message = 'MURAL_PERMANENT_REJECTION';
          end if;
          begin
            v_item_card_id := (v_data ->> 'card_id')::uuid;
            v_item_space_id := (v_data ->> 'space_id')::uuid;
          exception when others then
            raise exception using errcode = 'P0001',
              message = 'MURAL_PERMANENT_REJECTION';
          end;
          v_entry_space := v_item_space_id;
        elsif v_op = 'PATCH' then
          if v_data is null or jsonb_typeof(v_data) <> 'object'
             or (select count(*) from jsonb_object_keys(v_data)) = 0 then
            raise exception using errcode = 'P0001',
              message = 'MURAL_PERMANENT_REJECTION';
          end if;
          select i.card_id, i.space_id
          into v_item_card_id, v_item_space_id
          from public.card_list_items as i
          where i.id = v_id;
          if not found then
            if exists (select 1 from public.sync_tombstones as t
                       where t.entity_type = 'card_list_items' and t.entity_id = v_id) then
              raise exception using errcode = 'P0001', message = 'ENTITY_DELETED';
            end if;
            raise exception using errcode = 'P0001',
              message = 'MURAL_PERMANENT_REJECTION';
          end if;
          v_entry_space := v_item_space_id;
        else
          select i.card_id, i.space_id
          into v_item_card_id, v_item_space_id
          from public.card_list_items as i
          where i.id = v_id;
          if not found then
            if exists (select 1 from public.sync_tombstones as t
                       where t.entity_type = 'card_list_items' and t.entity_id = v_id) then
              raise exception using errcode = 'P0001', message = 'ENTITY_DELETED';
            end if;
            raise exception using errcode = 'P0001',
              message = 'MURAL_PERMANENT_REJECTION';
          end if;
          v_entry_space := v_item_space_id;
        end if;

        if v_tx_space is null then
          v_tx_space := v_entry_space;
          if not exists (select 1 from public.spaces as s
                         where s.id = v_tx_space for update) then
            raise exception using errcode = 'P0001',
              message = 'MURAL_PERMANENT_REJECTION';
          end if;
          if not exists (select 1 from public.space_members as m
                         where m.space_id = v_tx_space
                           and m.user_id = p_actor_id) then
            raise exception using errcode = 'P0001',
              message = 'MURAL_PERMANENT_REJECTION';
          end if;
        elsif v_entry_space is distinct from v_tx_space then
          raise exception using errcode = 'P0001',
            message = 'MURAL_PERMANENT_REJECTION';
        end if;

        -- Lock do cartão pai antes do advisory do item (ordem global).
        select c.space_id, c.type
        into v_card_space, v_card_type
        from public.cards as c
        where c.id = v_item_card_id
        for update;

        v_card_found := found;
        if not v_card_found then
          if exists (select 1 from public.sync_tombstones as t
                     where (t.entity_type = 'cards' and t.entity_id = v_item_card_id)
                        or (t.entity_type = 'spaces' and t.entity_id = v_tx_space)) then
            raise exception using errcode = 'P0001', message = 'ENTITY_DELETED';
          end if;
          raise exception using errcode = 'P0001',
            message = 'MURAL_PERMANENT_REJECTION';
        end if;
        if v_card_space is distinct from v_tx_space then
          raise exception using errcode = 'P0001',
            message = 'MURAL_PERMANENT_REJECTION';
        end if;
        if v_card_type is distinct from 'list' then
          raise exception using errcode = 'P0001',
            message = 'CARD_TYPE_MISMATCH';
        end if;
        if exists (select 1 from public.sync_tombstones as t
                   where (t.entity_type = 'cards' and t.entity_id = v_item_card_id)
                      or (t.entity_type = 'card_list_items' and t.entity_id = v_id)
                      or (t.entity_type = 'spaces' and t.entity_id = v_tx_space)) then
          raise exception using errcode = 'P0001', message = 'ENTITY_DELETED';
        end if;

        perform private.acquire_entity_lock('card_list_items', v_id);

        if v_op = 'PUT' then
          if exists (select 1 from jsonb_object_keys(v_data) as k
                     where k not in ('card_id', 'space_id', 'text', 'is_checked',
                                     'position', 'created_at', 'updated_at')) then
            raise exception using errcode = 'P0001',
              message = 'MURAL_PERMANENT_REJECTION';
          end if;
          if jsonb_typeof(v_data -> 'text') is distinct from 'string' then
            raise exception using errcode = 'P0001',
              message = 'MURAL_PERMANENT_REJECTION';
          end if;
          v_item_text := v_data ->> 'text';
          if btrim(v_item_text) = '' or char_length(v_item_text) > 2000 then
            raise exception using errcode = 'P0001',
              message = 'MURAL_PERMANENT_REJECTION';
          end if;
          v_item_checked := false;
          if v_data ? 'is_checked' then
            if jsonb_typeof(v_data -> 'is_checked') is distinct from 'boolean' then
              raise exception using errcode = 'P0001',
                message = 'MURAL_PERMANENT_REJECTION';
            end if;
            v_item_checked := (v_data ->> 'is_checked')::boolean;
          end if;

          select i.card_id, i.space_id
          into v_card_id, v_card_space
          from public.card_list_items as i
          where i.id = v_id
          for update;
          if found then
            if v_card_id is distinct from v_item_card_id
               or v_card_space is distinct from v_item_space_id then
              raise exception using errcode = 'P0001',
                message = 'MURAL_PERMANENT_REJECTION';
            end if;
            update public.card_list_items as i
            set text = v_item_text,
                is_checked = v_item_checked
            where i.id = v_id;
          else
            insert into public.card_list_items
              (id, card_id, space_id, text, is_checked, position)
            values
              (v_id, v_item_card_id, v_item_space_id, v_item_text, v_item_checked, 0);
          end if;

        elsif v_op = 'PATCH' then
          if exists (select 1 from jsonb_object_keys(v_data) as k
                     where k not in ('text', 'is_checked', 'card_id', 'space_id',
                                     'position', 'created_at', 'updated_at')) then
            raise exception using errcode = 'P0001',
              message = 'MURAL_PERMANENT_REJECTION';
          end if;
          select i.card_id, i.space_id
          into v_card_id, v_card_space
          from public.card_list_items as i
          where i.id = v_id
          for update;
          if not found
             or v_card_id is distinct from v_item_card_id
             or v_card_space is distinct from v_item_space_id then
            raise exception using errcode = 'P0001',
              message = 'MURAL_PERMANENT_REJECTION';
          end if;
          if (v_data ? 'card_id' and (v_data ->> 'card_id') is distinct from v_item_card_id::text)
             or (v_data ? 'space_id' and (v_data ->> 'space_id') is distinct from v_item_space_id::text) then
            raise exception using errcode = 'P0001',
              message = 'MURAL_PERMANENT_REJECTION';
          end if;
          if v_data ? 'text' then
            if jsonb_typeof(v_data -> 'text') is distinct from 'string' then
              raise exception using errcode = 'P0001',
                message = 'MURAL_PERMANENT_REJECTION';
            end if;
            v_item_text := v_data ->> 'text';
            if btrim(v_item_text) = '' or char_length(v_item_text) > 2000 then
              raise exception using errcode = 'P0001',
                message = 'MURAL_PERMANENT_REJECTION';
            end if;
          end if;
          if v_data ? 'is_checked' then
            if jsonb_typeof(v_data -> 'is_checked') is distinct from 'boolean' then
              raise exception using errcode = 'P0001',
                message = 'MURAL_PERMANENT_REJECTION';
            end if;
            v_item_checked := (v_data ->> 'is_checked')::boolean;
          end if;
          update public.card_list_items as i
          set text = case when v_data ? 'text' then v_item_text else i.text end,
              is_checked = case when v_data ? 'is_checked' then v_item_checked else i.is_checked end
          where i.id = v_id;

        else
          select i.card_id, i.space_id
          into v_card_id, v_card_space
          from public.card_list_items as i
          where i.id = v_id
          for update;
          if not found
             or v_card_id is distinct from v_item_card_id
             or v_card_space is distinct from v_item_space_id then
            raise exception using errcode = 'P0001',
              message = 'MURAL_PERMANENT_REJECTION';
          end if;
          delete from public.card_list_items as i where i.id = v_id;
          insert into public.sync_tombstones (entity_type, entity_id, space_id, operation_id)
          values ('card_list_items', v_id, v_tx_space, p_operation_id)
          on conflict do nothing;
        end if;
      end if;
    end loop;

    return jsonb_build_object(
      'status', 'accepted',
      'operationId', p_operation_id,
      'alreadyProcessed', false);
  exception
    when raise_exception then
      if sqlerrm in (
        'MURAL_PERMANENT_REJECTION',
        'ENTITY_DELETED',
        'CARD_TYPE_MISMATCH',
        'INVALID_REORDER'
      ) then
        return v_generic;
      end if;
      raise;
    when foreign_key_violation or check_violation or not_null_violation then
      return v_generic;
  end;
end;
$function$;

comment on function public.upload_crud_transaction(uuid, uuid, text, bigint[], uuid, jsonb) is
  'Aplica uma transação CRUD PowerSync (cards e card_list_items) com receipt idempotente; criação atômica lista+itens, DELETE de item com tombstone próprio. Executável apenas por service_role; actor vem do JWT validado na Edge Function.';

revoke all on function public.upload_crud_transaction(uuid, uuid, text, bigint[], uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.upload_crud_transaction(uuid, uuid, text, bigint[], uuid, jsonb)
  to service_role;

-- -----------------------------------------------------------------------------
-- 4. Alinhamento de owner das funções SECURITY DEFINER
-- -----------------------------------------------------------------------------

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
    'private.acquire_entity_lock(text, uuid)',
    'private.card_list_items_before_insert()',
    'public.reorder_list_items(uuid, uuid, uuid[], uuid)',
    'public.upload_crud_transaction(uuid, uuid, text, bigint[], uuid, jsonb)'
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

notify pgrst, 'reload schema';
