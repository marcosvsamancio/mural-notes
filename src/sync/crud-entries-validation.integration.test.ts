/// <reference types="node" />
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import {
  PowerSyncDatabase,
  Schema,
  Table,
  WASQLiteVFS,
  column,
  type CrudEntry,
  type CrudTransaction,
} from '@powersync/web'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { deriveOperationId } from './operationIdentity'
import {
  processCrudTransaction,
  resolveSpaceIdFromCrudEntry,
  toProcessableCrudTransaction,
  type CrudEntryInput,
  type UploadTransactionRequest,
} from './uploaderContract'

/**
 * Tarefa 7.9.3 — validação empírica das entradas CRUD realmente produzidas
 * pelo SDK instalado (@powersync/web 2.7.2 / @powersync/common 2.5.1) contra
 * o contrato da 7.9.2 (`CrudEntryInput`, `toProcessableCrudTransaction`,
 * snapshot profundo de `processCrudTransaction`).
 *
 * Banco local DESCARTÁVEL em memória (`WASQLiteVFS.InMemoryVfs`, mesmo
 * padrão de `crud-transaction-identity.integration.test.ts`): sem OPFS do
 * aplicativo, sem sessão, sem rede, sem backend. Nenhum `uploadData` é
 * registrado; `complete()` só ocorre dentro de `processCrudTransaction`
 * (handler de teste) DEPOIS de todas as observações da transação, e cada
 * cenário usa um banco novo, descartado ao fim.
 *
 * `snapshotCrudEntries` não é exportada; o snapshot é exercitado pelo
 * caminho público `processCrudTransaction` (resolver e handler de teste
 * capturam os objetos entregues), conforme a tarefa permite.
 */

const nativeFetch = globalThis.fetch

beforeAll(() => {
  globalThis.fetch = async (input, init) => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.href
          : input.url
    if (url.startsWith('file://')) {
      const file = await readFile(fileURLToPath(url))
      return new Response(file, {
        status: 200,
        headers: { 'Content-Type': 'application/wasm' },
      })
    }
    return nativeFetch(input, init)
  }
})

afterAll(() => {
  globalThis.fetch = nativeFetch
})

const SPACE = 'espaco-793'
const USER = 'usuario-validacao-793'

function makeSchema(trackedColumns?: string[]): Schema {
  const table = new Table(
    {
      space_id: column.text,
      title: column.text,
      notes: column.text,
      quantity: column.integer,
      is_pinned: column.integer, // "booleano" no SQLite: INTEGER 0/1
      score: column.real,
    },
    trackedColumns ? { trackPrevious: { columns: trackedColumns } } : {},
  )
  return new Schema({ probe_items: table })
}

const openDatabases: PowerSyncDatabase[] = []

async function makeDatabase(
  dbFilename: string,
  trackedColumns?: string[],
): Promise<PowerSyncDatabase> {
  const database = new PowerSyncDatabase({
    schema: makeSchema(trackedColumns),
    database: {
      dbFilename,
      vfs: WASQLiteVFS.InMemoryVfs,
      useWebWorker: false,
      enableMultiTabs: false,
    },
  })
  await database.init()
  openDatabases.push(database)
  return database
}

afterEach(async () => {
  while (openDatabases.length > 0) {
    await openDatabases.pop()?.close()
  }
})

async function drainQueue(database: PowerSyncDatabase): Promise<void> {
  let transaction = await database.getNextCrudTransaction()
  while (transaction) {
    await transaction.complete()
    transaction = await database.getNextCrudTransaction()
  }
}

interface InsertValues {
  notes?: string | null
  quantity?: number | null
  is_pinned?: number
  score?: number
}

async function insertRow(
  database: PowerSyncDatabase,
  id: string,
  values: InsertValues = {},
): Promise<void> {
  await database.execute(
    `INSERT INTO probe_items (id, space_id, title, notes, quantity, is_pinned, score)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      SPACE,
      `Titulo ${id}`,
      values.notes ?? null,
      values.quantity ?? 42,
      values.is_pinned ?? 1,
      values.score ?? 1.5,
    ],
  )
}

function plainOf(entry: CrudEntryInput): Record<string, unknown> {
  return {
    clientId: entry.clientId,
    id: entry.id,
    op: entry.op,
    table: entry.table,
    opData: entry.opData,
    previousValues: entry.previousValues,
  }
}

/**
 * Forma estrutural observada: quando presentes, `opData`/`previousValues`
 * são objetos simples (`Object.prototype`), só com propriedades de dados
 * enumeráveis, sem símbolos, e cada valor é string/number/null (nunca
 * `undefined` aninhado, array ou objeto). É exatamente o subconjunto que a
 * cópia conservadora do snapshot aceita.
 */
function expectPlainDataShape(value: unknown, label: string): void {
  if (value === undefined) return
  expect(value, label).not.toBeNull()
  expect(typeof value, label).toBe('object')
  expect(Object.getPrototypeOf(value), label).toBe(Object.prototype)
  expect(Object.getOwnPropertySymbols(value as object), label).toEqual([])
  const record = value as Record<string, unknown>
  const names = Object.getOwnPropertyNames(record)
  expect(Object.keys(record), label).toEqual(
    expect.arrayContaining(names),
  )
  for (const key of names) {
    const descriptor = Object.getOwnPropertyDescriptor(record, key)
    expect(descriptor?.enumerable, `${label}.${key}`).toBe(true)
    expect(descriptor && 'value' in descriptor, `${label}.${key}`).toBe(true)
    const cell = record[key]
    expect(
      cell === null ||
        typeof cell === 'string' ||
        typeof cell === 'number' ||
        typeof cell === 'boolean',
      `${label}.${key} tem tipo inesperado: ${typeof cell}`,
    ).toBe(true)
    expect(cell, `${label}.${key}`).not.toBeUndefined()
  }
}

function expectSdkEntryShape(entry: CrudEntry): void {
  // Propriedades próprias presentes em toda entrada observada, com
  // `metadata` undefined enquanto `trackMetadata` não é usado.
  for (const key of [
    'clientId',
    'id',
    'op',
    'opData',
    'previousValues',
    'table',
    'transactionId',
    'metadata',
  ]) {
    expect(Object.hasOwn(entry, key), `chave ${key}`).toBe(true)
  }
  expect(entry.metadata).toBeUndefined()
  expectPlainDataShape(entry.opData, 'opData')
  expectPlainDataShape(entry.previousValues, 'previousValues')
}

/**
 * Valida UMA transação real contra o contrato, pelo caminho público:
 * relê sem `complete()` (estabilidade), adapta com
 * `toProcessableCrudTransaction`, processa com resolver/handler de teste
 * (que capturam o snapshot) e compara o snapshot às entradas originais.
 * O `complete()` dentro de `processCrudTransaction` é a única confirmação
 * e só acontece após o handler — observações já concluídas até lá.
 */
async function validateTransactionWithContract(
  database: PowerSyncDatabase,
  label: string,
): Promise<{ transaction: CrudTransaction; request: UploadTransactionRequest }> {
  const transaction = await database.getNextCrudTransaction()
  expect(transaction, label).not.toBeNull()
  const tx = transaction as CrudTransaction
  for (const entry of tx.crud) expectSdkEntryShape(entry)

  // Estabilidade da reentrega: reler sem complete() devolve os mesmos dados.
  const reread = await database.getNextCrudTransaction()
  expect(reread?.transactionId).toBe(tx.transactionId)
  expect(reread?.crud.map(plainOf)).toEqual(tx.crud.map(plainOf))

  const originals = tx.crud.map(plainOf)
  const processable = toProcessableCrudTransaction(tx)
  expect(processable.entries.map((entry) => entry.clientId)).toEqual(
    tx.crud.map((entry) => entry.clientId),
  )
  expect(processable.transactionId).toBe(tx.transactionId ?? null)

  const powersyncClientId = await database.getClientId()
  const seenByResolver: CrudEntryInput[] = []
  let captured: UploadTransactionRequest | undefined
  let mutationError: unknown = null

  const result = await processCrudTransaction(
    processable,
    async (request) => {
      captured = request
      const first = request.entries[0] as unknown as Record<string, unknown>
      try {
        if (first.opData !== undefined) {
          ;(first.opData as Record<string, unknown>).title = 'adulterado'
        }
        first.clientId = 999999
      } catch (error) {
        mutationError = error
      }
      return { kind: 'accepted', operationId: request.operationId }
    },
    {
      identityContext: { userId: USER, powersyncClientId },
      // Resolver de teste: isola a validação do snapshot da disponibilidade
      // de space_id (registrada separadamente via resolver padrão).
      resolveEntrySpace: (item) => {
        seenByResolver.push(item)
        return SPACE
      },
    },
  )

  expect(result.status).toBe('accepted')
  expect(captured).toBeDefined()
  const request = captured as UploadTransactionRequest

  // operation_id derivado dos componentes reais (getClientId() do SDK).
  expect(request.operationId).toBe(
    deriveOperationId({
      userId: USER,
      powersyncClientId,
      crudClientIds: tx.crud.map((entry) => entry.clientId),
    }),
  )
  expect(request.spaceId).toBe(SPACE)
  expect(request.transactionId).toBe(tx.transactionId ?? null)

  // Snapshot: valores e ordem preservados, sem compartilhar referências,
  // profundamente congelado (mutação em modo estrito lança TypeError).
  expect(mutationError).toBeInstanceOf(TypeError)
  expect(request.entries.map(plainOf)).toEqual(originals)
  expect(seenByResolver).toEqual(request.entries)
  request.entries.forEach((snapshotEntry, index) => {
    const original = tx.crud[index] as CrudEntry
    expect(snapshotEntry).not.toBe(original)
    expect(Object.isFrozen(snapshotEntry)).toBe(true)
    if (original.opData !== undefined) {
      expect(snapshotEntry.opData).not.toBe(original.opData)
      expect(Object.isFrozen(snapshotEntry.opData)).toBe(true)
    } else {
      expect(snapshotEntry.opData).toBeUndefined()
    }
    if (original.previousValues !== undefined) {
      expect(snapshotEntry.previousValues).not.toBe(original.previousValues)
      expect(Object.isFrozen(snapshotEntry.previousValues)).toBe(true)
    } else {
      expect(snapshotEntry.previousValues).toBeUndefined()
    }
  })

  return { transaction: tx, request }
}

describe('7.9.3 — formato real das entradas sem trackPrevious', () => {
  it('PUT: opData com todas as colunas NÃO nulas; NULL omitido; previousValues undefined', async () => {
    const database = await makeDatabase('v793-put.db')
    await insertRow(database, 'item-put') // notes=NULL de propósito

    const { transaction } = await validateTransactionWithContract(database, 'PUT')
    const [entry] = transaction.crud as [CrudEntry]
    expect(entry.op).toBe('PUT')
    expect(entry.opData).toEqual({
      space_id: SPACE,
      title: 'Titulo item-put',
      quantity: 42,
      is_pinned: 1,
      score: 1.5,
    })
    expect(entry.opData).not.toHaveProperty('notes') // NULL omitido no PUT
    expect(entry.previousValues).toBeUndefined()
    expect(resolveSpaceIdFromCrudEntry(entry)).toEqual({
      status: 'identified',
      spaceId: SPACE,
    })
  })

  it('PATCH de um campo: opData só com o campo alterado; sem space_id', async () => {
    const database = await makeDatabase('v793-patch1.db')
    await insertRow(database, 'item-p1', { notes: 'original' })
    await drainQueue(database)

    await database.execute('UPDATE probe_items SET notes = ? WHERE id = ?', [
      'nota nova',
      'item-p1',
    ])
    const { transaction } = await validateTransactionWithContract(database, 'PATCH 1 campo')
    const [entry] = transaction.crud as [CrudEntry]
    expect(entry.op).toBe('PATCH')
    expect(entry.opData).toEqual({ notes: 'nota nova' })
    expect(entry.previousValues).toBeUndefined()
    expect(resolveSpaceIdFromCrudEntry(entry)).toEqual({
      status: 'undetermined',
      reason: 'missing',
    })
  })

  it('PATCH de vários campos: opData com exatamente os campos alterados', async () => {
    const database = await makeDatabase('v793-patchn.db')
    await insertRow(database, 'item-pn')
    await drainQueue(database)

    await database.execute(
      'UPDATE probe_items SET title = ?, quantity = ?, is_pinned = ? WHERE id = ?',
      ['Titulo editado', 7, 0, 'item-pn'],
    )
    const { transaction } = await validateTransactionWithContract(database, 'PATCH vários')
    const [entry] = transaction.crud as [CrudEntry]
    expect(entry.op).toBe('PATCH')
    expect(entry.opData).toEqual({
      title: 'Titulo editado',
      quantity: 7,
      is_pinned: 0, // 0 é valor não nulo: presente, como número
    })
    expect(entry.previousValues).toBeUndefined()
    expect(resolveSpaceIdFromCrudEntry(entry).status).toBe('undetermined')
  })

  it('DELETE sem trackPrevious: opData e previousValues undefined', async () => {
    const database = await makeDatabase('v793-delete.db')
    await insertRow(database, 'item-del')
    await drainQueue(database)

    await database.execute('DELETE FROM probe_items WHERE id = ?', ['item-del'])
    const { transaction } = await validateTransactionWithContract(database, 'DELETE')
    const [entry] = transaction.crud as [CrudEntry]
    expect(entry.op).toBe('DELETE')
    expect(entry.opData).toBeUndefined()
    expect(entry.previousValues).toBeUndefined()
    expect(resolveSpaceIdFromCrudEntry(entry)).toEqual({
      status: 'undetermined',
      reason: 'missing',
    })
  })
})

describe('7.9.3 — formato real com trackPrevious=[space_id, title]', () => {
  const TRACKED = ['space_id', 'title']

  it('PUT com track: previousValues undefined (nada anterior a rastrear)', async () => {
    const database = await makeDatabase('v793-track-put.db', TRACKED)
    await insertRow(database, 'item-tput', { notes: 'original' })

    const { transaction } = await validateTransactionWithContract(database, 'PUT track')
    const [entry] = transaction.crud as [CrudEntry]
    expect(entry.op).toBe('PUT')
    expect(entry.opData).toEqual({
      space_id: SPACE,
      title: 'Titulo item-tput',
      notes: 'original',
      quantity: 42,
      is_pinned: 1,
      score: 1.5,
    })
    expect(entry.previousValues).toBeUndefined()
    expect(resolveSpaceIdFromCrudEntry(entry).status).toBe('identified')
  })

  it('PATCH de coluna rastreada: previousValues com space_id e title ANTERIORES', async () => {
    const database = await makeDatabase('v793-track-patch.db', TRACKED)
    await insertRow(database, 'item-tp1')
    await drainQueue(database)

    await database.execute("UPDATE probe_items SET title = 'Titulo novo' WHERE id = 'item-tp1'")
    const { transaction } = await validateTransactionWithContract(database, 'PATCH track')
    const [entry] = transaction.crud as [CrudEntry]
    expect(entry.op).toBe('PATCH')
    expect(entry.opData).toEqual({ title: 'Titulo novo' })
    expect(entry.previousValues).toEqual({
      space_id: SPACE,
      title: 'Titulo item-tp1',
    })
    expect(resolveSpaceIdFromCrudEntry(entry)).toEqual({
      status: 'identified',
      spaceId: SPACE,
    })
  })

  it('PATCH de coluna NÃO rastreada: previousValues ainda traz as colunas rastreadas', async () => {
    const database = await makeDatabase('v793-track-patch2.db', TRACKED)
    await insertRow(database, 'item-tp2', { notes: 'original' })
    await drainQueue(database)

    await database.execute("UPDATE probe_items SET notes = 'mudou' WHERE id = 'item-tp2'")
    const { transaction } = await validateTransactionWithContract(database, 'PATCH não rastreada')
    const [entry] = transaction.crud as [CrudEntry]
    expect(entry.opData).toEqual({ notes: 'mudou' })
    // Sem onlyWhenChanged: o snapshot das colunas rastreadas vem sempre,
    // mesmo quando nenhuma delas mudou.
    expect(entry.previousValues).toEqual({
      space_id: SPACE,
      title: 'Titulo item-tp2',
    })
    expect(resolveSpaceIdFromCrudEntry(entry)).toEqual({
      status: 'identified',
      spaceId: SPACE,
    })
  })

  it('DELETE com track: previousValues com space_id/title; opData undefined', async () => {
    const database = await makeDatabase('v793-track-del.db', TRACKED)
    await insertRow(database, 'item-tdel')
    await drainQueue(database)

    await database.execute('DELETE FROM probe_items WHERE id = ?', ['item-tdel'])
    const { transaction } = await validateTransactionWithContract(database, 'DELETE track')
    const [entry] = transaction.crud as [CrudEntry]
    expect(entry.op).toBe('DELETE')
    expect(entry.opData).toBeUndefined()
    expect(entry.previousValues).toEqual({
      space_id: SPACE,
      title: 'Titulo item-tdel',
    })
    expect(resolveSpaceIdFromCrudEntry(entry)).toEqual({
      status: 'identified',
      spaceId: SPACE,
    })
  })
})

describe('7.9.3 — agrupamento, avulsas e casos-limite', () => {
  it('writeTransaction: 3 entradas na ordem executada, mesmo transactionId, clientIds crescentes', async () => {
    const database = await makeDatabase('v793-grouped.db')
    await database.writeTransaction(async (tx) => {
      await tx.execute("INSERT INTO probe_items (id, space_id, title) VALUES ('g1', ?, 'G1')", [SPACE])
      await tx.execute("INSERT INTO probe_items (id, space_id, title) VALUES ('g2', ?, 'G2')", [SPACE])
      await tx.execute("UPDATE probe_items SET title = 'G1b' WHERE id = 'g1'")
    })

    const { transaction, request } = await validateTransactionWithContract(database, 'agrupada')
    expect(transaction.crud.map((e) => e.id)).toEqual(['g1', 'g2', 'g1'])
    expect(transaction.crud.map((e) => e.op)).toEqual(['PUT', 'PUT', 'PATCH'])
    expect(typeof transaction.transactionId).toBe('number')
    expect(transaction.crud.every((e) => e.transactionId === transaction.transactionId)).toBe(true)
    const clientIds = transaction.crud.map((e) => e.clientId)
    expect(clientIds).toEqual(clientIds.map((_id, i) => (clientIds[0] as number) + i))
    // PUT de inserção parcial: só as colunas informadas/não nulas.
    expect(transaction.crud[0]?.opData).toEqual({ space_id: SPACE, title: 'G1' })
    expect(request.entries.map((e) => e.op)).toEqual(['PUT', 'PUT', 'PATCH'])
  })

  it('escritas avulsas: uma transação por escrita, transactionIds distintos e crescentes', async () => {
    const database = await makeDatabase('v793-solo.db')
    await insertRow(database, 'solo-1')
    await insertRow(database, 'solo-2')

    const first = await validateTransactionWithContract(database, 'avulsa 1')
    expect(first.transaction.crud).toHaveLength(1)
    expect(first.transaction.crud[0]?.id).toBe('solo-1')

    const second = await validateTransactionWithContract(database, 'avulsa 2')
    expect(second.transaction.crud).toHaveLength(1)
    expect(second.transaction.crud[0]?.id).toBe('solo-2')
    expect(second.transaction.transactionId).toBeGreaterThan(
      first.transaction.transactionId as number,
    )
    expect(second.transaction.crud[0]?.clientId).toBeGreaterThan(
      first.transaction.crud[0]?.clientId as number,
    )
    expect(await database.getNextCrudTransaction()).toBeNull()
  })

  it('PATCH que grava NULL: opData traz null explícito (snapshot preserva)', async () => {
    const database = await makeDatabase('v793-null.db')
    await insertRow(database, 'item-null', { notes: 'texto' })
    await drainQueue(database)

    await database.execute("UPDATE probe_items SET notes = NULL, quantity = NULL WHERE id = 'item-null'")
    const { transaction, request } = await validateTransactionWithContract(database, 'PATCH NULL')
    const [entry] = transaction.crud as [CrudEntry]
    expect(entry.opData).toEqual({ notes: null, quantity: null })
    expect(request.entries[0]?.opData).toEqual({ notes: null, quantity: null })
  })

  it('PATCH do próprio space_id SEM track: opData traz o espaço NOVO; resolver padrão o identifica', async () => {
    const database = await makeDatabase('v793-move.db')
    await insertRow(database, 'item-move')
    await drainQueue(database)

    await database.execute("UPDATE probe_items SET space_id = 'espaco-novo' WHERE id = 'item-move'")
    const { transaction } = await validateTransactionWithContract(database, 'move sem track')
    const [entry] = transaction.crud as [CrudEntry]
    expect(entry.opData).toEqual({ space_id: 'espaco-novo' })
    expect(entry.previousValues).toBeUndefined()
    // Ressalva registrada: o resolver padrão vê só o espaço novo; a
    // operação tocou também o espaço antigo (autorização no servidor
    // futuro precisa tratar a mudança de espaço explicitamente).
    expect(resolveSpaceIdFromCrudEntry(entry)).toEqual({
      status: 'identified',
      spaceId: 'espaco-novo',
    })
  })

  it('PATCH do próprio space_id COM track: opData novo × previousValues antigo = conflito no resolver padrão', async () => {
    const database = await makeDatabase('v793-move-track.db', ['space_id', 'title'])
    await insertRow(database, 'item-movet')
    await drainQueue(database)

    await database.execute("UPDATE probe_items SET space_id = 'espaco-novo' WHERE id = 'item-movet'")
    const { transaction } = await validateTransactionWithContract(database, 'move com track')
    const [entry] = transaction.crud as [CrudEntry]
    expect(entry.opData).toEqual({ space_id: 'espaco-novo' })
    expect(entry.previousValues).toEqual({
      space_id: SPACE,
      title: 'Titulo item-movet',
    })
    // O snapshot aceita a entrada (validado acima); é o resolver padrão
    // que a recusa como indeterminada — comportamento documentado do
    // contrato, não incompatibilidade do SDK.
    expect(resolveSpaceIdFromCrudEntry(entry)).toEqual({
      status: 'undetermined',
      reason: 'conflicting-values',
    })
  })
})
