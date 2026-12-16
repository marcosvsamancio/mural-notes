-- =============================================================================
-- Tarefa 7.9.8 — Upload do PowerSync: receipts, tombstones, atividade e rotina
-- transacional de aplicação de transações CRUD (somente `cards` nesta fatia).
--
-- Ambiente autorizado: projeto `Mural-teste` (Supabase) — nunca produção/Nós.
-- Pré-requisito: migration da POC 20261211190000 aplicada (spaces,
-- space_members, cards, schema private, funções de autorização).
--
-- Desenho (especificação §§2.15, 2.16, 7.1; decisões 7.9.2–7.9.7):
--   * mutation_receipts: PK (actor_id, operation_id); result mínimo;
--     retenção indefinida; privada (sem acesso de anon/authenticated).
--   * sync_tombstones: anti-ressurreição; privada; fora da publicação.
--   * Derivação v1 do operation_id reproduzida em PL/pgSQL (Alternativa A):
--     o servidor recalcula com actor = sub do JWT validado pela Edge Function
--     e compara com o valor enviado pelo cliente.
--   * public.upload_crud_transaction(...): SECURITY DEFINER, executável apenas
--     por service_role (a Edge Function valida o JWT e passa o actor).
--     Insere o recibo PRIMEIRO (ponto de serialização na PK); em rejeição
--     permanente, um sub-bloco com exceção desfaz recibo+efeitos antes de
--     responder o desfecho genérico — rejeição nunca gera recibo.
--
-- Escopo v1 deliberado (schema remoto atual é o da POC, 3 tabelas):
--   * aceita somente entradas da tabela `cards` (PUT/PATCH/DELETE);
--   * spaces/space_members ficam fora da fila (RPC online, conforme §7);
--   * card_activity mínima (created/updated; comments ainda não existem no
--     schema remoto, logo não há comment_id nesta fatia).
-- =============================================================================

-- SHA-256 nativo do PostgreSQL (pg_catalog.sha256, PG >= 11): nenhuma extensão.

-- -----------------------------------------------------------------------------
-- 1. Tabelas privadas
-- -----------------------------------------------------------------------------

create table if not exists public.mutation_receipts (
  actor_id uuid not null,
  operation_id uuid not null,
  result text not null,
  processed_at timestamptz not null default now(),
  primary key (actor_id, operation_id)
);

comment on table public.mutation_receipts is
  'Idempotência do upload (7.9.8): uma linha por operação aceita; sem payload.';

create table if not exists public.sync_tombstones (
  entity_type text not null,
  entity_id uuid not null,
  space_id uuid not null,
  deleted_at timestamptz not null default now(),
  operation_id uuid,
  primary key (entity_type, entity_id),
  constraint sync_tombstones_entity_type_check
    check (entity_type in ('spaces', 'cards', 'card_list_items', 'labels', 'comments'))
);

comment on table public.sync_tombstones is
  'Anti-ressurreição (7.9.8): impede operações distintas de recriar entidade excluída.';

create index if not exists sync_tombstones_space_idx
  on public.sync_tombstones (space_id, entity_type);

-- FK composta das filhas exige UNIQUE(id, space_id) em cards.
do $cards_unique$
begin
  if not exists (
    select 1 from pg_catalog.pg_constraint
    where conname = 'cards_id_space_unique' and conrelid = 'public.cards'::regclass
  ) then
    alter table public.cards
      add constraint cards_id_space_unique unique (id, space_id);
  end if;
end;
$cards_unique$;

create table if not exists public.card_activity (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null,
  card_id uuid not null,
  actor_id uuid not null references auth.users (id) on delete restrict,
  activity_type text not null,
  created_at timestamptz not null default now(),
  constraint card_activity_type_check
    check (activity_type in ('created', 'updated', 'commented')),
  constraint card_activity_card_space_fk
    foreign key (card_id, space_id)
    references public.cards (id, space_id) on delete cascade
);

comment on table public.card_activity is
  'Entrada mínima da fatia 7.9.8 (created/updated de cards). Gerada só no servidor, na mesma transação da operação.';

create index if not exists card_activity_space_created_idx
  on public.card_activity (space_id, created_at desc, id desc);
create index if not exists card_activity_card_created_idx
  on public.card_activity (card_id, created_at);

alter table public.mutation_receipts enable row level security;
alter table public.sync_tombstones enable row level security;
alter table public.card_activity enable row level security;

revoke all on table public.mutation_receipts, public.sync_tombstones,
  public.card_activity
  from public, anon, authenticated;
-- service_role acessa via bypass de RLS; nenhum grant de cliente é concedido.
-- (Nenhuma publicação PowerSync inclui estas tabelas.)

-- -----------------------------------------------------------------------------
-- 2. Derivação v1 do operation_id (mesma forma canônica do cliente)
-- -----------------------------------------------------------------------------

create or replace function private.derive_operation_id(
  p_actor text, p_powersync_client_id text, p_crud_client_ids bigint[])
returns uuid
language plpgsql
immutable
security definer
set search_path = ''
as $function$
declare
  canonical text;
  hex text;
  variant_digit text;
begin
  canonical := 'mural-compartilhado/operation-identity/v1' || chr(10) ||
    octet_length(p_actor)::text || ':' || p_actor || chr(10) ||
    octet_length(p_powersync_client_id)::text || ':' || p_powersync_client_id || chr(10) ||
    coalesce(array_length(p_crud_client_ids, 1), 0)::text || ':[' ||
    coalesce(array_to_string(p_crud_client_ids, ','), '') || ']';
  hex := encode(pg_catalog.sha256(convert_to(canonical, 'UTF8')), 'hex');
  variant_digit := lpad(
    pg_catalog.to_hex((('x' || substr(hex, 17, 1))::bit(4)::int & 3) | 8), 1, '0');
  hex := substr(hex, 1, 12) || '8' || substr(hex, 14, 3) || variant_digit || substr(hex, 18);
  return (substr(hex, 1, 8) || '-' || substr(hex, 9, 4) || '-' || substr(hex, 13, 4) ||
          '-' || substr(hex, 17, 4) || '-' || substr(hex, 21, 12))::uuid;
end;
$function$;

revoke all on function private.derive_operation_id(text, text, bigint[])
  from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 3. Rotina transacional de upload (somente service_role executa)
-- -----------------------------------------------------------------------------

create or replace function public.upload_crud_transaction(
  p_actor_id uuid,
  p_operation_id uuid,
  p_powersync_client_id text,
  p_crud_client_ids bigint[],
  p_routing_space_id uuid,
  p_entries jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_generic jsonb;
  v_expected uuid;
  v_inserted int;
  v_entry jsonb;
  v_op text;
  v_table text;
  v_id uuid;
  v_data jsonb;
  v_tx_space uuid := null;
  v_entry_space uuid;
  v_card_space uuid;
  v_existed boolean;
  v_activity_done uuid[] := '{}';
  v_existing_result text;
  v_already_space uuid;
begin
  v_generic := jsonb_build_object(
    'status', 'permanent-rejection',
    'code', 'rejected',
    'operationId', p_operation_id);

  -- Validação estrutural mínima (sem recibo em qualquer falha).
  if p_actor_id is null
     or p_operation_id is null
     or p_powersync_client_id is null
     or btrim(p_powersync_client_id) = ''
     or p_crud_client_ids is null
     or coalesce(array_length(p_crud_client_ids, 1), 0) = 0
     or exists (select 1 from unnest(p_crud_client_ids) as cid where cid <= 0)
     or p_entries is null
     or jsonb_typeof(p_entries) <> 'array'
     or jsonb_array_length(p_entries) = 0
     or jsonb_array_length(p_entries) <> coalesce(array_length(p_crud_client_ids, 1), 0)
  then
    return v_generic;
  end if;

  -- Alternativa A: recalcular com o ator do JWT e comparar.
  v_expected := private.derive_operation_id(
    p_actor_id::text, p_powersync_client_id, p_crud_client_ids);
  if v_expected is distinct from p_operation_id then
    return v_generic;
  end if;

  -- clientIds das entradas devem ser exatamente os declarados, na ordem.
  begin
    for v_entry in select value from jsonb_array_elements(p_entries) loop
      if jsonb_typeof(v_entry) <> 'object'
         or (v_entry ->> 'clientId') is null
         or (v_entry ->> 'clientId')::bigint is null
      then
        return v_generic;
      end if;
    end loop;
    if (select array_agg((value ->> 'clientId')::bigint order by ordinality)
          from jsonb_array_elements(p_entries) with ordinality) is distinct
       from p_crud_client_ids then
      return v_generic;
    end if;
  exception when others then
    return v_generic;
  end;

  -- Subtransação: rejeição permanente desfaz recibo+efeitos juntos.
  begin
    -- Ponto de serialização: inserção do recibo primeiro (7.9.7 §5).
    insert into public.mutation_receipts (actor_id, operation_id, result)
    values (p_actor_id, p_operation_id, 'applied')
    on conflict do nothing;
    get diagnostics v_inserted = row_count;

    if v_inserted = 0 then
      -- Já processada (ou corrida perdida): revalidar autorização AGORA.
      v_already_space := p_routing_space_id;
      if v_already_space is null then
        select c.space_id into v_already_space
        from jsonb_array_elements(p_entries) as e
        join public.cards as c on c.id = (e ->> 'id')::uuid
        limit 1;
      end if;
      if v_already_space is null
         or not exists (select 1 from public.space_members as m
                        where m.space_id = v_already_space
                          and m.user_id = p_actor_id) then
        raise exception using errcode = 'P0001',
          message = 'MURAL_PERMANENT_REJECTION';
      end if;
      select result into v_existing_result
      from public.mutation_receipts
      where actor_id = p_actor_id and operation_id = p_operation_id;
      return jsonb_build_object(
        'status', 'accepted',
        'operationId', p_operation_id,
        'alreadyProcessed', true,
        'result', coalesce(v_existing_result, 'applied'));
    end if;

    -- Aplicação sequencial das entradas (somente cards nesta fatia).
    for v_entry in select value from jsonb_array_elements(p_entries) loop
      v_op := v_entry ->> 'op';
      v_table := v_entry ->> 'table';
      if v_table is distinct from 'cards'
         or v_op not in ('PUT', 'PATCH', 'DELETE')
         or (v_entry ->> 'id') is null then
        raise exception using errcode = 'P0001',
          message = 'MURAL_PERMANENT_REJECTION';
      end if;
      begin
        v_id := (v_entry ->> 'id')::uuid;
      exception when others then
        raise exception using errcode = 'P0001',
          message = 'MURAL_PERMANENT_REJECTION';
      end;
      v_data := v_entry -> 'opData';

      -- Tombstone do próprio card barra qualquer operação nova sobre ele,
      -- exceto o DELETE que o criou (ele ainda não existe nesse ponto).
      if exists (select 1 from public.sync_tombstones as t
                 where t.entity_type = 'cards' and t.entity_id = v_id) then
        raise exception using errcode = 'P0001',
          message = 'MURAL_PERMANENT_REJECTION';
      end if;

      -- Espaço autoritativo: PUT declara (conferido abaixo); PATCH/DELETE
      -- leem a linha vigente. Lock do espaço antes do lock do card (§3.6).
      if v_op = 'PUT' then
        if v_data is null or jsonb_typeof(v_data) <> 'object'
           or (v_data ->> 'space_id') is null then
          raise exception using errcode = 'P0001',
            message = 'MURAL_PERMANENT_REJECTION';
        end if;
        begin
          v_entry_space := (v_data ->> 'space_id')::uuid;
        exception when others then
          raise exception using errcode = 'P0001',
            message = 'MURAL_PERMANENT_REJECTION';
        end;
      else
        select c.space_id into v_card_space from public.cards as c where c.id = v_id;
        if v_card_space is null then
          raise exception using errcode = 'P0001',
            message = 'MURAL_PERMANENT_REJECTION';
        end if;
        v_entry_space := v_card_space;
      end if;

      if v_tx_space is null then
        v_tx_space := v_entry_space;
        if not exists (select 1 from public.spaces as s
                       where s.id = v_tx_space for update) then
          raise exception using errcode = 'P0001',
            message = 'MURAL_PERMANENT_REJECTION';
        end if;
        if not exists (select 1 from public.space_members as m
                       where m.space_id = v_tx_space
                         and m.user_id = p_actor_id) then
          raise exception using errcode = 'P0001',
            message = 'MURAL_PERMANENT_REJECTION';
        end if;
      elsif v_entry_space is distinct from v_tx_space then
        raise exception using errcode = 'P0001',
          message = 'MURAL_PERMANENT_REJECTION';
      end if;

      if v_op = 'PUT' then
        -- Imutabilidade: PUT sobre card existente não pode trocar o espaço.
        select c.space_id into v_card_space from public.cards as c where c.id = v_id for update;
        v_existed := found;
        if v_existed and v_card_space is distinct from v_entry_space then
          raise exception using errcode = 'P0001',
            message = 'MURAL_PERMANENT_REJECTION';
        end if;
        if exists (select 1 from jsonb_object_keys(v_data) as k
                   where k not in ('space_id', 'type', 'title', 'body',
                                   'created_by', 'created_at', 'updated_at')) then
          raise exception using errcode = 'P0001',
            message = 'MURAL_PERMANENT_REJECTION';
        end if;
        insert into public.cards (id, space_id, type, title, body, created_by)
        values (
          v_id,
          v_entry_space,
          coalesce(nullif(v_data ->> 'type', ''), 'text'),
          coalesce(v_data ->> 'title', ''),
          coalesce(v_data ->> 'body', ''),
          p_actor_id)
        on conflict (id) do update set
          type = excluded.type,
          title = excluded.title,
          body = excluded.body;
        if not (v_id = any (v_activity_done)) then
          insert into public.card_activity (space_id, card_id, actor_id, activity_type)
          values (v_entry_space, v_id, p_actor_id,
                  case when v_existed then 'updated' else 'created' end);
          v_activity_done := v_activity_done || v_id;
        end if;

      elsif v_op = 'PATCH' then
        if v_data is null or jsonb_typeof(v_data) <> 'object'
           or (select count(*) from jsonb_object_keys(v_data)) = 0 then
          raise exception using errcode = 'P0001',
            message = 'MURAL_PERMANENT_REJECTION';
        end if;
        if exists (select 1 from jsonb_object_keys(v_data) as k
                   where k not in ('space_id', 'type', 'title', 'body',
                                   'created_by', 'created_at', 'updated_at')) then
          raise exception using errcode = 'P0001',
            message = 'MURAL_PERMANENT_REJECTION';
        end if;
        -- Lock do card (ordem: espaço já travado) e revalidação do espaço.
        select c.space_id into v_card_space
        from public.cards as c where c.id = v_id for update;
        if not found or v_card_space is distinct from v_tx_space then
          raise exception using errcode = 'P0001',
            message = 'MURAL_PERMANENT_REJECTION';
        end if;
        -- Imutabilidade/autoria: valor presente e diverso rejeita.
        if (v_data ? 'space_id' and (v_data ->> 'space_id') is distinct from v_card_space::text)
           or (v_data ? 'created_by' and (v_data ->> 'created_by') is distinct from p_actor_id::text) then
          raise exception using errcode = 'P0001',
            message = 'MURAL_PERMANENT_REJECTION';
        end if;
        if (v_data ? 'type' and (v_data ->> 'type') is null)
           or (v_data ? 'title' and (v_data ->> 'title') is null)
           or (v_data ? 'body' and (v_data ->> 'body') is null) then
          raise exception using errcode = 'P0001',
            message = 'MURAL_PERMANENT_REJECTION';
        end if;
        update public.cards as c set
          type = case when v_data ? 'type' then v_data ->> 'type' else c.type end,
          title = case when v_data ? 'title' then v_data ->> 'title' else c.title end,
          body = case when v_data ? 'body' then v_data ->> 'body' else c.body end
        where c.id = v_id;
        if not (v_id = any (v_activity_done)) then
          insert into public.card_activity (space_id, card_id, actor_id, activity_type)
          values (v_tx_space, v_id, p_actor_id, 'updated');
          v_activity_done := v_activity_done || v_id;
        end if;

      else -- DELETE
        select c.space_id into v_card_space
        from public.cards as c where c.id = v_id for update;
        if not found or v_card_space is distinct from v_tx_space then
          raise exception using errcode = 'P0001',
            message = 'MURAL_PERMANENT_REJECTION';
        end if;
        delete from public.cards as c where c.id = v_id;
        insert into public.sync_tombstones (entity_type, entity_id, space_id, operation_id)
        values ('cards', v_id, v_tx_space, p_operation_id)
        on conflict do nothing;
      end if;
    end loop;

    return jsonb_build_object(
      'status', 'accepted',
      'operationId', p_operation_id,
      'alreadyProcessed', false);
  exception
    when raise_exception then
      if sqlerrm = 'MURAL_PERMANENT_REJECTION' then
        return v_generic;
      end if;
      raise;
  end;
end;
$function$;

comment on function public.upload_crud_transaction(uuid, uuid, text, bigint[], uuid, jsonb) is
  'Aplica uma transação CRUD PowerSync (somente cards) com receipt idempotente. Executável apenas por service_role; actor vem do JWT validado na Edge Function.';

revoke all on function public.upload_crud_transaction(uuid, uuid, text, bigint[], uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.upload_crud_transaction(uuid, uuid, text, bigint[], uuid, jsonb)
  to service_role;

notify pgrst, 'reload schema';
