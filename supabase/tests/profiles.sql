-- Nomes: só quem divide espaço enxerga.
begin;
do $t$
declare a uuid := '00000000-0000-0000-0000-0000000000b1'; b uuid := '00000000-0000-0000-0000-0000000000b2'; s uuid;
begin
  insert into auth.users(id,email,email_confirmed_at) values (a,'na@ex.com',now()), (b,'nb@ex.com',now());
  perform set_config('request.jwt.claim.sub', b::text, true);
  perform public.set_display_name('  Bia   Souza ');
  assert (select display_name = 'Bia Souza' from public.list_profiles()), 'nome limpo';
  perform set_config('request.jwt.claim.sub', a::text, true);
  assert not exists (select 1 from public.list_profiles()), 'estranho não vê';
  s := public.create_space('N','America/Sao_Paulo');
  insert into public.space_members(space_id,user_id,role) values (s,b,'member');
  assert exists (select 1 from public.list_profiles() where user_id = b), 'colega vê';
  assert not has_table_privilege('authenticated','public.profiles','SELECT,INSERT,UPDATE'), 'sem acesso direto';
  assert not has_function_privilege('anon','public.list_profiles()','EXECUTE'), 'anon não executa';
end $t$;
rollback;
