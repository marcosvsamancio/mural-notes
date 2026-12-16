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
} from '@powersync/web'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import {
  processCrudTransaction,
  toProcessableCrudTransaction,
} from './uploaderContract'

/**
 * Tarefa 7.9.7 — o que uma quarentena local conseguiria preservar de uma
 * transação problemática, usando apenas dados que o SDK 2.7.2 entrega
 * ANTES de `complete()`.
 *
 * Banco descartável em memória (mesmo padrão da 7.9.3). As manipulações
 * diretas de `ps_crud` são apenas deste experimento (como na 7.9.1):
 * servem para produzir estados que os caminhos públicos não produzem
 * (JSON corrompido, conteúdo aninhado) e não são API suportada.
 *
 * Achados centrais (implementação instalada, `CrudEntryImpl.fromRow`):
 * cada leitura reconstrói a entrada com `JSON.parse(ps_crud.data)`;
 * `toJSON()` devolve a forma persistida
 * `{op_id, op, type, id, tx_id, data, old, metadata}`.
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

const schema = new Schema({
  probe_items: new Table(
    {
      space_id: column.text,
      title: column.text,
      quantity: column.integer,
    },
    { trackPrevious: { columns: ['space_id', 'title'] } },
  ),
})

const openDatabases: PowerSyncDatabase[] = []
afterEach(async () => {
  while (openDatabases.length > 0) {
    await openDatabases.pop()?.close()
  }
})

async function makeDatabase(name: string): Promise<PowerSyncDatabase> {
  const database = new PowerSyncDatabase({
    schema,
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

async function insertRow(db: PowerSyncDatabase, id: string): Promise<void> {
  await db.execute(
    'INSERT INTO probe_items (id, space_id, title, quantity) VALUES (?, ?, ?, ?)',
    [id, 'espaco-793', `Titulo ${id}`, 3],
  )
}

async function drain(db: PowerSyncDatabase): Promise<void> {
  let tx = await db.getNextCrudTransaction()
  while (tx) {
    await tx.complete()
    tx = await db.getNextCrudTransaction()
  }
}

describe('7.9.7 — representação preservável entregue pelo SDK', () => {
  it('toJSON() expõe a forma persistida completa; stringify omite undefined', async () => {
    const db = await makeDatabase('q793-tojson.db')
    await insertRow(db, 'q1')
    const tx = await db.getNextCrudTransaction()
    const [entry] = tx?.crud as [CrudEntry]

    expect(entry.toJSON()).toEqual({
      op_id: entry.clientId,
      op: 'PUT',
      type: 'probe_items',
      id: 'q1',
      tx_id: tx?.transactionId,
      data: { space_id: 'espaco-793', title: 'Titulo q1', quantity: 3 },
      old: undefined,
      metadata: undefined,
    })
    // JSON.stringify usa toJSON() e omite chaves undefined (old/metadata).
    const parsed = JSON.parse(JSON.stringify(entry)) as Record<string, unknown>
    expect(Object.keys(parsed).sort()).toEqual(
      ['data', 'id', 'op', 'op_id', 'tx_id', 'type'].sort(),
    )
    expect(parsed.data).toEqual(entry.opData)
  })

  it('valores reais do SDK são JSON-seguros: round-trip lossless de opData/previousValues', async () => {
    const db = await makeDatabase('q793-roundtrip.db')
    await insertRow(db, 'q2')
    await drain(db)
    await db.execute("UPDATE probe_items SET title = 'Novo' WHERE id = 'q2'")
    const tx = await db.getNextCrudTransaction()
    const [entry] = tx?.crud as [CrudEntry]

    for (const value of [entry.opData, entry.previousValues]) {
      expect(JSON.parse(JSON.stringify(value))).toEqual(value)
    }
    expect(entry.previousValues).toEqual({
      space_id: 'espaco-793',
      title: 'Titulo q2',
    })
    // E todo clientId entregue é inteiro positivo seguro (parseInt de ps_crud.id).
    expect(Number.isSafeInteger(entry.clientId)).toBe(true)
    expect(entry.clientId).toBeGreaterThan(0)
  })

  it('adulterar os objetos em memória não contamina a fila: reler reconstrói do ps_crud', async () => {
    const db = await makeDatabase('q793-tamper.db')
    await insertRow(db, 'q3')

    const first = await db.getNextCrudTransaction()
    const entry = first?.crud[0] as CrudEntry
    const mutable = entry.opData as Record<string, unknown>
    mutable.title = 'adulterado'
    mutable.injetado = () => 1
    mutable.ciclo = mutable

    const reread = await db.getNextCrudTransaction()
    const fresh = reread?.crud[0] as CrudEntry
    expect(fresh).not.toBe(entry)
    expect(fresh.opData).toEqual({
      space_id: 'espaco-793',
      title: 'Titulo q3',
      quantity: 3,
    })
    expect(first?.transactionId).toBe(reread?.transactionId)
  })

  it('conteúdo aninhado vindo do JSON da fila é preservado e aceito pelo snapshot', async () => {
    const db = await makeDatabase('q793-nested.db')
    // Manipulação interna apenas do experimento: data JSON com estrutura
    // aninhada (inatingível por colunas escalares via caminhos públicos).
    const data = JSON.stringify({
      op: 'PUT',
      type: 'probe_items',
      id: 'nested-1',
      data: {
        space_id: 'espaco-793',
        title: 'Aninhado',
        extra: { lista: [1, null, { dentro: true }] },
      },
    })
    await db.execute('INSERT INTO ps_crud (data, tx_id) VALUES (?, 888)', [data])

    const tx = await db.getNextCrudTransaction()
    const [entry] = tx?.crud as [CrudEntry]
    expect(entry.opData).toEqual({
      space_id: 'espaco-793',
      title: 'Aninhado',
      extra: { lista: [1, null, { dentro: true }] },
    })

    let delivered: unknown
    const result = await processCrudTransaction(
      toProcessableCrudTransaction(tx as never),
      async (request) => {
        delivered = request.entries[0]?.opData
        return { kind: 'accepted', operationId: request.operationId }
      },
      {
        identityContext: {
          userId: 'usuario-experimento-793',
          powersyncClientId: await db.getClientId(),
        },
      },
    )
    expect(result.status).toBe('accepted')
    expect(delivered).toEqual(entry.opData)
  })
})

describe('7.9.7 — limites da preservação', () => {
  it('identidade inválida não impede preservar o conteúdo (categoria 2)', async () => {
    const db = await makeDatabase('q793-badid.db')
    await insertRow(db, 'q4')
    const tx = await db.getNextCrudTransaction()
    const [entry] = tx?.crud as [CrudEntry]

    // Com contexto inválido o contrato recusa ANTES do handler, mas a
    // representação completa está disponível via toJSON()/campos.
    await expect(
      processCrudTransaction(toProcessableCrudTransaction(tx as never), async () => {
        throw new Error('handler não deveria ser chamado')
      }, { identityContext: { userId: '', powersyncClientId: 'x' } }),
    ).rejects.toMatchObject({ reason: 'invalid-identity' })
    expect(JSON.parse(JSON.stringify(entry)).data).toEqual(entry.opData)

    // A fila continua intacta: com contexto válido a mesma transação processa.
    const result = await processCrudTransaction(
      toProcessableCrudTransaction(tx as never),
      async (request) => ({ kind: 'accepted', operationId: request.operationId }),
      {
        identityContext: {
          userId: 'usuario-experimento-793',
          powersyncClientId: await db.getClientId(),
        },
      },
    )
    expect(result.status).toBe('accepted')
  })

  it('objeto adulterado em memória é rejeitado pelo snapshot, mas a fila relida é íntegra', async () => {
    const db = await makeDatabase('q793-unsnap.db')
    await insertRow(db, 'q5')

    const tampered = toProcessableCrudTransaction(
      (await db.getNextCrudTransaction()) as never,
    )
    ;(tampered.entries[0]?.opData as Record<string, unknown>).quando = new Date()
    await expect(
      processCrudTransaction(tampered, async (request) => ({
        kind: 'accepted',
        operationId: request.operationId,
      }), {
        identityContext: {
          userId: 'usuario-experimento-793',
          powersyncClientId: await db.getClientId(),
        },
      }),
    ).rejects.toMatchObject({ reason: 'unsnapshotable-entry' })

    // Sem complete(), a fila não foi tocada: reler devolve a entrada íntegra
    // e processável (a cópia "problemática" existia só na memória adulterada).
    const reread = await db.getNextCrudTransaction()
    expect(reread?.crud[0]?.opData).toEqual({
      space_id: 'espaco-793',
      title: 'Titulo q5',
      quantity: 3,
    })
  })

  it('JSON corrompido em ps_crud: getNextCrudTransaction lança e nenhuma entrada é obtível (categoria 3)', async () => {
    const db = await makeDatabase('q793-corrupt.db')
    await db.execute('INSERT INTO ps_crud (data, tx_id) VALUES (?, 777)', [
      'isto-não-é-json',
    ])

    await expect(db.getNextCrudTransaction()).rejects.toThrow()

    // Limpeza do experimento (banco descartável): remove só a linha inserida.
    await db.execute('DELETE FROM ps_crud WHERE tx_id = 777')
    expect(await db.getNextCrudTransaction()).toBeNull()
  })

  it('JSON.stringify ingênuo perde valores fora do subconjunto JSON (motiva serializador próprio)', () => {
    // undefined some; bigint é convertido. É por isso que a cópia de quarentena
    // deve partir da extração validada (snapshot/toJSON), nunca de um
    // stringify direto de objetos vivos arbitrários.
    expect(JSON.stringify({ a: undefined, b: 1 })).toBe('{"b":1}')
    // [COMPROVADO neste ambiente] importar @powersync/web altera o
    // JSON.stringify global: bigint vira string em vez de lançar TypeError
    // (comportamento do Node sem o SDK). Um serializador de quarentena não
    // pode confiar no stringify "ingênuo" do processo do aplicativo.
    expect(JSON.stringify({ b: 10n })).toBe('{"b":"10"}')
    expect(JSON.stringify({ d: new Date(0) })).toBe(
      '{"d":"1970-01-01T00:00:00.000Z"}',
    )
  })
})
