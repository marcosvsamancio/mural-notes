-- Nome de usuário: visível só para a própria pessoa e quem divide um espaço com ela.
begin;
create table public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (btrim(display_name) <> '' and char_length(display_name) <= 40),
  updated_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
revoke all on table public.profiles from public, anon, authenticated;

create or replace function public.set_display_name(p_name text)
returns void language plpgsql security definer set search_path = '' as $f$
begin
  if auth.uid() is null then
    raise exception 'não autenticado';
  end if;
  insert into public.profiles (user_id, display_name)
  values (auth.uid(), btrim(regexp_replace(p_name, '\s+', ' ', 'g')))
  on conflict (user_id) do update set display_name = excluded.display_name, updated_at = now();
end;
$f$;

create or replace function public.list_profiles()
returns table (user_id uuid, display_name text)
language sql stable security definer set search_path = '' as $f$
  select p.user_id, p.display_name from public.profiles as p
  where p.user_id = auth.uid()
     or exists (select 1 from public.space_members as mine
                join public.space_members as theirs on theirs.space_id = mine.space_id
                where mine.user_id = auth.uid() and theirs.user_id = p.user_id);
$f$;
revoke all on function public.set_display_name(text), public.list_profiles() from public, anon;
grant execute on function public.set_display_name(text), public.list_profiles() to authenticated;
notify pgrst, 'reload schema';
commit;
