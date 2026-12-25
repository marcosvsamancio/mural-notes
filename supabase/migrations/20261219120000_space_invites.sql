-- Convites sem e-mail enviado: o convidado (conta com e-mail CONFIRMADO igual
-- ao convidado) vê o convite ao entrar e aceita. Substitui o token por e-mail
-- da especificação (§2.5) mantendo: aceite explícito, validade de 7 dias,
-- correspondência de e-mail e acesso só por RPC.
begin;

create table if not exists public.space_invites (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references public.spaces (id) on delete cascade,
  email text not null,
  normalized_email text not null,
  status text not null default 'pending',
  created_by uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  accepted_by uuid references auth.users (id),
  accepted_at timestamptz,
  constraint space_invites_status_check
    check (status in ('pending', 'accepted', 'revoked', 'expired')),
  constraint space_invites_accepted_check
    check ((status = 'accepted') = (accepted_by is not null and accepted_at is not null))
);
create unique index if not exists space_invites_pending_uidx
  on public.space_invites (space_id, normalized_email) where status = 'pending';
alter table public.space_invites enable row level security;
revoke all on table public.space_invites from public, anon, authenticated;

-- Participação só por convite/RPC (e saída por leave_space).
revoke insert, update, delete on table public.space_members from authenticated;

create or replace function public.create_space_invite(p_space_id uuid, p_email text)
returns uuid language plpgsql security definer set search_path = '' as $f$
declare
  v_uid uuid := auth.uid();
  v_norm text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_email, '')));
  v_id uuid;
begin
  if v_uid is null then raise exception using errcode = '42501', message = 'NOT_AUTHENTICATED'; end if;
  if not private.is_space_member(p_space_id) then
    raise exception using errcode = '42501', message = 'NOT_MEMBER';
  end if;
  if pg_catalog.char_length(v_norm) > 254 or v_norm !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception using errcode = '22023', message = 'INVALID_EMAIL';
  end if;
  if exists (
    select 1 from auth.users u
    join public.space_members m on m.user_id = u.id and m.space_id = p_space_id
    where pg_catalog.lower(u.email) = v_norm
  ) then
    raise exception using errcode = '22023', message = 'ALREADY_MEMBER';
  end if;
  insert into public.space_invites (space_id, email, normalized_email, created_by, expires_at)
  values (p_space_id, pg_catalog.btrim(p_email), v_norm, v_uid, pg_catalog.now() + interval '7 days')
  on conflict (space_id, normalized_email) where status = 'pending'
  do update set expires_at = pg_catalog.now() + interval '7 days'
  returning id into v_id;
  return v_id;
end;
$f$;

create or replace function public.revoke_space_invite(p_invite_id uuid)
returns void language plpgsql security definer set search_path = '' as $f$
declare v_space uuid;
begin
  select space_id into v_space from public.space_invites where id = p_invite_id;
  if v_space is null or not private.is_space_member(v_space) then
    raise exception using errcode = '42501', message = 'NOT_MEMBER';
  end if;
  update public.space_invites set status = 'revoked' where id = p_invite_id and status = 'pending';
end;
$f$;

create or replace function public.list_space_invites(p_space_id uuid)
returns table (id uuid, email text, status text, expires_at timestamptz, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $f$
begin
  if not private.is_space_member(p_space_id) then
    raise exception using errcode = '42501', message = 'NOT_MEMBER';
  end if;
  return query
    select i.id, i.email,
           case when i.expires_at <= pg_catalog.now() then 'expired' else 'pending' end,
           i.expires_at, i.created_at
    from public.space_invites i
    where i.space_id = p_space_id and i.status = 'pending'
    order by i.created_at desc;
end;
$f$;

create or replace function public.my_pending_invites()
returns table (id uuid, space_name text, invited_by_email text, expires_at timestamptz)
language sql stable security definer set search_path = '' as $f$
  select i.id, s.name, cu.email::text, i.expires_at
  from public.space_invites i
  join auth.users me on me.id = auth.uid() and me.email_confirmed_at is not null
  join public.spaces s on s.id = i.space_id
  left join auth.users cu on cu.id = i.created_by
  where i.status = 'pending' and i.expires_at > pg_catalog.now()
    and i.normalized_email = pg_catalog.lower(pg_catalog.btrim(me.email))
  order by i.created_at desc;
$f$;

create or replace function public.accept_space_invite(p_invite_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $f$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_confirmed timestamptz;
  v_inv public.space_invites%rowtype;
begin
  if v_uid is null then raise exception using errcode = '42501', message = 'NOT_AUTHENTICATED'; end if;
  select i.* into v_inv from public.space_invites i where i.id = p_invite_id for update;
  if not found then raise exception using errcode = '22023', message = 'INVALID_INVITE'; end if;
  select pg_catalog.lower(pg_catalog.btrim(u.email)), u.email_confirmed_at
    into v_email, v_confirmed from auth.users u where u.id = v_uid;
  if v_confirmed is null or v_email is distinct from v_inv.normalized_email then
    raise exception using errcode = '42501', message = 'EMAIL_MISMATCH';
  end if;
  if v_inv.status = 'accepted' and v_inv.accepted_by = v_uid then return v_inv.space_id; end if;
  if v_inv.status <> 'pending' then raise exception using errcode = '22023', message = 'INVALID_INVITE'; end if;
  if v_inv.expires_at <= pg_catalog.now() then
    raise exception using errcode = '22023', message = 'INVITE_EXPIRED';
  end if;
  insert into public.space_members (space_id, user_id, role)
  values (v_inv.space_id, v_uid, 'member') on conflict do nothing;
  update public.space_invites set status = 'accepted', accepted_by = v_uid, accepted_at = pg_catalog.now()
   where id = p_invite_id;
  return v_inv.space_id;
end;
$f$;

create or replace function public.list_space_members(p_space_id uuid)
returns table (user_id uuid, email text, role text, joined_at timestamptz)
language plpgsql stable security definer set search_path = '' as $f$
begin
  if not private.is_space_member(p_space_id) then
    raise exception using errcode = '42501', message = 'NOT_MEMBER';
  end if;
  return query
    select m.user_id, u.email::text, m.role, m.joined_at
    from public.space_members m join auth.users u on u.id = m.user_id
    where m.space_id = p_space_id order by m.joined_at;
end;
$f$;

create or replace function public.leave_space(p_space_id uuid)
returns void language plpgsql security definer set search_path = '' as $f$
declare v_role text;
begin
  select m.role into v_role from public.space_members m
   where m.space_id = p_space_id and m.user_id = auth.uid() for update;
  if v_role is null then raise exception using errcode = '42501', message = 'NOT_MEMBER'; end if;
  if v_role = 'owner' then raise exception using errcode = '22023', message = 'OWNER_CANNOT_LEAVE'; end if;
  delete from public.space_members where space_id = p_space_id and user_id = auth.uid();
end;
$f$;

do $g$
declare f text;
begin
  foreach f in array array[
    'create_space_invite(uuid,text)', 'revoke_space_invite(uuid)',
    'list_space_invites(uuid)', 'my_pending_invites()',
    'accept_space_invite(uuid)', 'list_space_members(uuid)', 'leave_space(uuid)']
  loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end;
$g$;

notify pgrst, 'reload schema';
commit;
