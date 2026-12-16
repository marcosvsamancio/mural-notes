-- =============================================================================
-- Tarefa 8.3 (Fatia A) — Completar cards ao contrato v1.1.0 (§2.6) e
-- adicionar spaces.timezone (§2.2). PREPARADA para revisão; NÃO aplicada
-- remotamente por esta tarefa.
--
-- Escopo: somente as colunas/CHECKs/índices desta fatia. Nenhuma tabela
-- nova, nenhuma tabela filha, nenhuma RPC nova além da atualização de
-- assinatura de create_space para o contrato (p_name, p_timezone).
--
-- Backfill (explícito, sem depender de implícitos):
--   * cards.state='active', previous_state/archived_at/trashed_at/color NULOS,
--     is_priority/is_pinned=false (defaults das colunas novas).
--   * cards.last_activity_at := COALESCE(updated_at, created_at) nas linhas
--     existentes; depois NOT NULL + DEFAULT now().
--   * cards.body: a POC o tem NOT NULL DEFAULT ''; a spec final o quer
--     anulável com DEFAULT NULL (body<=>type='text'). As linhas existentes
--     mantêm '' (não nulo), que já satisfaz o CHECK para type='text'; o
--     default passa a NULL para inserções futuras (text exige valor
--     explícito não nulo; demais tipos, NULL).
--   * spaces.timezone := 'America/Sao_Paulo' nas linhas existentes
--     (backfill via UPDATE; a coluna NÃO tem DEFAULT — decisão aprovada
--     na revisão da Fatia A: o fuso é sempre explícito na criação).
--     Justificativa: valor padrão de implantação aprovado; nenhum evento
--     existe ainda nesses espaços, logo nenhum instante é reinterpretado.
--     A UI futura de criação de espaços deve apresentar o campo de fuso
--     iniciado em 'America/Sao_Paulo' e enviar o valor explicitamente
--     (requisito registrado; a interface pertence a etapa própria).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. cards: colunas novas (defaults já são o backfill, exceto last_activity_at)
-- -----------------------------------------------------------------------------

alter table public.cards
  add column if not exists state text not null default 'active',
  add column if not exists previous_state text,
  add column if not exists is_priority boolean not null default false,
  add column if not exists is_pinned boolean not null default false,
  add column if not exists color text,
  add column if not exists archived_at timestamptz,
  add column if not exists trashed_at timestamptz,
  add column if not exists last_activity_at timestamptz;

update public.cards
set last_activity_at = coalesce(updated_at, created_at)
where last_activity_at is null;

alter table public.cards
  alter column last_activity_at set default now(),
  alter column last_activity_at set not null,
  alter column body drop not null,
  alter column body set default null;

-- -----------------------------------------------------------------------------
-- 2. cards: CHECKs de coerência (formulações null-safe, D-205)
-- -----------------------------------------------------------------------------

do $cards_checks$
begin
  if not exists (
    select 1 from pg_catalog.pg_constraint
    where conname = 'cards_state_check' and conrelid = 'public.cards'::regclass
  ) then
    alter table public.cards
      add constraint cards_state_check
      check (state in ('active', 'archived', 'trash'));
  end if;

  if not exists (
    select 1 from pg_catalog.pg_constraint
    where conname = 'cards_state_coherence_check'
    and conrelid = 'public.cards'::regclass
  ) then
    alter table public.cards
      add constraint cards_state_coherence_check
      check (
        (state is not distinct from 'active'
          and previous_state is null
          and trashed_at is null
          and archived_at is null)
        or (state is not distinct from 'archived'
          and previous_state is null
          and trashed_at is null
          and archived_at is not null)
        or (state is not distinct from 'trash'
          and previous_state is not distinct from 'active'
          and trashed_at is not null
          and archived_at is null)
        or (state is not distinct from 'trash'
          and previous_state is not distinct from 'archived'
          and trashed_at is not null
          and archived_at is not null)
      );
  end if;

  if not exists (
    select 1 from pg_catalog.pg_constraint
    where conname = 'cards_body_type_check'
    and conrelid = 'public.cards'::regclass
  ) then
    alter table public.cards
      add constraint cards_body_type_check
      -- Autossuficiente: IS NOT DISTINCT FROM nunca avalia NULL (a forma
      -- literal com IS não é válida na gramática do PostgreSQL).
      check ((type = 'text') is not distinct from (body is not null));
  end if;

  if not exists (
    select 1 from pg_catalog.pg_constraint
    where conname = 'cards_color_check'
    and conrelid = 'public.cards'::regclass
  ) then
    alter table public.cards
      add constraint cards_color_check
      check (color is null or color ~ '^#[0-9A-Fa-f]{6}$');
  end if;
end;
$cards_checks$;

create index if not exists cards_space_state_pinned_idx
  on public.cards (space_id, state, is_pinned desc, last_activity_at desc);
create index if not exists cards_space_state_archived_idx
  on public.cards (space_id, state, archived_at desc);
create index if not exists cards_space_state_trashed_idx
  on public.cards (space_id, state, trashed_at);

-- -----------------------------------------------------------------------------
-- 3. spaces.timezone (backfill + NOT NULL + CHECK) e create_space do contrato
-- -----------------------------------------------------------------------------

alter table public.spaces
  add column if not exists timezone text;

update public.spaces
set timezone = 'America/Sao_Paulo'
where timezone is null;

alter table public.spaces
  alter column timezone set not null;

do $spaces_tz_check$
begin
  if not exists (
    select 1 from pg_catalog.pg_constraint
    where conname = 'spaces_timezone_nonempty'
    and conrelid = 'public.spaces'::regclass
  ) then
    alter table public.spaces
      add constraint spaces_timezone_nonempty
      check (btrim(timezone) <> '');
  end if;
end;
$spaces_tz_check$;

comment on column public.spaces.timezone is
  'Identificador IANA do fuso do espaço (spec §2.2). TEXT NOT NULL sem DEFAULT: o fuso é sempre explícito na criação (backfill da Fatia A: America/Sao_Paulo).';

-- Contrato aprovado na revisão da Fatia A: create_space(p_name, p_timezone)
-- com timezone OBRIGATÓRIO e explícito (sem default de parâmetro): a RPC
-- rejeita fuso ausente/nulo/vazio/só-espaços e valida o identificador
-- contra pg_timezone_names. O padrão de implantação 'America/Sao_Paulo' é
-- apenas o valor inicial sugerido pela interface futura — o servidor nunca
-- o infere nem o aplica por conta própria.
-- Dependências da assinatura antiga verificadas antes da remoção: nenhum
-- objeto do banco depende de create_space(text) (sem views/triggers/
-- defaults vinculados); o DROP sem CASCADE falharia se uma dependência
-- existisse, o que é o comportamento desejado.
drop function if exists public.create_space(text);

create or replace function public.create_space(p_name text, p_timezone text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  normalized_name text;
  resolved_timezone text;
  new_space_id uuid;
  current_user_id uuid;
begin
  current_user_id := auth.uid();

  if current_user_id is null then
    raise exception using
      errcode = '42501',
      message = 'É necessário estar autenticado para criar um espaço.';
  end if;

  normalized_name := pg_catalog.btrim(p_name);

  if normalized_name is null
     or pg_catalog.char_length(normalized_name) = 0 then
    raise exception using
      errcode = '22023',
      message = 'O nome do espaço é obrigatório.';
  end if;

  if pg_catalog.char_length(normalized_name) > 120 then
    raise exception using
      errcode = '22023',
      message = 'O nome do espaço deve ter no máximo 120 caracteres.';
  end if;

  resolved_timezone := pg_catalog.btrim(coalesce(p_timezone, ''));
  if resolved_timezone = '' then
    raise exception using
      errcode = '22023',
      message = 'O fuso horário é obrigatório.';
  elsif not exists (
    select 1 from pg_catalog.pg_timezone_names as tz
    where tz.name = resolved_timezone
  ) then
    raise exception using
      errcode = '22023',
      message = 'Identificador de fuso horário inválido.';
  end if;

  insert into public.spaces (name, timezone, created_by)
  values (normalized_name, resolved_timezone, current_user_id)
  returning id into new_space_id;

  insert into public.space_members (space_id, user_id, role)
  values (new_space_id, current_user_id, 'owner');

  return new_space_id;
end;
$function$;

comment on function public.create_space(text, text) is
  'Cria espaço + owner na mesma transação, com timezone obrigatório validado contra pg_timezone_names. Contrato da revisão da Fatia A.';

revoke all on function public.create_space(text, text)
  from public, anon, authenticated;
grant execute on function public.create_space(text, text) to authenticated;

notify pgrst, 'reload schema';
