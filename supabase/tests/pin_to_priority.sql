-- Pedido antigo de fixar vira Prioridade.
begin;
do $t$
declare u uuid := '00000000-0000-0000-0000-0000000000aa'; s uuid; c uuid := gen_random_uuid();
begin
  insert into auth.users(id,email,email_confirmed_at) values (u,'pp@ex.com',now());
  perform set_config('request.jwt.claim.sub', u::text, true);
  s := public.create_space('P','America/Sao_Paulo');
  insert into public.cards(id,space_id,type,title,body,created_by) values (c,s,'text','t','',u);
  update public.cards set is_pinned = true where id = c;
  assert (select is_priority and not is_pinned from public.cards where id = c);
end $t$;
rollback;
