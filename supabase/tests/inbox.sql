-- Entrada: eventos com autor, ruído, cascata e "visto".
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
  a uuid := '00000000-0000-0000-0000-0000000000c1';
  sp uuid; r jsonb; s jsonb;
  c uuid := gen_random_uuid(); l uuid := gen_random_uuid(); i uuid := gen_random_uuid();
begin
  insert into auth.users(id,email,email_confirmed_at) values (a,'ia@ex.com',now());
  perform set_config('request.jwt.claim.sub', a::text, true);
  sp := public.create_space('E','America/Sao_Paulo'); s := jsonb_build_object('space_id', sp);
  perform set_config('request.jwt.claim.sub', '', true);  -- envio não usa auth.uid()
  r := pg_temp.send(a, pg_temp.e('cards','PUT',c, s || '{"type":"list","title":"Feira","body":""}'));
  assert r->>'status' = 'accepted', r::text;
  r := pg_temp.send(a, pg_temp.e('card_list_items','PUT',i, s || jsonb_build_object('card_id',c,'text','ovo','position',0,'is_checked',false)));
  assert r->>'status' = 'accepted', r::text;
  r := pg_temp.send(a, pg_temp.e('card_list_items','PATCH',i,'{"is_checked":true}',s));
  r := pg_temp.send(a, pg_temp.e('labels','PUT',l, s || '{"name":"Casa"}'));
  r := pg_temp.send(a, pg_temp.e('card_labels','PUT',gen_random_uuid(), s || jsonb_build_object('card_id',c,'label_id',l)));
  r := pg_temp.send(a, pg_temp.e('cards','PATCH',c,'{"is_priority":true}',s));
  assert r->>'status' = 'accepted', r::text;
  r := pg_temp.send(a, pg_temp.e('labels','DELETE',l,null,s));
  assert (select string_agg(kind, ',' order by created_at) from public.space_events where space_id = sp)
    = 'created,edited,label_created,edited,priority_on,label_deleted',
    (select string_agg(kind, ',' order by created_at) from public.space_events where space_id = sp);
  assert (select bool_and(actor_id = a) from public.space_events where space_id = sp), 'autor';
  perform set_config('request.jwt.claim.sub', a::text, true);
  perform public.mark_inbox_seen(sp, now() + interval '1 day');
  assert public.inbox_seen_at(sp) = now(), 'nunca no futuro';
  assert not has_table_privilege('authenticated','public.space_events','INSERT,UPDATE,DELETE');
  assert not has_function_privilege('authenticated','public.upload_crud_transaction_apply(uuid,uuid,text,bigint[],uuid,jsonb)','EXECUTE');
  delete from public.spaces where id = sp;  -- cascata não pode falhar
end $t$;
rollback;
