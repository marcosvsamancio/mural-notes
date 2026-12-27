-- Comentários: imutáveis; só o autor exclui. Geram atividade `commented`.
begin;

create table public.comments (
  id uuid primary key,
  card_id uuid not null,
  space_id uuid not null,
  author_id uuid not null references auth.users (id) on delete restrict,
  body text not null check (btrim(body) <> '' and char_length(body) <= 10000),
  created_at timestamptz not null default now(),
  unique (id, space_id, card_id, author_id),
  foreign key (card_id, space_id) references public.cards (id, space_id) on delete cascade
);
create index comments_card_idx on public.comments (card_id, created_at);
create index comments_space_idx on public.comments (space_id);
alter table public.comments enable row level security;
create policy comments_select_member on public.comments for select to authenticated
  using (private.is_space_member(space_id));
revoke all on table public.comments from public, anon, authenticated;
grant select on table public.comments to authenticated;
grant all on table public.comments to service_role;
alter publication powersync add table public.comments;
do $d$
begin
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'powersync_role') then
    revoke all on table public.comments from powersync_role;
    grant select on table public.comments to powersync_role;
  end if;
end;
$d$;

alter table public.card_activity add column comment_id uuid;
alter table public.card_activity
  add constraint card_activity_comment_fk foreign key (comment_id, space_id, card_id, actor_id)
    references public.comments (id, space_id, card_id, author_id) on delete cascade,
  add constraint card_activity_comment_check
    check ((activity_type = 'commented') = (comment_id is not null));

-- Comentar sobe o cartão no Mural sem contar como edição (updated_at intacto).
-- O nome "zz" faz este gatilho rodar depois do que atualiza updated_at.
create or replace function private.keep_card_updated_at()
returns trigger language plpgsql set search_path = '' as $f$
begin
  new.updated_at := old.updated_at;
  return new;
end;
$f$;
create trigger cards_zz_keep_updated_at before update on public.cards
  for each row when (current_setting('mural.commenting', true) = 'on')
  execute function private.keep_card_updated_at();

create or replace function private.label_entry_space(p_entry jsonb)
returns uuid language plpgsql stable set search_path = '' as $f$
declare
  v_id uuid;
  v_space uuid;
begin
  v_id := (p_entry ->> 'id')::uuid;
  if p_entry ->> 'table' = 'labels' then
    select l.space_id into v_space from public.labels as l where l.id = v_id;
    if v_space is null then
      select t.space_id into v_space from public.sync_tombstones as t
      where t.entity_type = 'labels' and t.entity_id = v_id;
    end if;
  elsif p_entry ->> 'table' = 'comments' then
    select m.space_id into v_space from public.comments as m where m.id = v_id;
    if v_space is null then
      select t.space_id into v_space from public.sync_tombstones as t
      where t.entity_type = 'comments' and t.entity_id = v_id;
    end if;
  else
    select c.space_id into v_space from public.card_labels as c where c.id = v_id;
  end if;
  return coalesce(v_space,
    (p_entry -> 'opData' ->> 'space_id')::uuid,
    (p_entry -> 'previousValues' ->> 'space_id')::uuid);
exception when invalid_text_representation then
  return null;
end;
$f$;

create or replace function private.apply_comment_entry(
  p_entry jsonb, p_space uuid, p_operation_id uuid, p_actor uuid)
returns void language plpgsql security definer set search_path = '' as $f$
declare
  v_op text := p_entry ->> 'op';
  v_id uuid := (p_entry ->> 'id')::uuid;
  v_data jsonb := p_entry -> 'opData';
  v_card uuid;
  v_state text;
  v_author uuid;
begin
  if v_op = 'PATCH' then
    raise exception using errcode = 'P0001', message = 'MURAL_PERMANENT_REJECTION';
  end if;
  perform private.acquire_entity_lock('comments', v_id);
  if exists (select 1 from public.sync_tombstones as t
             where t.entity_type = 'comments' and t.entity_id = v_id) then
    if v_op = 'DELETE' then return; end if;
    raise exception using errcode = 'P0001', message = 'ENTITY_DELETED';
  end if;
  select m.card_id, m.author_id into v_card, v_author
  from public.comments as m where m.id = v_id and m.space_id = p_space;
  if v_op = 'DELETE' then
    if v_author is distinct from p_actor then
      raise exception using errcode = 'P0001', message = 'MURAL_PERMANENT_REJECTION';
    end if;
  else
    if v_author is not null then return; end if;  -- já existe: imutável
    if v_data is null or (v_data ->> 'space_id') is distinct from p_space::text
       or exists (select 1 from jsonb_object_keys(v_data) as k
                  where k not in ('space_id','card_id','author_id','body','created_at')) then
      raise exception using errcode = 'P0001', message = 'MURAL_PERMANENT_REJECTION';
    end if;
    v_card := (v_data ->> 'card_id')::uuid;
  end if;
  select c.state into v_state from public.cards as c
  where c.id = v_card and c.space_id = p_space for update;
  if not found then
    if exists (select 1 from public.sync_tombstones as t
               where t.entity_type = 'cards' and t.entity_id = v_card) then
      raise exception using errcode = 'P0001', message = 'ENTITY_DELETED';
    end if;
    raise exception using errcode = 'P0001', message = 'MURAL_PERMANENT_REJECTION';
  end if;
  if v_state = 'trash' then  -- Lixeira só permite restaurar
    raise exception using errcode = 'P0001', message = 'MURAL_PERMANENT_REJECTION';
  end if;
  if v_op = 'DELETE' then
    delete from public.comments as m where m.id = v_id;
    insert into public.sync_tombstones (entity_type, entity_id, space_id, operation_id)
    values ('comments', v_id, p_space, p_operation_id) on conflict do nothing;
    return;
  end if;
  insert into public.comments (id, card_id, space_id, author_id, body)
  values (v_id, v_card, p_space, p_actor, v_data ->> 'body');
  insert into public.card_activity (space_id, card_id, actor_id, activity_type, comment_id)
  values (p_space, v_card, p_actor, 'commented', v_id);
  perform set_config('mural.commenting', 'on', true);
  update public.cards as c set last_activity_at = now() where c.id = v_card;
  perform set_config('mural.commenting', 'off', true);
end;
$f$;
revoke all on function private.apply_comment_entry(jsonb, uuid, uuid, uuid)
  from public, anon, authenticated;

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
  v_prev jsonb;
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
  v_prev_space_id uuid;
  v_prev_card_id uuid;
  v_has_position boolean;
  v_meta_raw text;
  v_meta_json jsonb;
  v_meta_card_id uuid;
  v_meta_ids jsonb;
  v_meta_elem jsonb;
  v_reorders jsonb := '{}'::jsonb;
  v_reorder_rec record;
  v_reorder_ids uuid[];
  v_err_state text;
  v_err_msg text;
  v_rej_code text;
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

  -- Subtransação única: qualquer rejeição permanente desfaz recibo e
  -- todos os efeitos de todas as fases juntos.
  begin
    -- Ponto de serialização idempotente: recibo único da transação externa.
    insert into public.mutation_receipts (actor_id, operation_id, result)
    values (p_actor_id, p_operation_id, 'applied')
    on conflict do nothing;
    get diagnostics v_inserted = row_count;

    if v_inserted = 0 then
      v_already_space := p_routing_space_id;
      if v_already_space is null then
        select coalesce(c.space_id, i.space_id, t.space_id)
        into v_already_space
        from jsonb_array_elements(p_entries) as e
        left join public.cards as c on c.id = (e ->> 'id')::uuid
        left join public.card_list_items as i on i.id = (e ->> 'id')::uuid
        left join public.sync_tombstones as t
          on t.entity_id = (e ->> 'id')::uuid
         and t.entity_type in ('cards', 'card_list_items')
        where coalesce(c.space_id, i.space_id, t.space_id) is not null
        limit 1;
      end if;
      if v_already_space is null then
        select private.label_entry_space(value) into v_already_space
        from jsonb_array_elements(p_entries)
        where value ->> 'table' in ('labels', 'card_labels', 'comments')
          and private.label_entry_space(value) is not null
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

    -- -----------------------------------------------------------------------
    -- Fase 1: Operações não-posicionais e coleta de reordenações por cartão
    -- -----------------------------------------------------------------------
    for v_entry in select value from jsonb_array_elements(p_entries) loop
      v_op := v_entry ->> 'op';
      v_table := v_entry ->> 'table';
      if v_table is null
         or v_table not in ('cards', 'card_list_items', 'labels', 'card_labels', 'comments')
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
      v_prev := v_entry -> 'previousValues';

      -- Valida metadata quando presente (permitido apenas em PATCH de
      -- card_list_items para declarar reordenação completa).
      v_meta_card_id := null;
      v_meta_ids := null;
      if v_entry ? 'metadata'
         and jsonb_typeof(v_entry -> 'metadata') is distinct from 'null' then
        if v_table is distinct from 'card_list_items'
           or v_op is distinct from 'PATCH'
           or jsonb_typeof(v_entry -> 'metadata') is distinct from 'string' then
          raise exception using errcode = '22023', message = 'INVALID_REORDER';
        end if;

        v_meta_raw := v_entry ->> 'metadata';
        begin
          v_meta_json := v_meta_raw::jsonb;
        exception when others then
          raise exception using errcode = '22023', message = 'INVALID_REORDER';
        end;

        if jsonb_typeof(v_meta_json) is distinct from 'object'
           or exists (
             select 1 from jsonb_object_keys(v_meta_json) as k
             where k not in ('kind', 'cardId', 'orderedItemIds')
           )
           or (v_meta_json ->> 'kind') is distinct from 'list-reorder'
           or jsonb_typeof(v_meta_json -> 'cardId') is distinct from 'string'
           or jsonb_typeof(v_meta_json -> 'orderedItemIds') is distinct from 'array' then
          raise exception using errcode = '22023', message = 'INVALID_REORDER';
        end if;

        begin
          v_meta_card_id := (v_meta_json ->> 'cardId')::uuid;
        exception when others then
          raise exception using errcode = '22023', message = 'INVALID_REORDER';
        end;

        v_meta_ids := v_meta_json -> 'orderedItemIds';
        for v_meta_elem in select value from jsonb_array_elements(v_meta_ids) loop
          if jsonb_typeof(v_meta_elem) is distinct from 'string' then
            raise exception using errcode = '22023', message = 'INVALID_REORDER';
          end if;
          begin
            perform (v_meta_elem #>> '{}')::uuid;
          exception when others then
            raise exception using errcode = '22023', message = 'INVALID_REORDER';
          end;
        end loop;
      end if;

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
                                     'created_by', 'created_at', 'updated_at',
                                     'url', 'link_description')) then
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
          insert into public.cards (id, space_id, type, title, body, created_by, url, link_description)
          values (
            v_id,
            v_entry_space,
            v_card_type_value,
            coalesce(v_data ->> 'title', ''),
            v_card_body,
            p_actor_id,
            v_data ->> 'url',
            v_data ->> 'link_description')
          on conflict (id) do update set
            type = excluded.type,
            title = excluded.title,
            body = excluded.body,
            url = excluded.url,
            link_description = excluded.link_description;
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
                                     'created_by', 'created_at', 'updated_at',
                                     'url', 'link_description',
                                     'state', 'previous_state', 'is_pinned',
                                     'archived_at', 'trashed_at',
                                     'is_priority')) then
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
            body = case when v_data ? 'body' then v_data ->> 'body' else c.body end,
            url = case when v_data ? 'url' then v_data ->> 'url' else c.url end,
            link_description = case when v_data ? 'link_description'
              then v_data ->> 'link_description' else c.link_description end,
            state = case when v_data ? 'state' then v_data ->> 'state' else c.state end,
            previous_state = case when v_data ? 'previous_state'
              then v_data ->> 'previous_state' else c.previous_state end,
            is_priority = case when v_data ? 'is_priority'
              then (v_data ->> 'is_priority')::boolean else c.is_priority end,
            is_pinned = case when v_data ? 'is_pinned'
              then (v_data ->> 'is_pinned')::boolean else c.is_pinned end,
            archived_at = case when v_data ? 'archived_at'
              then (v_data ->> 'archived_at')::timestamptz else c.archived_at end,
            trashed_at = case when v_data ? 'trashed_at'
              then (v_data ->> 'trashed_at')::timestamptz else c.trashed_at end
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

      elsif v_table in ('labels', 'card_labels', 'comments') then
        v_entry_space := private.label_entry_space(v_entry);
        if v_entry_space is null then
          raise exception using errcode = 'P0001',
            message = 'MURAL_PERMANENT_REJECTION';
        end if;
        if v_tx_space is null then
          v_tx_space := v_entry_space;
          if not exists (select 1 from public.spaces as s
                         where s.id = v_tx_space for update)
             or not exists (select 1 from public.space_members as m
                            where m.space_id = v_tx_space
                              and m.user_id = p_actor_id) then
            raise exception using errcode = 'P0001',
              message = 'MURAL_PERMANENT_REJECTION';
          end if;
        elsif v_entry_space is distinct from v_tx_space then
          raise exception using errcode = 'P0001',
            message = 'MURAL_PERMANENT_REJECTION';
        end if;
        if v_table = 'comments' then
          perform private.apply_comment_entry(v_entry, v_tx_space, p_operation_id, p_actor_id);
        else
          perform private.apply_label_entry(v_entry, v_tx_space, p_operation_id);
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
          if v_data is null or jsonb_typeof(v_data) <> 'object' then
            raise exception using errcode = 'P0001',
              message = 'MURAL_PERMANENT_REJECTION';
          end if;
          -- Permite opData = {} apenas quando acompanha metadado válido de
          -- reordenação (ponto fixo do PowerSync).
          if (select count(*) from jsonb_object_keys(v_data)) = 0
             and v_meta_card_id is null then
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

        -- Confere previousValues quando fornecidos pelo cliente (trackPrevious).
        if v_prev is not null and jsonb_typeof(v_prev) <> 'null' then
          if jsonb_typeof(v_prev) <> 'object' then
            raise exception using errcode = 'P0001',
              message = 'MURAL_PERMANENT_REJECTION';
          end if;
          if v_prev ? 'space_id' and (v_prev ->> 'space_id') is not null then
            begin
              v_prev_space_id := (v_prev ->> 'space_id')::uuid;
            exception when others then
              raise exception using errcode = 'P0001',
                message = 'MURAL_PERMANENT_REJECTION';
            end;
            if v_prev_space_id is distinct from v_item_space_id then
              raise exception using errcode = 'P0001',
                message = 'MURAL_PERMANENT_REJECTION';
            end if;
          end if;
          if v_prev ? 'card_id' and (v_prev ->> 'card_id') is not null then
            begin
              v_prev_card_id := (v_prev ->> 'card_id')::uuid;
            exception when others then
              raise exception using errcode = 'P0001',
                message = 'MURAL_PERMANENT_REJECTION';
            end;
            if v_prev_card_id is distinct from v_item_card_id then
              raise exception using errcode = 'P0001',
                message = 'MURAL_PERMANENT_REJECTION';
            end if;
          end if;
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

        -- Lock do cartão pai antes do advisory do item (ordem global §3.6).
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

          -- Regra rígida para `position` e metadado de reordenação:
          --   * `position` isolada sem reordenação completa -> INVALID_REORDER;
          --   * `metadata.cardId` deve coincidir com o cartão do item;
          --   * múltiplas entradas de reordenação do mesmo cartão devem
          --     declarar exatamente a mesma lista completa `orderedItemIds`.
          v_has_position := (v_data ? 'position');
          if v_has_position and v_meta_card_id is null then
            raise exception using errcode = '22023', message = 'INVALID_REORDER';
          end if;

          if v_meta_card_id is not null then
            if v_has_position then
              if jsonb_typeof(v_data -> 'position') is distinct from 'number' then
                raise exception using errcode = '22023', message = 'INVALID_REORDER';
              end if;
              begin
                perform (v_data ->> 'position')::integer;
              exception when others then
                raise exception using errcode = '22023', message = 'INVALID_REORDER';
              end;
            end if;

            if v_meta_card_id is distinct from v_item_card_id then
              raise exception using errcode = '22023', message = 'INVALID_REORDER';
            end if;

            if v_reorders ? v_item_card_id::text then
              if (v_reorders -> v_item_card_id::text) is distinct from v_meta_ids then
                raise exception using errcode = '22023', message = 'INVALID_REORDER';
              end if;
            else
              v_reorders := v_reorders || jsonb_build_object(
                v_item_card_id::text, v_meta_ids
              );
            end if;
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

          -- Atualiza apenas text/is_checked quando presentes; `position` nunca
          -- é gravada individualmente aqui.
          if (v_data ? 'text') or (v_data ? 'is_checked') then
            update public.card_list_items as i
            set text = case when v_data ? 'text' then v_item_text else i.text end,
                is_checked = case when v_data ? 'is_checked' then v_item_checked else i.is_checked end
            where i.id = v_id;
          end if;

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

    -- -----------------------------------------------------------------------
    -- Fase 2: Aplica reordenações agrupadas por cartão em ordem determinística
    -- (independente da ordem das entradas em p_entries e sem criar recibo).
    -- -----------------------------------------------------------------------
    for v_reorder_rec in
      select e.key::uuid as card_id, e.value as ordered_ids
      from jsonb_each(v_reorders) as e
      order by e.key asc
    loop
      select coalesce(
        array_agg((elem #>> '{}')::uuid order by ordinality),
        array[]::uuid[]
      )
      into v_reorder_ids
      from jsonb_array_elements(v_reorder_rec.ordered_ids) with ordinality as t(elem, ordinality);

      perform private.apply_list_reorder(
        p_actor_id,
        v_reorder_rec.card_id,
        v_reorder_ids,
        v_tx_space
      );
    end loop;

    return jsonb_build_object(
      'status', 'accepted',
      'operationId', p_operation_id,
      'alreadyProcessed', false);
  exception
    when raise_exception then
      get stacked diagnostics
        v_err_state = returned_sqlstate,
        v_err_msg = message_text;
      if v_err_msg in ('CARD_TYPE_MISMATCH', 'ENTITY_DELETED') then
        return jsonb_build_object(
          'status', 'permanent-rejection',
          'code', v_err_msg,
          'operationId', p_operation_id);
      elsif v_err_msg = 'MURAL_PERMANENT_REJECTION'
            or v_err_msg like 'Coluna % é imutável em %.' then
        return v_generic;
      end if;
      raise;
    when invalid_parameter_value then
      get stacked diagnostics v_err_msg = message_text;
      if v_err_msg = 'INVALID_REORDER' then
        return jsonb_build_object(
          'status', 'permanent-rejection',
          'code', 'INVALID_REORDER',
          'operationId', p_operation_id);
      end if;
      raise;
    when insufficient_privilege then
      get stacked diagnostics v_err_msg = message_text;
      if v_err_msg in ('NOT_MEMBER', 'NOT_AUTHENTICATED') then
        -- Rejeição genérica para não vazar existência de espaço/cartão a não membro.
        return v_generic;
      end if;
      raise;
    when foreign_key_violation
      or check_violation
      or not_null_violation
      or unique_violation
      or invalid_text_representation then
      return v_generic;
  end;
end;
$function$;

notify pgrst, 'reload schema';
commit;
