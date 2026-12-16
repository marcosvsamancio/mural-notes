/// <reference types="node" />
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { PowerSyncDatabase, WASQLiteVFS } from '@powersync/web'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { syncSchema } from './schema'
import {
  ProblemSerializationError,
  captureTransaction,
  deserializeProblemValue,
  listQuarantine,
  listRejections,
  persistQuarantine,
  persistRejection,
  serializeProblemValue,
  type CapturedTransaction,
} from './uploadProblems'

describe('serializeProblemValue (serializador canônico da quarentena)', () => {
  it('ordena chaves deterministicamente', () => {
    expect(serializeProblemValue({ b: 1, a: 2 })).toBe('{"a":2,"b":1}')
    expect(serializeProblemValue([{ d: 4, c: 3 }])).toBe('[{"c":3,"d":4}]')
  })

  it('preserva ausência vs null vs presente, undefined, bigint e números especiais', () => {
    const value = {
      presente: 1,
      nulo: null,
      indef: undefined,
      grande: 9007199254740993n,
      nan: Number.NaN,
      inf: Number.POSITIVE_INFINITY,
      menosZero: -0,
    }
    const decoded = deserializeProblemValue(
      serializeProblemValue(value),
    ) as typeof value
    expect(decoded.presente).toBe(1)
    expect(decoded.nulo).toBeNull()
    expect(Object.hasOwn(decoded, 'indef')).toBe(true)
    expect(decoded.indef).toBeUndefined()
    expect(decoded.grande).toBe(9007199254740993n)
    expect(Number.isNaN(decoded.nan)).toBe(true)
    expect(decoded.inf).toBe(Number.POSITIVE_INFINITY)
    expect(Object.is(decoded.menosZero, -0)).toBe(true)
    expect(serializeProblemValue({})).not.toBe(
      serializeProblemValue({ a: undefined }),
    )
    expect(serializeProblemValue({ a: null })).not.toBe(
      serializeProblemValue({ a: undefined }),
    )
  })

  it('objeto contendo a chave da tag não é reinterpretado na decodificação', () => {
    const hostile = { $__problem_tag__: 'undefined', outro: 1 }
    expect(deserializeProblemValue(serializeProblemValue(hostile))).toEqual(hostile)
  })

  it.each([
    ['Date', { quando: new Date(0) }],
    ['função', { fn: () => 1 }],
    ['symbol', { s: Symbol('s') }],
    ['Map', { m: new Map() }],
    ['undefined solto no topo com função', () => 1],
  ])('rejeita valor não preservável: %s', (_label, value) => {
    expect(() => serializeProblemValue(value)).toThrowError(
      ProblemSerializationError,
    )
  })

  it('rejeita ciclos e arrays esparsos', () => {
    const cyclic: Record<string, unknown> = {}
    cyclic.self = cyclic
    expect(() => serializeProblemValue(cyclic)).toThrowError(
      ProblemSerializationError,
    )
    // eslint-disable-next-line no-sparse-arrays -- esparsidade é o objeto do teste
    const sparse = [1, , 3] as unknown[]
    expect(() => serializeProblemValue(sparse)).toThrowError(
      ProblemSerializationError,
    )
  })
})

/* ---------------- stores sobre o SDK real (memória) ---------------- */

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

const openDatabases: PowerSyncDatabase[] = []
afterEach(async () => {
  while (openDatabases.length > 0) {
    await openDatabases.pop()?.close()
  }
})

async function makeDatabase(name: string): Promise<PowerSyncDatabase> {
  const database = new PowerSyncDatabase({
    schema: syncSchema,
    database: {
      dbFilename: name,
      vfs: WASQLiteVFS.InMemoryVfs,
      useWebWorker: false,
      enableMultiTabs: false,
    },
  })
  await database.init()
  openDatabases.push(database)
  return database
}

async function insertCard(db: PowerSyncDatabase, id: string): Promise<void> {
  await db.execute(
    `INSERT INTO cards (id, space_id, type, title, body, created_by, created_at, updated_at)
     VALUES (?, 'espaco-1', 'text', ?, 'corpo', 'user-1', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
    [id, `Cartão ${id}`],
  )
}

const META = {
  reason: 'multiple-spaces',
  detail: 'teste',
  userId: 'user-1',
  powersyncClientId: 'client-x',
  transactionId: 42,
}

describe('stores de quarentena e rejeições (DB real em memória)', () => {
  it('persiste T1 com read-back e deduplica por operation_id', async () => {
    const db = await makeDatabase('problems-t1.db')
    await insertCard(db, 'card-1')
    const tx = await db.getNextCrudTransaction()
    const captured = captureTransaction(tx?.crud ?? [], {
      userId: 'user-1',
      powersyncClientId: await db.getClientId(),
    })
    expect(captured.operationId).not.toBeNull()

    const first = await persistQuarantine(db, captured, {
      ...META,
      powersyncClientId: await db.getClientId(),
    })
    const second = await persistQuarantine(db, captured, {
      ...META,
      powersyncClientId: await db.getClientId(),
    })
    expect(second.deduped).toBe(true)
    expect(second.row.id).toBe(first.row.id)
    expect(await listQuarantine(db)).toHaveLength(1)
    const decoded = deserializeProblemValue(first.row.entries_json as string)
    expect(decoded).toEqual(captured.extraction)
  })

  it('T2: identidade inválida preserva conteúdo e deduplica pelo hash', async () => {
    const db = await makeDatabase('problems-t2.db')
    await insertCard(db, 'card-2')
    const tx = await db.getNextCrudTransaction()
    const captured = captureTransaction(tx?.crud ?? [], {
      userId: '',
      powersyncClientId: 'client-x',
    })
    expect(captured.operationId).toBeNull()
    expect(captured.dedupeHash).toMatch(/^[0-9a-f]{64}$/)

    const first = await persistQuarantine(db, captured, META)
    const second = await persistQuarantine(db, captured, META)
    expect(second.deduped).toBe(true)
    expect(second.row.id).toBe(first.row.id)
    expect(second.row.operation_id).toBeNull()
  })

  it('colisão de hash com conteúdo divergente preserva ambas as ocorrências', async () => {
    const db = await makeDatabase('problems-collision.db')
    await insertCard(db, 'card-3')
    const tx = await db.getNextCrudTransaction()
    const base = captureTransaction(tx?.crud ?? [], null)
    const divergent: CapturedTransaction = {
      ...base,
      serialized: serializeProblemValue([{ divergente: true }]),
      extraction: [{ divergente: true }],
      // mesmo dedupeHash de propósito (colisão simulada):
      dedupeHash: base.dedupeHash,
      operationId: null,
    }

    const first = await persistQuarantine(db, base, META)
    const second = await persistQuarantine(db, divergent, META)
    expect(second.deduped).toBe(false)
    expect(second.collision).toBe(true)
    expect(second.row.id).not.toBe(first.row.id)
    expect(await listQuarantine(db)).toHaveLength(2)
  })

  it('recorder de rejeição persiste conteúdo integral com read-back e dedupe', async () => {
    const db = await makeDatabase('problems-rejection.db')
    await insertCard(db, 'card-4')
    const tx = await db.getNextCrudTransaction()
    const captured = captureTransaction(tx?.crud ?? [], {
      userId: 'user-1',
      powersyncClientId: await db.getClientId(),
    })

    const input = {
      operationId: captured.operationId as string,
      code: 'rejected',
      message: 'genérico',
      spaceId: 'espaco-1',
      transactionId: 7,
      captured,
    }
    const first = await persistRejection(db, input)
    const second = await persistRejection(db, input)
    expect(first.deduped).toBe(false)
    expect(second.deduped).toBe(true)
    const rows = await listRejections(db)
    expect(rows).toHaveLength(1)
    expect(rows[0]?.entries_json).toBe(captured.serialized)
    expect(rows[0]?.entity_id).toBe('card-4')
  })
})
