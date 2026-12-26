-- Fluxo de convites (roda como superusuário, alternando a identidade).
create or replace function pg_temp.as_user(u uuid) returns void language sql as
$$ select set_config('request.jwt.claim.sub', u::text, false) $$;
do $t$
declare
  a uuid := '00000000-0000-0000-0000-0000000000a1';
  b uuid := '00000000-0000-0000-0000-0000000000b1';
  c uuid := '00000000-0000-0000-0000-0000000000c1';
  sp uuid; inv uuid; r text;
begin
  insert into auth.users(id,email,email_confirmed_at) values
    (a,'ana@ex.com',now()),(b,'Bia@Ex.com',now()),(c,'cris@ex.com',null);
  perform pg_temp.as_user(a);
  sp := public.create_space('Casa', 'America/Sao_Paulo');
  inv := public.create_space_invite(sp, '  bia@ex.com ');
  assert public.create_space_invite(sp, 'BIA@ex.com') = inv, 'um pendente por e-mail';
  begin perform public.create_space_invite(sp, 'ana@ex.com'); assert false;
  exception when others then assert sqlerrm = 'ALREADY_MEMBER', sqlerrm; end;
  begin perform public.create_space_invite(sp, 'invalido'); assert false;
  exception when others then assert sqlerrm = 'INVALID_EMAIL', sqlerrm; end;
  perform pg_temp.as_user(c);
  begin perform public.create_space_invite(sp, 'x@ex.com'); assert false;
  exception when others then assert sqlerrm = 'NOT_MEMBER', sqlerrm; end;
  begin perform public.accept_space_invite(inv); assert false;
  exception when others then assert sqlerrm = 'EMAIL_MISMATCH', sqlerrm; end;
  perform pg_temp.as_user(b);
  assert (select count(*) from public.my_pending_invites()) = 1, 'convidado vê o convite';
  assert not private.is_space_member(sp), 'sem acesso antes de aceitar';
  assert public.accept_space_invite(inv) = sp;
  assert public.accept_space_invite(inv) = sp, 'aceite idempotente';
  assert private.is_space_member(sp), 'membro após aceitar';
  begin perform public.leave_space(sp); exception when others then assert false; end;
  perform pg_temp.as_user(a);
  begin perform public.leave_space(sp); assert false;
  exception when others then assert sqlerrm = 'OWNER_CANNOT_LEAVE', sqlerrm; end;
  inv := public.create_space_invite(sp, 'bia@ex.com');
  update public.space_invites set expires_at = now() - interval '1 minute' where id = inv;
  assert (select status from public.list_space_invites(sp)) = 'expired';
  perform pg_temp.as_user(b);
  begin perform public.accept_space_invite(inv); assert false;
  exception when others then assert sqlerrm = 'INVITE_EXPIRED', sqlerrm; end;
  perform pg_temp.as_user(a);
  perform public.revoke_space_invite(inv);
  assert (select count(*) from public.list_space_invites(sp)) = 0;
  -- remoção de participante
  inv := public.create_space_invite(sp, 'bia@ex.com');
  perform pg_temp.as_user(b);
  perform public.accept_space_invite(inv);
  begin perform public.remove_space_member(sp, a); assert false;
  exception when others then assert sqlerrm = 'NOT_OWNER', sqlerrm; end;
  perform pg_temp.as_user(a);
  begin perform public.remove_space_member(sp, a); assert false;
  exception when others then assert sqlerrm = 'OWNER_CANNOT_LEAVE', sqlerrm; end;
  begin perform public.remove_space_member(sp, c); assert false;
  exception when others then assert sqlerrm = 'NOT_MEMBER', sqlerrm; end;
  perform public.remove_space_member(sp, b);
  perform pg_temp.as_user(b);
  assert not private.is_space_member(sp), 'removido perde o acesso';
  perform pg_temp.as_user(a);
  inv := public.create_space_invite(sp, 'bia@ex.com');
  perform pg_temp.as_user(b);
  assert public.accept_space_invite(inv) = sp, 'pode ser convidado de novo';
  raise notice 'PASSOU: convites';
end;
$t$;
