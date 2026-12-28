-- Cartão Evento pelo envio: horário, dia inteiro e formatos inválidos.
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
  a uuid := '00000000-0000-0000-0000-0000000000d1';
  sp uuid; r jsonb; s jsonb; c uuid := gen_random_uuid();
begin
  insert into auth.users(id,email,email_confirmed_at) values (a,'ev@ex.com',now());
  perform set_config('request.jwt.claim.sub', a::text, true);
  sp := public.create_space('Ev','America/Sao_Paulo'); s := jsonb_build_object('space_id', sp);
  r := pg_temp.send(a, pg_temp.e('cards','PUT',c, s || '{"type":"event","title":"Culto","starts_at":"2027-01-03T22:00:00Z","location":"Sede"}'));
  assert r->>'status' = 'accepted', r::text;
  r := pg_temp.send(a, jsonb_build_array(jsonb_build_object('table','cards','op','PATCH','id',c,'previousValues',s,
    'opData','{"starts_at":null,"start_date":"2027-01-03","end_date":"2027-01-05","notes":"levar"}'::jsonb)));
  assert r->>'status' = 'accepted', r::text;
  assert (select end_date = '2027-01-05' and starts_at is null and location = 'Sede' from public.cards where id = c);
  r := pg_temp.send(a, pg_temp.e('cards','PATCH',c,'{"starts_at":"2027-01-03T22:00:00Z"}',s));
  assert r->>'status' = 'permanent-rejection', 'não mistura formatos';
  r := pg_temp.send(a, pg_temp.e('cards','PUT',gen_random_uuid(), s || '{"type":"event","title":"sem data"}'));
  assert r->>'status' = 'permanent-rejection', 'exige data';
end $t$;
rollback;
