-- Etiquetas: nomes, posições, vínculos, exclusão offline e permissões.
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
  a uuid := '00000000-0000-0000-0000-0000000000e1';
  b uuid := '00000000-0000-0000-0000-0000000000e2';
  sp uuid; sp2 uuid; r jsonb; n int;
  l1 uuid := gen_random_uuid(); l2 uuid := gen_random_uuid(); l3 uuid := gen_random_uuid();
  c1 uuid := gen_random_uuid(); c2 uuid := gen_random_uuid();
  k1 uuid := gen_random_uuid(); k2 uuid := gen_random_uuid();
begin
  insert into auth.users(id,email,email_confirmed_at) values (a,'ea@ex.com',now()), (b,'eb@ex.com',now());
  perform set_config('request.jwt.claim.sub', a::text, true);
  sp := public.create_space('Etiquetas', 'America/Sao_Paulo');
  sp2 := public.create_space('Outro', 'America/Sao_Paulo');

  r := pg_temp.send(a, pg_temp.e('labels','PUT',l1, jsonb_build_object('space_id',sp,'name','  Café   da  casa ','color','#aa0000','position',9)));
  assert r->>'status' = 'accepted', r::text;
  assert (select name = 'Café da casa' and position = 0 from public.labels where id = l1), 'nome limpo e posição do servidor';
  r := pg_temp.send(a, pg_temp.e('labels','PUT',l2, jsonb_build_object('space_id',sp,'name','CAFE DA CASA')));
  assert (select name = 'CAFE DA CASA (2)' and position = 1 from public.labels where id = l2), 'duplicata ganha sufixo';
  r := pg_temp.send(a, pg_temp.e('labels','PATCH',l2, '{"name":"café da casa"}', jsonb_build_object('space_id',sp)));
  assert (select name = 'café da casa (2)' from public.labels where id = l2), 'renomear também';
  r := pg_temp.send(a, pg_temp.e('labels','PATCH',l2, '{"position":0}', jsonb_build_object('space_id',sp)));
  assert (select position = 0 from public.labels where id = l2), 'reordenar';
  r := pg_temp.send(a, pg_temp.e('labels','PUT',l3, jsonb_build_object('space_id',sp,'name',repeat('x',60))));
  r := pg_temp.send(a, pg_temp.e('labels','PUT',gen_random_uuid(), jsonb_build_object('space_id',sp,'name',repeat('x',60))));
  assert exists (select 1 from public.labels where space_id = sp and char_length(name) = 60 and name like '% (2)'), 'sufixo respeita 60';
  r := pg_temp.send(a, pg_temp.e('labels','PUT',gen_random_uuid(), jsonb_build_object('space_id',sp,'name','   ')));
  assert r->>'status' = 'permanent-rejection', 'nome vazio';

  r := pg_temp.send(a,
    pg_temp.e('cards','PUT',c1, jsonb_build_object('space_id',sp,'type','text','title','um','body',''))
    || pg_temp.e('card_labels','PUT',k1, jsonb_build_object('space_id',sp,'card_id',c1,'label_id',l1)));
  assert r->>'status' = 'accepted', r::text;
  r := pg_temp.send(a, pg_temp.e('card_labels','PUT',k2, jsonb_build_object('space_id',sp,'card_id',c1,'label_id',l1)));
  assert r->>'status' = 'accepted' and (select count(*) = 1 from public.card_labels where card_id = c1), 'vínculo repetido';
  r := pg_temp.send(a, pg_temp.e('card_labels','DELETE',k2, null, jsonb_build_object('space_id',sp,'card_id',c1,'label_id',l1)));
  assert r->>'status' = 'accepted' and not exists (select 1 from public.card_labels where card_id = c1), 'remove pelo par';
  perform pg_temp.send(a, pg_temp.e('card_labels','PUT',k1, jsonb_build_object('space_id',sp,'card_id',c1,'label_id',l1)));

  r := pg_temp.send(a, pg_temp.e('labels','DELETE',l1, null, jsonb_build_object('space_id',sp)));
  assert r->>'status' = 'accepted', r::text;
  assert exists (select 1 from public.cards where id = c1) and not exists (select 1 from public.card_labels where label_id = l1), 'excluir não apaga cartão';
  assert exists (select 1 from public.sync_tombstones where entity_type = 'labels' and entity_id = l1), 'tombstone';
  r := pg_temp.send(a,
    pg_temp.e('cards','PUT',c2, jsonb_build_object('space_id',sp,'type','text','title','dois','body',''))
    || pg_temp.e('card_labels','PUT',gen_random_uuid(), jsonb_build_object('space_id',sp,'card_id',c2,'label_id',l1)));
  assert r->>'status' = 'accepted' and exists (select 1 from public.cards where id = c2), 'cartão offline preservado';
  r := pg_temp.send(a, pg_temp.e('labels','PATCH',l1, '{"name":"volta"}', jsonb_build_object('space_id',sp)));
  assert r->>'code' = 'ENTITY_DELETED', r::text;
  r := pg_temp.send(a, pg_temp.e('labels','DELETE',l1, null, jsonb_build_object('space_id',sp)));
  assert r->>'status' = 'accepted', 'excluir de novo é aceito';

  r := pg_temp.send(a, pg_temp.e('card_labels','PUT',gen_random_uuid(), jsonb_build_object('space_id',sp2,'card_id',c1,'label_id',l2)));
  assert r->>'status' = 'permanent-rejection', 'vínculo entre espaços';
  r := pg_temp.send(b, pg_temp.e('labels','PATCH',l2, '{"name":"invasor"}', jsonb_build_object('space_id',sp)));
  assert r->>'status' = 'permanent-rejection', 'não membro';

  assert not has_table_privilege('authenticated','public.labels','INSERT,UPDATE,DELETE'), 'sem escrita direta';
  assert not has_table_privilege('authenticated','public.card_labels','INSERT,UPDATE,DELETE'), 'sem escrita direta';
  select count(*) into n from pg_publication_tables where pubname = 'powersync' and tablename in ('labels','card_labels');
  assert n = 2, 'publicação';
  execute 'set local role authenticated';
  perform set_config('request.jwt.claim.sub', b::text, true);
  assert (select count(*) = 0 from public.labels), 'RLS: não membro não lê';
  execute 'reset role';
  raise notice 'PASSOU: etiquetas';
end $t$;
rollback;
