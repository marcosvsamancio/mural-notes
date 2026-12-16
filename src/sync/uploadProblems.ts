import {
  deriveOperationId,
  sha256Hex,
  validateOperationIdentityInput,
  type OperationIdentityInput,
} from './operationIdentity'

/**
 * Tarefa 7.9.8 — persistência local de problemas de upload: quarentena
 * (T1–T4 da 7.9.7) e recorder de rejeições permanentes com conteúdo integral.
 *
 * As tabelas `upload_quarantine` e `upload_rejection_records` são
 * `localOnly` no schema local: nunca entram na fila CRUD nem sincronizam.
 *
 * Serialização: importar o SDK altera o `JSON.stringify` global (bigint
 * vira string — [COMPROVADO] na 7.9.7), portanto a cópia de preservação usa
 * serializador próprio campo a campo (`serializeProblemValue`): chaves
 * ordenadas deterministicamente, subconjunto JSON-seguro aceito, e tags
 * explícitas para `undefined`, `bigint` e números não finitos/`-0` —
 * ausência, `null` e valor presente nunca são confundidos.
 */

export interface UploadProblemDb {
  execute: (sql: string, parameters?: unknown[]) => Promise<unknown>
  getAll: <T>(sql: string, parameters?: unknown[]) => Promise<T[]>
}

export class ProblemSerializationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ProblemSerializationError'
  }
}

const TAG = '$__problem_tag__'

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false
  }
  const proto: unknown = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

function encodeValue(value: unknown, seen: Set<object>): unknown {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return value
  }
  if (typeof value === 'number') {
    if (Number.isNaN(value)) return { [TAG]: 'number', v: 'NaN' }
    if (value === Number.POSITIVE_INFINITY) return { [TAG]: 'number', v: 'Infinity' }
    if (value === Number.NEGATIVE_INFINITY) return { [TAG]: 'number', v: '-Infinity' }
    if (Object.is(value, -0)) return { [TAG]: 'number', v: '-0' }
    return value
  }
  if (typeof value === 'bigint') return { [TAG]: 'bigint', v: value.toString() }
  if (value === undefined) return { [TAG]: 'undefined' }
  if (typeof value !== 'object') {
    throw new ProblemSerializationError(
      `valor do tipo ${typeof value} não é preservável com segurança`,
    )
  }
  if (seen.has(value)) {
    throw new ProblemSerializationError('valor cíclico não é preservável')
  }
  if (Object.getOwnPropertySymbols(value).length > 0) {
    throw new ProblemSerializationError('objeto com chaves symbol não é preservável')
  }

  if (Array.isArray(value)) {
    if (Object.keys(value).length !== value.length) {
      throw new ProblemSerializationError('array esparso ou com propriedades extras')
    }
    seen.add(value)
    try {
      return value.map((item) => encodeValue(item, seen))
    } finally {
      seen.delete(value)
    }
  }

  if (!isPlainObject(value)) {
    throw new ProblemSerializationError(
      'apenas objetos simples são preserváveis (Date/Map/classes rejeitados)',
    )
  }
  const keys = Object.keys(value)
  if (Object.getOwnPropertyNames(value).length !== keys.length) {
    throw new ProblemSerializationError('objeto com propriedades não enumeráveis')
  }
  seen.add(value)
  try {
    const encoded: Record<string, unknown> = {}
    for (const key of keys) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key)
      if (descriptor === undefined || !('value' in descriptor)) {
        throw new ProblemSerializationError(`propriedade ${key} é acessor`)
      }
      encoded[key] = encodeValue(descriptor.value, seen)
    }
    // Escapa colisão com a própria tag: objeto que já contém a chave TAG
    // é embrulhado para não ser reinterpretado na decodificação.
    if (TAG in encoded) {
      return { [TAG]: 'object', v: encoded }
    }
    return encoded
  } finally {
    seen.delete(value)
  }
}

function canonicalStringify(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalStringify).join(',')}]`
  }
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>
    const parts = Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalStringify(record[key])}`)
    return `{${parts.join(',')}}`
  }
  return JSON.stringify(value) ?? 'null'
}

/** Serializa um valor preservável em texto canônico (chaves ordenadas). */
export function serializeProblemValue(value: unknown): string {
  return canonicalStringify(encodeValue(value, new Set()))
}

function decodeentriesObject(record: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [key, cell] of Object.entries(record)) {
    out[key] = decodeValue(cell)
  }
  return out
}

function decodeValue(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(decodeValue)
  if (node === null || typeof node !== 'object') return node
  const record = node as Record<string, unknown>
  const keys = Object.keys(record)
  if (TAG in record && keys.every((k) => k === TAG || k === 'v')) {
    const tag = record[TAG]
    if (tag === 'undefined') return undefined
    if (tag === 'bigint') return BigInt(String(record.v))
    if (tag === 'number') {
      const text = String(record.v)
      if (text === 'NaN') return Number.NaN
      if (text === 'Infinity') return Number.POSITIVE_INFINITY
      if (text === '-Infinity') return Number.NEGATIVE_INFINITY
      return -0
    }
    if (tag === 'object') {
      // O conteúdo de `v` é um objeto codificado: decodificar suas
      // entradas sem reinterpretar a própria chave TAG neste nível.
      return decodeentriesObject(record.v as Record<string, unknown>)
    }
    throw new ProblemSerializationError(`tag de serialização desconhecida: ${String(tag)}`)
  }
  return decodeentriesObject(record)
}

/** Desserializa o texto produzido por `serializeProblemValue`. */
export function deserializeProblemValue(text: string): unknown {
  return decodeValue(JSON.parse(text) as unknown)
}

/**
 * Extração campo a campo de cada entrada (de `CrudEntry` real, via campos,
 * ou de objetos estruturais). Campos ausentes permanecem ausentes;
 * `transactionId`/`metadata` só entram quando a origem os possui.
 */
export function extractEntries(
  entries: readonly unknown[],
): Record<string, unknown>[] {
  return entries.map((raw) => {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new ProblemSerializationError('entrada não é um objeto')
    }
    const source = raw as Record<string, unknown>
    const picked: Record<string, unknown> = {
      clientId: source.clientId,
      id: source.id,
      op: source.op,
      table: source.table,
    }
    if (source.opData !== undefined) picked.opData = source.opData
    if (source.previousValues !== undefined) {
      picked.previousValues = source.previousValues
    }
    if ('transactionId' in source) picked.transactionId = source.transactionId
    if ('metadata' in source) picked.metadata = source.metadata
    // Forma persistida do SDK (`toJSON()`), quando disponível, é a fonte
    // mais fiel: se existirem data/old, eles prevalecem como opData/old.
    return picked
  })
}

export interface CapturedTransaction {
  extraction: Record<string, unknown>[]
  serialized: string
  dedupeHash: string
  operationId: string | null
  crudClientIds: unknown[]
}

/**
 * Captura uma transação para preservação: extrai, serializa canonicamente,
 * calcula o hash de dedupe (independente da identidade) e deriva o
 * operation_id **se** os componentes forem válidos (T1); caso contrário
 * `operationId: null` (T2). Lança `ProblemSerializationError` quando o
 * conteúdo não é serializável com segurança (caminho T3).
 */
export function captureTransaction(
  entries: readonly unknown[],
  identity: { userId: string; powersyncClientId: string } | null,
): CapturedTransaction {
  const extraction = extractEntries(entries)
  const serialized = serializeProblemValue(extraction)
  const crudClientIds = extraction.map((entry) => entry.clientId)
  let operationId: string | null = null
  if (identity) {
    try {
      const input: OperationIdentityInput = {
        userId: identity.userId,
        powersyncClientId: identity.powersyncClientId,
        crudClientIds: crudClientIds as number[],
      }
      operationId = deriveOperationId(
        // validação completa (inclusive UTF-16) antes de derivar
        {
          userId: validateOperationIdentityInput(input).userId,
          powersyncClientId: input.powersyncClientId,
          crudClientIds: crudClientIds as number[],
        },
      )
    } catch {
      operationId = null
    }
  }
  return {
    extraction,
    serialized,
    dedupeHash: sha256Hex(serialized),
    operationId,
    crudClientIds,
  }
}

export function entityIdOfEntries(
  extraction: readonly Record<string, unknown>[],
): string | null {
  for (const entry of extraction) {
    const direct = entry.id ?? entry.card_id
    if (typeof direct === 'string' && direct.length > 0) return direct
    for (const field of ['opData', 'previousValues'] as const) {
      const source = entry[field]
      if (isPlainObject(source)) {
        const cardId = source.card_id
        if (typeof cardId === 'string' && cardId.length > 0) return cardId
      }
    }
  }
  return null
}

export function spaceIdOfEntries(
  extraction: readonly Record<string, unknown>[],
): string | null {
  for (const entry of extraction) {
    for (const field of ['opData', 'previousValues'] as const) {
      const source = entry[field]
      if (isPlainObject(source)) {
        const spaceId = source.space_id
        if (typeof spaceId === 'string' && spaceId.length > 0) return spaceId
      }
    }
  }
  return null
}

function nowIso(): string {
  return new Date().toISOString()
}

export interface QuarantineRow {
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

export interface PersistQuarantineMeta {
  reason: string
  detail?: string
  userId: string | null
  powersyncClientId: string | null
  transactionId: number | null
}

async function findQuarantineBy(
  db: UploadProblemDb,
  column: 'operation_id' | 'dedupe_hash',
  value: string,
): Promise<QuarantineRow | null> {
  const rows = await db.getAll<QuarantineRow>(
    `SELECT * FROM upload_quarantine WHERE ${column} = ? ORDER BY created_at, id LIMIT 1`,
    [value],
  )
  return rows[0] ?? null
}

/**
 * Persiste a cópia (T1/T2) com dedupe e verificação por releitura.
 * - Mesmo `operation_id` com conteúdo idêntico ⇒ deduplica (retorna a linha).
 * - Mesmo hash com conteúdo diferente (colisão simulada ou divergência) ⇒
 *   **não** colapsa: grava ocorrência separada sinalizada na linha.
 * - `operation_id` igual com conteúdo divergente idem: preserva ambas.
 */
export async function persistQuarantine(
  db: UploadProblemDb,
  captured: CapturedTransaction,
  meta: PersistQuarantineMeta,
): Promise<{ row: QuarantineRow; deduped: boolean; collision: boolean }> {
  const entityId = entityIdOfEntries(captured.extraction)
  const spaceId = spaceIdOfEntries(captured.extraction)
  let collision = false

  const byOperation = captured.operationId
    ? await findQuarantineBy(db, 'operation_id', captured.operationId)
    : null
  if (byOperation && byOperation.entries_json === captured.serialized) {
    return { row: byOperation, deduped: true, collision: false }
  }
  if (byOperation) collision = true

  const byHash = await findQuarantineBy(db, 'dedupe_hash', captured.dedupeHash)
  if (byHash && byHash.entries_json === captured.serialized && !collision) {
    return { row: byHash, deduped: true, collision: false }
  }
  if (byHash && byHash.entries_json !== captured.serialized) collision = true

  const id = crypto.randomUUID()
  const detail = collision
    ? `${meta.detail ?? ''} [colisão de dedupe: conteúdo divergente preservado separadamente]`.trim()
    : (meta.detail ?? null)
  await db.execute(
    `INSERT INTO upload_quarantine
       (id, operation_id, dedupe_hash, user_id, powersync_client_id,
        crud_client_ids, entries_json, reason, detail, status,
        entity_id, space_id, transaction_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'quarantined', ?, ?, ?, ?)`,
    [
      id,
      captured.operationId,
      captured.dedupeHash,
      meta.userId,
      meta.powersyncClientId,
      serializeProblemValue(captured.crudClientIds),
      captured.serialized,
      meta.reason,
      detail,
      entityId,
      spaceId,
      meta.transactionId,
      nowIso(),
    ],
  )

  const stored = await getQuarantineById(db, id)
  if (!stored || stored.entries_json === null) {
    throw new ProblemSerializationError('quarentena não pôde ser relida após a escrita')
  }
  const reserialized = serializeProblemValue(
    deserializeProblemValue(stored.entries_json),
  )
  if (reserialized !== captured.serialized) {
    throw new ProblemSerializationError('cópia em quarentena divergente na releitura')
  }
  if (captured.operationId) {
    const recomputed = captureTransaction(captured.extraction, {
      userId: meta.userId ?? '',
      powersyncClientId: meta.powersyncClientId ?? '',
    }).operationId
    if (recomputed !== captured.operationId && recomputed !== null) {
      throw new ProblemSerializationError('operation_id recalculado diverge da cópia')
    }
  }
  return { row: stored, deduped: false, collision }
}

/** Linha T3: diagnóstico sem conteúdo (a operação continua na fila). */
export async function recordDiagnostic(
  db: UploadProblemDb,
  diagnostic: { reason: string; detail: string },
): Promise<QuarantineRow> {
  const existing = await db.getAll<QuarantineRow>(
    `SELECT * FROM upload_quarantine
      WHERE status = 'blocked-unpreservable' AND reason = ? AND detail = ?
      ORDER BY created_at, id LIMIT 1`,
    [diagnostic.reason, diagnostic.detail],
  )
  if (existing[0]) return existing[0]
  const id = crypto.randomUUID()
  await db.execute(
    `INSERT INTO upload_quarantine
       (id, operation_id, dedupe_hash, user_id, powersync_client_id,
        crud_client_ids, entries_json, reason, detail, status,
        entity_id, space_id, transaction_id, created_at)
     VALUES (?, NULL, NULL, NULL, NULL, NULL, NULL, ?, ?, 'blocked-unpreservable', NULL, NULL, NULL, ?)`,
    [id, diagnostic.reason, diagnostic.detail, nowIso()],
  )
  const row = await getQuarantineById(db, id)
  if (!row) throw new ProblemSerializationError('diagnóstico T3 não pôde ser relido')
  return row
}

export async function getQuarantineById(
  db: UploadProblemDb,
  id: string,
): Promise<QuarantineRow | null> {
  const rows = await db.getAll<QuarantineRow>(
    'SELECT * FROM upload_quarantine WHERE id = ?',
    [id],
  )
  return rows[0] ?? null
}

export async function listQuarantine(
  db: UploadProblemDb,
): Promise<QuarantineRow[]> {
  return db.getAll<QuarantineRow>(
    'SELECT * FROM upload_quarantine ORDER BY created_at, id',
  )
}

export async function setQuarantineStatus(
  db: UploadProblemDb,
  id: string,
  status: string,
): Promise<void> {
  await db.execute('UPDATE upload_quarantine SET status = ? WHERE id = ?', [
    status,
    id,
  ])
}

export async function deleteQuarantine(
  db: UploadProblemDb,
  id: string,
): Promise<void> {
  await db.execute('DELETE FROM upload_quarantine WHERE id = ?', [id])
}

/* ---------------------- recorder de rejeições ---------------------- */

export interface RejectionRow {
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

export interface RejectionInput {
  operationId: string
  code: string
  message?: string
  spaceId: string | null
  transactionId: number | null
  captured: CapturedTransaction
}

export async function persistRejection(
  db: UploadProblemDb,
  input: RejectionInput,
): Promise<{ row: RejectionRow; deduped: boolean }> {
  const existing = await db.getAll<RejectionRow>(
    `SELECT * FROM upload_rejection_records
      WHERE operation_id = ? ORDER BY created_at, id LIMIT 1`,
    [input.operationId],
  )
  if (existing[0]) return { row: existing[0], deduped: true }

  const id = crypto.randomUUID()
  await db.execute(
    `INSERT INTO upload_rejection_records
       (id, operation_id, code, message, space_id, entity_id,
        entries_json, crud_client_ids, transaction_id, created_at, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'recorded')`,
    [
      id,
      input.operationId,
      input.code,
      input.message ?? null,
      input.spaceId,
      entityIdOfEntries(input.captured.extraction),
      input.captured.serialized,
      serializeProblemValue(input.captured.crudClientIds),
      input.transactionId,
      nowIso(),
    ],
  )
  const rows = await db.getAll<RejectionRow>(
    'SELECT * FROM upload_rejection_records WHERE id = ?',
    [id],
  )
  const row = rows[0]
  if (!row || row.entries_json === null) {
    throw new ProblemSerializationError('rejeição permanente não pôde ser relida')
  }
  if (
    serializeProblemValue(deserializeProblemValue(row.entries_json)) !==
    input.captured.serialized
  ) {
    throw new ProblemSerializationError('cópia da rejeição divergente na releitura')
  }
  return { row, deduped: false }
}

export async function listRejections(
  db: UploadProblemDb,
): Promise<RejectionRow[]> {
  return db.getAll<RejectionRow>(
    'SELECT * FROM upload_rejection_records ORDER BY created_at, id',
  )
}

export async function setRejectionStatus(
  db: UploadProblemDb,
  id: string,
  status: string,
): Promise<void> {
  await db.execute(
    'UPDATE upload_rejection_records SET status = ? WHERE id = ?',
    [status, id],
  )
}
