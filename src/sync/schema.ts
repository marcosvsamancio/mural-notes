import { column, Schema, Table } from '@powersync/web'

/**
 * Schema local das três tabelas sincronizadas da POC integrada
 * (migration `20261211190000_revocation_poc_schema.sql`), ampliado pela
 * Fatia A (migration `20261215120000_cards_completion_timezone.sql`, ainda
 * NÃO aplicada remotamente — até lá, as colunas novas sincronizam como NULL):
 *
 * - `spaces`: id uuid PK, name text, created_by uuid, created_at timestamptz,
 *   timezone text (Fatia A)
 * - `space_members`: space_id uuid, user_id uuid, role text,
 *   joined_at timestamptz (PK composta; a Sync Stream publica um `id`
 *   sintético `space_id.user_id`, exigido pelo PowerSync)
 * - `cards`: id uuid PK, space_id uuid, type text, title text, body text,
 *   created_by uuid, created_at timestamptz, updated_at timestamptz +
 *   state, previous_state, is_priority, is_pinned, archived_at,
 *   trashed_at, last_activity_at (Fatia A)
 * - `card_list_items`: id uuid PK, card_id uuid, space_id uuid, text text,
 *   is_checked boolean (INTEGER local), position integer, created_at text,
 *   updated_at text; `trackPrevious` em `space_id` e índice local
 *   `(card_id, position)` (Fatia B, Entrega 2). `card_activity` e
 *   `user_activity_state` ficam fora do schema local (D3).
 *
 * No SQLite local, uuid e timestamptz são representados como TEXT. A coluna
 * `id` é implícita no PowerSync e não deve ser redeclarada.
 *
 * Upload (Tarefas 7.9.4/7.9.8): `space_members` e `cards` usam
 * `trackPrevious: { columns: ['space_id'] }` para que PATCH/DELETE tragam o
 * espaço em `previousValues` (roteamento do uploader); `spaces` não tem a
 * coluna (o espaço é o próprio `id`). As tabelas `upload_*` são `localOnly`
 * (nunca entram na fila nem sincronizam): guardam cópias integrais de
 * operações em quarentena e de rejeições permanentes para recuperação.
 */
const spaces = new Table({
  name: column.text,
  created_by: column.text,
  created_at: column.text,
  timezone: column.text,
})

const spaceMembers = new Table(
  {
    space_id: column.text,
    user_id: column.text,
    role: column.text,
    joined_at: column.text,
  },
  { trackPrevious: { columns: ['space_id'] } },
)

const cards = new Table(
  {
    space_id: column.text,
    type: column.text,
    title: column.text,
    body: column.text,
    created_by: column.text,
    created_at: column.text,
    updated_at: column.text,
    state: column.text,
    previous_state: column.text,
    is_priority: column.integer,
    is_pinned: column.integer,
    url: column.text,
    link_description: column.text,
    starts_at: column.text,
    ends_at: column.text,
    start_date: column.text,
    end_date: column.text,
    location: column.text,
    notes: column.text,
    archived_at: column.text,
    trashed_at: column.text,
    last_activity_at: column.text,
  },
  { trackPrevious: { columns: ['space_id'] } },
)

const cardListItems = new Table(
  {
    card_id: column.text,
    space_id: column.text,
    text: column.text,
    is_checked: column.integer,
    position: column.integer,
    created_at: column.text,
    updated_at: column.text,
  },
  {
    trackPrevious: { columns: ['space_id'] },
    // Reordenação envia `_metadata` (lista completa); ver reorderItems.
    trackMetadata: true,
    indexes: {
      card_list_items_card_position_idx: ['card_id', 'position'],
    },
  },
)

const labels = new Table(
  {
    space_id: column.text,
    name: column.text,
    color: column.text,
    position: column.integer,
    created_at: column.text,
    updated_at: column.text,
  },
  { trackPrevious: { columns: ['space_id'] } },
)

const cardLabels = new Table(
  { card_id: column.text, label_id: column.text, space_id: column.text, created_at: column.text },
  {
    trackPrevious: { columns: ['space_id', 'card_id', 'label_id'] },
    indexes: { card_labels_card_idx: ['card_id'] },
  },
)

const comments = new Table(
  { card_id: column.text, space_id: column.text, author_id: column.text, body: column.text, created_at: column.text },
  { trackPrevious: { columns: ['space_id'] }, indexes: { comments_card_idx: ['card_id'] } },
)

// Somente leitura: eventos gerados pelo servidor.
const spaceEvents = new Table(
  { space_id: column.text, actor_id: column.text, kind: column.text, card_id: column.text,
    label_id: column.text, title: column.text, created_at: column.text },
  { indexes: { space_events_space_idx: ['space_id'] } },
)

const uploadQuarantine = new Table(
  {
    operation_id: column.text,
    dedupe_hash: column.text,
    user_id: column.text,
    powersync_client_id: column.text,
    crud_client_ids: column.text,
    entries_json: column.text,
    reason: column.text,
    detail: column.text,
    status: column.text,
    entity_id: column.text,
    space_id: column.text,
    transaction_id: column.integer,
    created_at: column.text,
  },
  { localOnly: true },
)

const uploadRejectionRecords = new Table(
  {
    operation_id: column.text,
    code: column.text,
    message: column.text,
    space_id: column.text,
    entity_id: column.text,
    entries_json: column.text,
    crud_client_ids: column.text,
    transaction_id: column.integer,
    created_at: column.text,
    status: column.text,
  },
  { localOnly: true },
)

export const syncSchema = new Schema({
  spaces,
  space_members: spaceMembers,
  cards,
  card_list_items: cardListItems,
  labels,
  card_labels: cardLabels,
  comments,
  space_events: spaceEvents,
  upload_quarantine: uploadQuarantine,
  upload_rejection_records: uploadRejectionRecords,
})

export type SpaceRow = {
  id: string
  name: string
  created_by: string
  created_at: string
  /** `null` até a migration da Fatia A ser aplicada no remoto. */
  timezone: string | null
}

export type SpaceMemberRow = {
  id: string
  space_id: string
  user_id: string
  role: string
  joined_at: string
}

export type CardRow = {
  id: string
  space_id: string
  type: string
  title: string
  /** Só vem da consulta do Mural: texto dos itens da lista, para a busca. */
  items_text?: string | null
  url: string | null
  link_description: string | null
  starts_at: string | null
  ends_at: string | null
  start_date: string | null
  end_date: string | null
  location: string | null
  notes: string | null
  body: string
  created_by: string
  created_at: string
  updated_at: string
  state: string | null
  previous_state: string | null
  is_priority: number | null
  is_pinned: number | null
  archived_at: string | null
  trashed_at: string | null
  last_activity_at: string | null
}

/** Item de cartão Lista sincronizado (Fatia B, Entrega 2). */
export type CardListItemRow = {
  id: string
  card_id: string
  space_id: string
  text: string
  is_checked: number
  position: number
  created_at: string
  updated_at: string
}

/** Linha de `upload_quarantine` (localOnly; ver `src/sync/uploadProblems.ts`). */
export type UploadQuarantineRow = {
  id: string
  operation_id: string | null
  dedupe_hash: string | null
  user_id: string | null
  powersync_client_id: string | null
  crud_client_ids: string | null
  entries_json: string | null
  reason: string
  detail: string | null
  status: string
  entity_id: string | null
  space_id: string | null
  transaction_id: number | null
  created_at: string
}

/** Linha de `upload_rejection_records` (localOnly; ver `uploadProblems.ts`). */
export type UploadRejectionRow = {
  id: string
  operation_id: string | null
  code: string
  message: string | null
  space_id: string | null
  entity_id: string | null
  entries_json: string | null
  crud_client_ids: string | null
  transaction_id: number | null
  created_at: string
  status: string
}
