-- Limpeza automática da Lixeira: cartões em `trash` há mais de
-- `space_settings.trash_retention_days` (padrão 30) são excluídos em definitivo
-- (com tombstone, como na exclusão manual). Arquivados nunca expiram.
begin;

create table if not exists public.space_settings (
  space_id uuid primary key references public.spaces (id) on delete cascade,
  trash_retention_days smallint not null default 30
    check (trash_retention_days between 1 and 365),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.space_settings enable row level security;
revoke all on table public.space_settings from public, anon, authenticated;
grant select on table public.space_settings to authenticated;
drop policy if exists space_settings_select_member on public.space_settings;
create policy space_settings_select_member on public.space_settings
  for select to authenticated using (private.is_space_member(space_id));

insert into public.space_settings (space_id)
select s.id from public.spaces s on conflict do nothing;

create or replace function private.create_space_settings()
returns trigger language plpgsql security definer set search_path = '' as $f$
begin
  insert into public.space_settings (space_id) values (new.id) on conflict do nothing;
  return new;
end;
$f$;
revoke all on function private.create_space_settings() from public, anon, authenticated;
drop trigger if exists spaces_create_settings on public.spaces;
create trigger spaces_create_settings after insert on public.spaces
  for each row execute function private.create_space_settings();

create or replace function private.purge_expired_trash(p_limit int default 500)
returns integer language plpgsql security definer set search_path = '' as $f$
declare
  r record;
  v_count integer := 0;
begin
  for r in
    select c.id, c.space_id
    from public.cards c
    left join public.space_settings ss on ss.space_id = c.space_id
    where c.state = 'trash'
      and c.trashed_at + pg_catalog.make_interval(days => coalesce(ss.trash_retention_days, 30)) <= pg_catalog.now()
    order by c.trashed_at
    limit p_limit
  loop
    perform private.acquire_entity_lock('cards', r.id);
    delete from public.cards c where c.id = r.id and c.state = 'trash';
    if found then
      insert into public.sync_tombstones (entity_type, entity_id, space_id)
      values ('cards', r.id, r.space_id) on conflict do nothing;
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count;
end;
$f$;
revoke all on function private.purge_expired_trash(int) from public, anon, authenticated;

-- Agenda diária (03:17 UTC). Se o pg_cron não puder ser ativado por aqui,
-- a migração segue e o agendamento deve ser feito pelo painel (ver STATUS).
do $c$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('purge-expired-trash', '17 3 * * *', 'select private.purge_expired_trash()');
exception when others then
  raise warning 'pg_cron indisponível (%): agende private.purge_expired_trash() manualmente.', sqlerrm;
end;
$c$;

commit;
