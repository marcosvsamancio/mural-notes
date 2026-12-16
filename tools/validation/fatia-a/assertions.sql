-- Assertions locais da Fatia A (descartável; não é migration do produto).
-- Linha pré-existente semeada por seed-pre.sql ANTES da migration (backfill).

select 'backfill-card' as check_name,
  state, previous_state, is_priority, is_pinned, color, archived_at, trashed_at,
  last_activity_at = '2026-01-02T00:00:00Z' as last_activity_backfill_ok
from public.cards where id='cccccccc-cccc-cccc-cccc-ccccccccccc1';
select 'backfill-tz' as check_name, timezone from public.spaces
where id='11111111-1111-1111-1111-111111111111';

do $$
declare cid uuid := 'cccccccc-cccc-cccc-cccc-ccccccccccc1';
begin
  begin
    update public.cards set state='archived', archived_at=null where id=cid;
    raise exception 'FAIL: archived sem archived_at aceito';
  exception when check_violation then raise notice 'PASS archived-sem-data';
  end;
  begin
    update public.cards set state='trash', previous_state=null, trashed_at=now() where id=cid;
    raise exception 'FAIL: trash sem previous_state aceito';
  exception when check_violation then raise notice 'PASS trash-sem-previous';
  end;
  begin
    update public.cards set state='active', archived_at=now() where id=cid;
    raise exception 'FAIL: active com archived_at aceito';
  exception when check_violation then raise notice 'PASS active-com-archived';
  end;
  begin
    update public.cards set body=null where id=cid;
    raise exception 'FAIL: text sem body aceito';
  exception when check_violation then raise notice 'PASS text-sem-body';
  end;
  begin
    update public.cards set color='vermelho' where id=cid;
    raise exception 'FAIL: color invalida aceita';
  exception when check_violation then raise notice 'PASS color-invalida';
  end;
  begin
    insert into public.cards (id, space_id, type, title, created_by)
    values ('cccccccc-cccc-cccc-cccc-ccccccccccc2','11111111-1111-1111-1111-111111111111','text','Sem corpo','aaaaaaaa-0000-0000-0000-000000000001');
    raise exception 'FAIL: text sem body (default) aceito';
  exception when check_violation then raise notice 'PASS text-default-null-body';
  end;
  begin
    insert into public.cards (id, space_id, type, title, created_by)
    values ('cccccccc-cccc-cccc-cccc-ccccccccccc3','11111111-1111-1111-1111-111111111111','list','Lista sem itens','aaaaaaaa-0000-0000-0000-000000000001');
    raise notice 'PASS list-body-null aceito';
    delete from public.cards where id='cccccccc-cccc-cccc-cccc-ccccccccccc3';
  end;
  begin
    insert into public.cards (id, space_id, type, title, body, created_by)
    values ('cccccccc-cccc-cccc-cccc-ccccccccccc4','11111111-1111-1111-1111-111111111111',null,'Tipo nulo','corpo','aaaaaaaa-0000-0000-0000-000000000001');
    raise exception 'FAIL: type nulo aceito';
  exception when not_null_violation then raise notice 'PASS type-nulo-rejeitado (NOT NULL; CHECK autossuficiente nao passa)';
  end;
  begin
    update public.cards set state='trash', previous_state='active', trashed_at=now() where id=cid;
    raise notice 'PASS trash-valido aceito';
    update public.cards set state='active', previous_state=null, trashed_at=null, archived_at=null where id=cid;
  end;
end $$;

select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001"}', false);
select 'create-explicit-tz' as check_name, s.timezone
from public.spaces s where s.id = public.create_space('Espaço Fatia A', 'America/Sao_Paulo');
do $$
declare nid uuid;
begin
  nid := public.create_space('Espaço TZ informada', 'Europe/Lisbon');
  if (select timezone from public.spaces where id=nid) <> 'Europe/Lisbon' then
    raise exception 'FAIL tz informada';
  end if;
  raise notice 'PASS tz-informada-valida';
  begin
    perform public.create_space('Espaço sem fuso', null);
    raise exception 'FAIL: fuso nulo aceito';
  exception when others then
    if sqlerrm like '%fuso%' then raise notice 'PASS tz-nula-rejeita';
    else raise; end if;
  end;
  begin
    perform public.create_space('Espaço fuso vazio', '   ');
    raise exception 'FAIL: fuso em branco aceito';
  exception when others then
    if sqlerrm like '%fuso%' then raise notice 'PASS tz-vazia-rejeita';
    else raise; end if;
  end;
  begin
    perform public.create_space('Espaço TZ ruim', 'Fuso/Inexistente');
    raise exception 'FAIL tz invalida aceita';
  exception when others then
    if sqlerrm like '%fuso%' then raise notice 'PASS tz-invalida-rejeita';
    else raise; end if;
  end;
end $$;
