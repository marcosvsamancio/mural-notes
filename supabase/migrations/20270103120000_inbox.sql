-- Entrada: eventos por espaço (gerados por gatilhos) e "visto até" por conta.
begin;
create table public.space_events (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references public.spaces (id) on delete cascade,
  actor_id uuid not null,
  kind text not null,
  card_id uuid,
  label_id uuid,
  title text not null,
  created_at timestamptz not null default clock_timestamp()
);
create index space_events_space_idx on public.space_events (space_id, created_at);
create table public.inbox_seen (
  user_id uuid not null references auth.users (id) on delete cascade,
  space_id uuid not null references public.spaces (id) on delete cascade,
  seen_at timestamptz not null,
  primary key (user_id, space_id)
);
alter table public.space_events enable row level security;
alter table public.inbox_seen enable row level security;
create policy space_events_select_member on public.space_events for select to authenticated
  using (private.is_space_member(space_id));
revoke all on table public.space_events, public.inbox_seen from public, anon, authenticated;
grant select on table public.space_events to authenticated;
alter publication powersync add table public.space_events;
do $d$
begin
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'powersync_role') then
    revoke all on table public.space_events from powersync_role;
    grant select on table public.space_events to powersync_role;
  end if;
end;
$d$;

create or replace function private.log_event(
  p_space uuid, p_kind text, p_card uuid, p_label uuid, p_title text)
returns void language plpgsql security definer set search_path = '' as $f$
declare
  v_actor uuid := coalesce(nullif(current_setting('mural.actor', true), '')::uuid, auth.uid());
begin
  -- Sem autor (limpeza automática) ou espaço sendo excluído: não registra.
  if v_actor is null or not exists (select 1 from public.spaces where id = p_space) then
    return;
  end if;
  delete from public.space_events
  where space_id = p_space and created_at < now() - interval '90 days';
  insert into public.space_events (space_id, actor_id, kind, card_id, label_id, title)
  values (p_space, v_actor, p_kind, p_card, p_label,
          coalesce(nullif(left(btrim(p_title), 80), ''), 'sem título'));
end;
$f$;

create or replace function private.events_trigger()
returns trigger language plpgsql security definer set search_path = '' as $f$
declare
  v_row jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end);
  v_old jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) end;
  v_card public.cards;
  v_skip text[] := array['state','previous_state','is_priority','is_pinned','created_at',
    'updated_at','last_activity_at','archived_at','trashed_at'];
  v_kind text;
begin
  if tg_table_name = 'labels' then
    if tg_op = 'UPDATE' and v_row ->> 'name' = v_old ->> 'name'
       and v_row ->> 'color' is not distinct from v_old ->> 'color' then
      return null;
    end if;
    perform private.log_event((v_row ->> 'space_id')::uuid,
      'label_' || case tg_op when 'INSERT' then 'created' when 'UPDATE' then 'edited' else 'deleted' end,
      null, (v_row ->> 'id')::uuid, v_row ->> 'name');
    return null;
  end if;

  if tg_table_name = 'cards' then
    v_card := new;
    if tg_op = 'INSERT' then
      v_kind := 'created';
    else
      if new.state is distinct from old.state then
        v_kind := case
          when new.state = 'trash' then 'deleted'
          when old.state = 'trash' then 'restored'
          when new.state = 'archived' then 'archived'
          else 'unarchived' end;
        perform private.log_event(new.space_id, v_kind, new.id, null,
          coalesce(nullif(new.title, ''), new.body));
      end if;
      if new.is_priority is distinct from old.is_priority then
        perform private.log_event(new.space_id,
          case when new.is_priority then 'priority_on' else 'priority_off' end,
          new.id, null, coalesce(nullif(new.title, ''), new.body));
      end if;
      if (v_row - v_skip) = (v_old - v_skip) then
        return null;
      end if;
      v_kind := 'edited';
    end if;
  else
    -- comentários, itens de lista e etiquetas do cartão
    select * into v_card from public.cards where id = (v_row ->> 'card_id')::uuid;
    if not found then return null; end if;  -- exclusão em cascata
    if tg_table_name = 'card_labels' and tg_op = 'DELETE'
       and not exists (select 1 from public.labels where id = (v_row ->> 'label_id')::uuid) then
      return null;
    end if;
    if tg_op = 'UPDATE' and v_row ->> 'text' = v_old ->> 'text' then
      return null;  -- marcar, desmarcar ou reordenar não avisa
    end if;
    v_kind := case when tg_table_name = 'comments' then 'commented' else 'edited' end;
  end if;
  perform private.log_event(v_card.space_id, v_kind, v_card.id, null,
    coalesce(nullif(v_card.title, ''), v_card.body));
  return null;
end;
$f$;
create trigger cards_events after insert or update on public.cards
  for each row execute function private.events_trigger();
create trigger comments_events after insert on public.comments
  for each row execute function private.events_trigger();
create trigger items_events after insert or update or delete on public.card_list_items
  for each row execute function private.events_trigger();
create trigger card_labels_events after insert or delete on public.card_labels
  for each row execute function private.events_trigger();
create trigger labels_events after insert or update or delete on public.labels
  for each row execute function private.events_trigger();

-- O envio roda sem auth.uid(): um invólucro informa o autor aos gatilhos.
-- ATENÇÃO: migrations futuras alteram upload_crud_transaction_apply.
alter function public.upload_crud_transaction(uuid, uuid, text, bigint[], uuid, jsonb)
  rename to upload_crud_transaction_apply;
create function public.upload_crud_transaction(
  p_actor_id uuid, p_operation_id uuid, p_powersync_client_id text,
  p_crud_client_ids bigint[], p_routing_space_id uuid, p_entries jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $f$
declare
  v_result jsonb;
begin
  perform set_config('mural.actor', coalesce(p_actor_id::text, ''), true);
  v_result := public.upload_crud_transaction_apply(p_actor_id, p_operation_id,
    p_powersync_client_id, p_crud_client_ids, p_routing_space_id, p_entries);
  perform set_config('mural.actor', '', true);
  return v_result;
end;
$f$;

create or replace function public.inbox_seen_at(p_space uuid)
returns timestamptz language sql stable security definer set search_path = '' as $f$
  select seen_at from public.inbox_seen where user_id = auth.uid() and space_id = p_space;
$f$;
create or replace function public.mark_inbox_seen(p_space uuid, p_until timestamptz)
returns void language plpgsql security definer set search_path = '' as $f$
begin
  if auth.uid() is null or not private.is_space_member(p_space) then
    raise exception 'sem acesso';
  end if;
  insert into public.inbox_seen (user_id, space_id, seen_at)
  values (auth.uid(), p_space, least(p_until, now()))
  on conflict (user_id, space_id)
  do update set seen_at = greatest(public.inbox_seen.seen_at, excluded.seen_at);
end;
$f$;
revoke all on function private.log_event(uuid, text, uuid, uuid, text), private.events_trigger()
  from public, anon, authenticated;
revoke all on function public.upload_crud_transaction(uuid, uuid, text, bigint[], uuid, jsonb),
  public.inbox_seen_at(uuid), public.mark_inbox_seen(uuid, timestamptz)
  from public, anon, authenticated;
grant execute on function public.upload_crud_transaction(uuid, uuid, text, bigint[], uuid, jsonb)
  to service_role;
grant execute on function public.inbox_seen_at(uuid), public.mark_inbox_seen(uuid, timestamptz)
  to authenticated;
notify pgrst, 'reload schema';
commit;
