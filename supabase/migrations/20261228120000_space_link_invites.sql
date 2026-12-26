-- Convite por link: token aleatório (244 bits) mostrado uma única vez ao
-- criador; o servidor guarda só o hash. Uso único, validade de 7 dias, exige
-- login com e-mail confirmado e aceite explícito. Acesso só por RPC.
begin;

create table if not exists public.space_link_invites (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references public.spaces (id) on delete cascade,
  token_hash bytea not null unique,
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'revoked')),
  created_by uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  accepted_by uuid references auth.users (id),
  accepted_at timestamptz,
  constraint space_link_invites_accepted_check
    check ((status = 'accepted') = (accepted_by is not null and accepted_at is not null))
);
create index if not exists space_link_invites_space_idx
  on public.space_link_invites (space_id, status);
alter table public.space_link_invites enable row level security;
revoke all on table public.space_link_invites from public, anon, authenticated;

create or replace function public.create_space_link_invite(p_space_id uuid)
returns text language plpgsql security definer set search_path = '' as $f$
declare
  v_uid uuid := auth.uid();
  v_token text;
begin
  if v_uid is null then raise exception using errcode = '42501', message = 'NOT_AUTHENTICATED'; end if;
  if not private.is_space_member(p_space_id) then
    raise exception using errcode = '42501', message = 'NOT_MEMBER';
  end if;
  if (select pg_catalog.count(*) from public.space_link_invites
       where space_id = p_space_id and status = 'pending' and expires_at > pg_catalog.now()) >= 5 then
    raise exception using errcode = '22023', message = 'TOO_MANY_LINKS';
  end if;
  v_token := pg_catalog.replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into public.space_link_invites (space_id, token_hash, created_by, expires_at)
  values (p_space_id, pg_catalog.sha256(pg_catalog.convert_to(v_token, 'UTF8')), v_uid,
          pg_catalog.now() + interval '7 days');
  return v_token;
end;
$f$;

create or replace function public.list_space_link_invites(p_space_id uuid)
returns table (id uuid, expires_at timestamptz, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $f$
begin
  if not private.is_space_member(p_space_id) then
    raise exception using errcode = '42501', message = 'NOT_MEMBER';
  end if;
  return query
    select l.id, l.expires_at, l.created_at from public.space_link_invites l
    where l.space_id = p_space_id and l.status = 'pending' and l.expires_at > pg_catalog.now()
    order by l.created_at desc;
end;
$f$;

create or replace function public.revoke_space_link_invite(p_invite_id uuid)
returns void language plpgsql security definer set search_path = '' as $f$
declare v_space uuid;
begin
  select space_id into v_space from public.space_link_invites where id = p_invite_id;
  if v_space is null or not private.is_space_member(v_space) then
    raise exception using errcode = '42501', message = 'NOT_MEMBER';
  end if;
  update public.space_link_invites set status = 'revoked' where id = p_invite_id and status = 'pending';
end;
$f$;

create or replace function public.preview_space_link_invite(p_token text)
returns table (space_name text, invited_by_email text)
language plpgsql stable security definer set search_path = '' as $f$
begin
  if auth.uid() is null then raise exception using errcode = '42501', message = 'NOT_AUTHENTICATED'; end if;
  return query
    select s.name, u.email::text
    from public.space_link_invites l
    join public.spaces s on s.id = l.space_id
    left join auth.users u on u.id = l.created_by
    where l.token_hash = pg_catalog.sha256(pg_catalog.convert_to(coalesce(p_token, ''), 'UTF8'))
      and l.status = 'pending' and l.expires_at > pg_catalog.now();
  if not found then raise exception using errcode = '22023', message = 'INVALID_LINK'; end if;
end;
$f$;

create or replace function public.accept_space_link_invite(p_token text)
returns uuid language plpgsql security definer set search_path = '' as $f$
declare
  v_uid uuid := auth.uid();
  v_confirmed timestamptz;
  v_inv public.space_link_invites%rowtype;
begin
  if v_uid is null then raise exception using errcode = '42501', message = 'NOT_AUTHENTICATED'; end if;
  select i.* into v_inv from public.space_link_invites i
   where i.token_hash = pg_catalog.sha256(pg_catalog.convert_to(coalesce(p_token, ''), 'UTF8'))
   for update;
  if not found then raise exception using errcode = '22023', message = 'INVALID_LINK'; end if;
  -- Reaceite pela mesma pessoa é idempotente (recarregar a página, p.ex.).
  if v_inv.status = 'accepted' and v_inv.accepted_by = v_uid then return v_inv.space_id; end if;
  if v_inv.status <> 'pending' or v_inv.expires_at <= pg_catalog.now() then
    raise exception using errcode = '22023', message = 'INVALID_LINK';
  end if;
  select u.email_confirmed_at into v_confirmed from auth.users u where u.id = v_uid;
  if v_confirmed is null then raise exception using errcode = '42501', message = 'EMAIL_NOT_CONFIRMED'; end if;
  insert into public.space_members (space_id, user_id, role)
  values (v_inv.space_id, v_uid, 'member') on conflict do nothing;
  update public.space_link_invites set status = 'accepted', accepted_by = v_uid,
         accepted_at = pg_catalog.now() where id = v_inv.id;
  return v_inv.space_id;
end;
$f$;

do $g$
declare f text;
begin
  foreach f in array array[
    'create_space_link_invite(uuid)', 'list_space_link_invites(uuid)',
    'revoke_space_link_invite(uuid)', 'preview_space_link_invite(text)',
    'accept_space_link_invite(text)']
  loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end;
$g$;

notify pgrst, 'reload schema';
commit;
