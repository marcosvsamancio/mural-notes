-- Só o criador do espaço remove outros participantes (especificação §3.1).
begin;

create or replace function public.remove_space_member(p_space_id uuid, p_user_id uuid)
returns void language plpgsql security definer set search_path = '' as $f$
declare
  v_uid uuid := auth.uid();
  v_creator uuid;
begin
  if v_uid is null then raise exception using errcode = '42501', message = 'NOT_AUTHENTICATED'; end if;
  -- Serializa com transferências/exclusões do mesmo espaço.
  select s.created_by into v_creator from public.spaces s where s.id = p_space_id for update;
  if v_creator is null or v_creator <> v_uid then
    raise exception using errcode = '42501', message = 'NOT_OWNER';
  end if;
  if p_user_id = v_creator then
    raise exception using errcode = '22023', message = 'OWNER_CANNOT_LEAVE';
  end if;
  delete from public.space_members where space_id = p_space_id and user_id = p_user_id;
  if not found then
    raise exception using errcode = '22023', message = 'NOT_MEMBER';
  end if;
end;
$f$;
revoke all on function public.remove_space_member(uuid, uuid) from public, anon;
grant execute on function public.remove_space_member(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
