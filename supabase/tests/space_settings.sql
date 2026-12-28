-- Só o criador altera; valores inválidos recusados.
begin;
do $t$
declare a uuid := '00000000-0000-0000-0000-0000000000a5'; b uuid := '00000000-0000-0000-0000-0000000000b5'; s uuid;
begin
  insert into auth.users(id,email,email_confirmed_at) values (a,'sa@ex.com',now()), (b,'sb@ex.com',now());
  perform set_config('request.jwt.claim.sub', a::text, true);
  s := public.create_space('Antes','America/Sao_Paulo');
  perform public.update_space_settings(s,' Depois ','America/Maceio',7);
  assert (select name = 'Depois' and timezone = 'America/Maceio' from public.spaces where id = s);
  assert public.get_trash_retention(s) = 7;
  begin
    perform public.update_space_settings(s,'x','Marte/Base',7);
    raise exception 'FALHA';
  exception when others then assert sqlerrm = 'valor inválido', sqlerrm;
  end;
  insert into public.space_members(space_id,user_id,role) values (s,b,'member');
  perform set_config('request.jwt.claim.sub', b::text, true);
  begin
    perform public.update_space_settings(s,'x','America/Maceio',1);
    raise exception 'FALHA';
  exception when others then assert sqlerrm like 'somente o criador%', sqlerrm;
  end;
end $t$;
rollback;
