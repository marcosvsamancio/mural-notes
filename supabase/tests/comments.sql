-- Comentários: autoria, imutabilidade, atividade, exclusão e Lixeira.
begin;
create sequence pg_temp.cid;
create function pg_temp.send(actor uuid, entries jsonb) returns jsonb language plpgsql as $f$
declare ids bigint[] := '{}'; es jsonb := '[]'; e jsonb; n bigint;
begin
  for e in select value from jsonb_array_elements(entries) loop
    n := nextval('pg_temp.cid'); ids := ids || n;
    es := es || jsonb_build_array(e || jsonb_build_object('clientId', n));
  end loop;
  return public.upload_crud_transaction(actor,
    private.derive_operation_id(actor::text, 'teste', ids), 'teste', ids, null, es);
end $f$;
create function pg_temp.e(t text, op text, id uuid, data jsonb default null, prev jsonb default null)
returns jsonb language sql as $f$
  select jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
    'table', t, 'op', op, 'id', id, 'opData', data, 'previousValues', prev)))
$f$;

do $t$
declare
  a uuid := '00000000-0000-0000-0000-0000000000f1';
  b uuid := '00000000-0000-0000-0000-0000000000f2';
  sp uuid; r jsonb; d jsonb; s jsonb;
  c uuid := gen_random_uuid(); m uuid := gen_random_uuid();
begin
  insert into auth.users(id,email,email_confirmed_at) values (a,'fa@ex.com',now()), (b,'fb@ex.com',now());
  perform set_config('request.jwt.claim.sub', a::text, true);
  sp := public.create_space('Comentários', 'America/Sao_Paulo');
  s := jsonb_build_object('space_id', sp);
  insert into public.cards (id,space_id,type,title,body,created_by,updated_at) values (c,sp,'text','t','',a,'2000-01-01');
  d := s || jsonb_build_object('card_id', c, 'body', 'oi', 'author_id', b);
  r := pg_temp.send(b, pg_temp.e('comments','PUT',m,d));
  assert r->>'status' = 'permanent-rejection', 'não membro';
  insert into public.space_members(space_id,user_id,role) values (sp,b,'member');
  r := pg_temp.send(a, pg_temp.e('comments','PUT',m,d));
  assert r->>'status' = 'accepted', r::text;
  assert (select author_id = a from public.comments where id = m), 'autor vem do login';
  assert (select updated_at = '2000-01-01' and last_activity_at = now() from public.cards where id = c), 'não conta como edição';
  assert (select count(*) = 1 from public.card_activity where comment_id = m), 'atividade';
  r := pg_temp.send(a, pg_temp.e('comments','PATCH',m,'{"body":"x"}',s));
  assert r->>'status' = 'permanent-rejection', 'imutável';
  r := pg_temp.send(b, pg_temp.e('comments','DELETE',m,null,s));
  assert r->>'status' = 'permanent-rejection', 'só o autor exclui';
  r := pg_temp.send(a, pg_temp.e('comments','DELETE',m,null,s));
  assert r->>'status' = 'accepted' and not exists (select 1 from public.card_activity where comment_id = m), 'exclusão';
  r := pg_temp.send(a, pg_temp.e('comments','PUT',m,d));
  assert r->>'code' = 'ENTITY_DELETED', 'não ressuscita';
  update public.cards set previous_state='active', state='trash', trashed_at=now() where id = c;
  r := pg_temp.send(a, pg_temp.e('comments','PUT',gen_random_uuid(),d));
  assert r->>'status' = 'permanent-rejection', 'Lixeira';
  assert not has_table_privilege('authenticated','public.comments','INSERT,UPDATE,DELETE'), 'sem escrita direta';
  raise notice 'PASSOU: comentários';
end $t$;
rollback;
