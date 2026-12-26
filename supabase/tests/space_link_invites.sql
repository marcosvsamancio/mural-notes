create or replace function pg_temp.as_user(u uuid) returns void language sql as
$$ select set_config('request.jwt.claim.sub', u::text, false) $$;
do $t$
declare
  a uuid := '00000000-0000-0000-0000-0000000000a2';
  b uuid := '00000000-0000-0000-0000-0000000000b2';
  c uuid := '00000000-0000-0000-0000-0000000000c2';
  d uuid := '00000000-0000-0000-0000-0000000000d2';
  sp uuid; tok text; tok2 text; lid uuid;
begin
  insert into auth.users(id,email,email_confirmed_at) values
    (a,'ana2@ex.com',now()),(b,'bia2@ex.com',now()),(c,'cris2@ex.com',now()),(d,'davi2@ex.com',null);
  perform pg_temp.as_user(a);
  sp := public.create_space('Link', 'America/Sao_Paulo');
  tok := public.create_space_link_invite(sp);
  assert length(tok) = 64, 'token longo';
  assert not exists (select 1 from public.space_link_invites where token_hash = tok::bytea), 'token não armazenado em claro';
  assert (select count(*) from public.list_space_link_invites(sp)) = 1;
  perform pg_temp.as_user(b);
  assert (select space_name from public.preview_space_link_invite(tok)) = 'Link';
  begin perform public.preview_space_link_invite('errado'); assert false;
  exception when others then assert sqlerrm = 'INVALID_LINK', sqlerrm; end;
  assert not private.is_space_member(sp), 'sem acesso antes de aceitar';
  assert public.accept_space_link_invite(tok) = sp;
  assert public.accept_space_link_invite(tok) = sp, 'idempotente para quem aceitou';
  assert private.is_space_member(sp);
  perform pg_temp.as_user(c);
  begin perform public.accept_space_link_invite(tok); assert false;
  exception when others then assert sqlerrm = 'INVALID_LINK', sqlerrm; end;
  perform pg_temp.as_user(a);
  tok2 := public.create_space_link_invite(sp);
  select id into lid from public.list_space_link_invites(sp);
  perform public.revoke_space_link_invite(lid);
  perform pg_temp.as_user(c);
  begin perform public.accept_space_link_invite(tok2); assert false;
  exception when others then assert sqlerrm = 'INVALID_LINK', sqlerrm; end;
  perform pg_temp.as_user(a);
  tok2 := public.create_space_link_invite(sp);
  update public.space_link_invites set expires_at = now() - interval '1 minute';
  perform pg_temp.as_user(c);
  begin perform public.accept_space_link_invite(tok2); assert false;
  exception when others then assert sqlerrm = 'INVALID_LINK', sqlerrm; end;
  perform pg_temp.as_user(a);
  tok2 := public.create_space_link_invite(sp);
  perform pg_temp.as_user(d);
  begin perform public.accept_space_link_invite(tok2); assert false;
  exception when others then assert sqlerrm = 'EMAIL_NOT_CONFIRMED', sqlerrm; end;
  perform pg_temp.as_user(c);
  begin perform public.create_space_link_invite(sp); assert false;
  exception when others then assert sqlerrm = 'NOT_MEMBER', sqlerrm; end;
  raise notice 'PASSOU: convite por link';
end;
$t$;
