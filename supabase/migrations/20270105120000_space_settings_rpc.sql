-- Configurações do espaço. Só o criador altera: reduzir o prazo da Lixeira apaga cartões.
begin;
create or replace function public.get_trash_retention(p_space uuid)
returns integer language sql stable security definer set search_path = '' as $f$
  select s.trash_retention_days::integer from public.space_settings as s
  where s.space_id = p_space and private.is_space_member(p_space);
$f$;
create or replace function public.update_space_settings(
  p_space uuid, p_name text, p_timezone text, p_days integer)
returns void language plpgsql security definer set search_path = '' as $f$
begin
  if not exists (select 1 from public.space_members as m
                 where m.space_id = p_space and m.user_id = auth.uid() and m.role = 'owner') then
    raise exception 'somente o criador altera o espaço';
  end if;
  if btrim(coalesce(p_name, '')) = '' or char_length(btrim(p_name)) > 80
     or not exists (select 1 from pg_catalog.pg_timezone_names where name = p_timezone)
     or p_days is null or p_days not between 1 and 365 then
    raise exception 'valor inválido';
  end if;
  update public.spaces set name = btrim(p_name), timezone = p_timezone where id = p_space;
  update public.space_settings set trash_retention_days = p_days, updated_at = now()
  where space_id = p_space;
end;
$f$;
revoke all on function public.get_trash_retention(uuid),
  public.update_space_settings(uuid, text, text, integer) from public, anon;
grant execute on function public.get_trash_retention(uuid),
  public.update_space_settings(uuid, text, text, integer) to authenticated;
notify pgrst, 'reload schema';
commit;
