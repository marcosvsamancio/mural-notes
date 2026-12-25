do $t$
declare
  a uuid := '00000000-0000-0000-0000-0000000000a9';
  sp uuid; old_c uuid; new_c uuid; arc uuid; n int;
begin
  insert into auth.users(id,email,email_confirmed_at) values (a,'p@ex.com',now());
  perform set_config('request.jwt.claim.sub', a::text, false);
  sp := public.create_space('Lixeira', 'America/Sao_Paulo');
  assert exists (select 1 from public.space_settings where space_id = sp), 'configuração criada';
  insert into public.cards (space_id,type,title,body,created_by) values (sp,'text','velho','',a) returning id into old_c;
  insert into public.cards (space_id,type,title,body,created_by) values (sp,'text','novo','',a) returning id into new_c;
  insert into public.cards (space_id,type,title,body,created_by) values (sp,'text','arq','',a) returning id into arc;
  update public.cards set previous_state='active', state='trash', trashed_at = now() - interval '31 days' where id = old_c;
  update public.cards set previous_state='active', state='trash', trashed_at = now() - interval '29 days' where id = new_c;
  update public.cards set state='archived', archived_at = now() - interval '400 days' where id = arc;
  n := private.purge_expired_trash();
  assert n = 1, 'só o vencido: ' || n;
  assert not exists (select 1 from public.cards where id = old_c), 'vencido excluído';
  assert exists (select 1 from public.sync_tombstones where entity_id = old_c), 'tombstone criado';
  assert exists (select 1 from public.cards where id = new_c), 'recente preservado';
  assert exists (select 1 from public.cards where id = arc), 'arquivado nunca expira';
  update public.space_settings set trash_retention_days = 7 where space_id = sp;
  update public.cards set trashed_at = now() - interval '8 days' where id = new_c;
  n := private.purge_expired_trash();
  assert n = 1 and not exists (select 1 from public.cards where id = new_c), 'retenção do espaço: n=' || n || ' dias=' || (select trash_retention_days from public.space_settings where space_id = sp) || ' ' || (select coalesce(trashed_at::text,'-') from public.cards where id = new_c);
  assert private.purge_expired_trash() = 0, 'idempotente';
  raise notice 'PASSOU: limpeza da lixeira';
end;
$t$;
