/// <reference types="node" />
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { PowerSyncDatabase, UpdateType, WASQLiteVFS } from '@powersync/web'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { syncSchema } from './schema'
import {
  TransientUploadError,
  type UploadTransactionHandler,
  type UploadTransactionRequest,
} from './uploaderContract'
import {
  createUploadHandler,
  reprocessQuarantine,
  reprocessRejection,
  runUploadLoop,
} from './uploader'
import {
  listQuarantine,
  listRejections,
  persistQuarantine,
  captureTransaction,
} from './uploadProblems'

/**
 * Tarefa 7.9.8 — loop do uploader contra o SDK real (banco em memória,
 * schema do aplicativo com trackPrevious) e handler de teste que simula
 * o endpoint. A validação do backend real é feita em PostgreSQL/SQL
 * (tools/validation/upload-7_9_7) e no relatório.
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

const openDatabases: PowerSyncDatabase[] = []
afterEach(async () => {
  while (openDatabases.length > 0) {
    await openDatabases.pop()?.close()
  }
})

const USER = 'user-1'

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

async function insertCard(
  db: PowerSyncDatabase,
  id: string,
  spaceId = 'espaco-1',
): Promise<void> {
  await db.execute(
    `INSERT INTO cards (id, space_id, type, title, body, created_by, created_at, updated_at)
     VALUES (?, ?, 'text', ?, 'corpo', ?, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
    [id, spaceId, `Cartão ${id}`, USER],
  )
}

function acceptingHandler(
  captured?: UploadTransactionRequest[],
): UploadTransactionHandler {
  return async (request) => {
    captured?.push(request)
    return { kind: 'accepted', operationId: request.operationId }
  }
}

describe('runUploadLoop — caminhos definitivos e transitórios', () => {
  it('aceita e completa: fila drena, handler recebe snapshot com space_id', async () => {
    const db = await makeDatabase('uploader-ok.db')
    await insertCard(db, 'card-ok')
    const captured: UploadTransactionRequest[] = []

    const result = await runUploadLoop({
      database: db,
      userId: USER,
      handler: acceptingHandler(captured),
    })

    expect(result).toEqual({ processed: 1, quarantined: 0, rejected: 0 })
    expect(await db.getNextCrudTransaction()).toBeNull()
    expect(captured[0]?.spaceId).toBe('espaco-1')
    expect(captured[0]?.entries[0]?.op).toBe('PUT')
  })

  it('PATCH e DELETE reais carregam space_id via trackPrevious', async () => {
    const db = await makeDatabase('uploader-track.db')
    await insertCard(db, 'card-track')
    await runUploadLoop({ database: db, userId: USER, handler: acceptingHandler() })

    await db.execute("UPDATE cards SET title = 'Editado' WHERE id = 'card-track'")
    const captured: UploadTransactionRequest[] = []
    await runUploadLoop({
      database: db,
      userId: USER,
      handler: acceptingHandler(captured),
    })
    expect(captured[0]?.entries[0]?.previousValues).toMatchObject({
      space_id: 'espaco-1',
    })

    await db.execute("DELETE FROM cards WHERE id = 'card-track'")
    const capturedDelete: UploadTransactionRequest[] = []
    await runUploadLoop({
      database: db,
      userId: USER,
      handler: acceptingHandler(capturedDelete),
    })
    expect(capturedDelete[0]?.entries[0]?.previousValues).toMatchObject({
      space_id: 'espaco-1',
    })
  })

  it('falha transitória preserva a fila e o mesmo operation_id na retentativa', async () => {
    const db = await makeDatabase('uploader-transient.db')
    await insertCard(db, 'card-transient')
    const seenOperationIds: string[] = []
    const failing: UploadTransactionHandler = async (request) => {
      seenOperationIds.push(request.operationId)
      throw new Error('503 simulado')
    }

    await expect(
      runUploadLoop({ database: db, userId: USER, handler: failing }),
    ).rejects.toBeInstanceOf(TransientUploadError)
    expect(await db.getNextCrudTransaction()).not.toBeNull()

    await runUploadLoop({
      database: db,
      userId: USER,
      handler: async (request) => {
        seenOperationIds.push(request.operationId)
        return { kind: 'accepted', operationId: request.operationId }
      },
    })
    expect(seenOperationIds).toHaveLength(2)
    expect(seenOperationIds[0]).toBe(seenOperationIds[1])
  })

  it('rejeição permanente é registrada com conteúdo ANTES do complete', async () => {
    const db = await makeDatabase('uploader-permanent.db')
    await insertCard(db, 'card-rej')
    const handler: UploadTransactionHandler = async (request) => ({
      kind: 'permanent-rejection',
      operationId: request.operationId,
      code: 'rejected',
      message: 'genérico',
    })

    const result = await runUploadLoop({ database: db, userId: USER, handler })

    expect(result).toEqual({ processed: 1, quarantined: 0, rejected: 1 })
    expect(await db.getNextCrudTransaction()).toBeNull()
    const rows = await listRejections(db)
    expect(rows).toHaveLength(1)
    expect(rows[0]?.code).toBe('rejected')
    expect(rows[0]?.entity_id).toBe('card-rej')
    expect(rows[0]?.entries_json).toContain('card-rej')
  })

  it('falha do recorder vira transitória e NÃO completa', async () => {
    const db = await makeDatabase('uploader-recorder-fail.db')
    await insertCard(db, 'card-recfail')
    const failingDb = {
      ...db,
      execute: async (sql: string, parameters?: unknown[]) => {
        if (sql.includes('upload_rejection_records')) {
          throw new Error('disco cheio simulado')
        }
        return db.execute(sql, parameters)
      },
    } as unknown as PowerSyncDatabase
    const handler: UploadTransactionHandler = async (request) => ({
      kind: 'permanent-rejection',
      operationId: request.operationId,
      code: 'rejected',
    })

    await expect(
      runUploadLoop({ database: failingDb, userId: USER, handler }),
    ).rejects.toBeInstanceOf(TransientUploadError)
    expect(await db.getNextCrudTransaction()).not.toBeNull()
  })
})

describe('runUploadLoop — quarentena estrutural', () => {
  it('transação multi-espaço: quarentena T1 preserva conteúdo e a fila avança', async () => {
    const db = await makeDatabase('uploader-quarantine.db')
    await db.writeTransaction(async (tx) => {
      await tx.execute(
        `INSERT INTO cards (id, space_id, type, title, body, created_by, created_at, updated_at)
         VALUES ('card-m1', 'espaco-1', 'text', 'M1', '', ?, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
        [USER],
      )
      await tx.execute(
        `INSERT INTO cards (id, space_id, type, title, body, created_by, created_at, updated_at)
         VALUES ('card-m2', 'espaco-2', 'text', 'M2', '', ?, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
        [USER],
      )
    })
    await insertCard(db, 'card-after')

    const handler = vi.fn(acceptingHandler())
    const result = await runUploadLoop({ database: db, userId: USER, handler })

    // A multi-espaço nunca chega ao handler; a seguinte (válida) chega.
    expect(handler).toHaveBeenCalledTimes(1)
    expect(result.quarantined).toBe(1)
    expect(result.processed).toBe(1)
    const rows = await listQuarantine(db)
    expect(rows).toHaveLength(1)
    expect(rows[0]?.reason).toBe('multiple-spaces')
    expect(rows[0]?.operation_id).not.toBeNull()
    expect(rows[0]?.entries_json).toContain('card-m1')
    expect(rows[0]?.entries_json).toContain('card-m2')
    expect(await db.getNextCrudTransaction()).toBeNull()
  })

  it('tentativa de troca de space_id vai para quarentena (conflito detectado)', async () => {
    const db = await makeDatabase('uploader-move.db')
    await insertCard(db, 'card-move')
    await runUploadLoop({ database: db, userId: USER, handler: acceptingHandler() })

    await db.execute("UPDATE cards SET space_id = 'espaco-2' WHERE id = 'card-move'")
    const handler = vi.fn(acceptingHandler())
    const result = await runUploadLoop({ database: db, userId: USER, handler })

    expect(handler).not.toHaveBeenCalled()
    expect(result.quarantined).toBe(1)
    const rows = await listQuarantine(db)
    expect(rows[0]?.reason).toBe('undetermined-space')

    // Reprocessar não finge validade: continua estruturalmente inválido.
    const outcome = await reprocessQuarantine(
      db,
      rows[0]?.id as string,
      acceptingHandler(),
      USER,
    )
    expect(outcome.status).toBe('still-invalid')
  })

  it('T4: falha ao persistir a quarentena preserva a fila (sem complete)', async () => {
    const db = await makeDatabase('uploader-t4.db')
    await db.writeTransaction(async (tx) => {
      await tx.execute(
        `INSERT INTO cards (id, space_id, type, title, body, created_by, created_at, updated_at)
         VALUES ('card-t4a', 'espaco-1', 'text', 'T4A', '', ?, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
        [USER],
      )
      await tx.execute(
        `INSERT INTO cards (id, space_id, type, title, body, created_by, created_at, updated_at)
         VALUES ('card-t4b', 'espaco-2', 'text', 'T4B', '', ?, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
        [USER],
      )
    })
    const failingDb = {
      ...db,
      execute: async (sql: string, parameters?: unknown[]) => {
        if (sql.includes('upload_quarantine')) {
          throw new Error('quota OPFS simulada')
        }
        return db.execute(sql, parameters)
      },
    } as unknown as PowerSyncDatabase

    await expect(
      runUploadLoop({ database: failingDb, userId: USER, handler: acceptingHandler() }),
    ).rejects.toBeInstanceOf(TransientUploadError)
    expect(await db.getNextCrudTransaction()).not.toBeNull()
  })

  it('T3: fila corrompida não é completada; diagnóstico é registrado', async () => {
    const db = await makeDatabase('uploader-t3.db')
    await db.execute('INSERT INTO ps_crud (data, tx_id) VALUES (?, 777)', [
      'json-corrompido',
    ])

    await expect(
      runUploadLoop({ database: db, userId: USER, handler: acceptingHandler() }),
    ).rejects.toBeInstanceOf(TransientUploadError)

    const rows = await listQuarantine(db)
    expect(rows).toHaveLength(1)
    expect(rows[0]?.status).toBe('blocked-unpreservable')
    expect(rows[0]?.entries_json).toBeNull()
    expect((await db.getUploadQueueStats()).count).toBeGreaterThan(0)

    await db.execute('DELETE FROM ps_crud WHERE tx_id = 777')
  })
})

describe('dependências: PUT em quarentena → PATCH rejeitado → reprocessamentos', () => {
  it('cadeia completa explícita sem reprocessamento automático', async () => {
    const db = await makeDatabase('uploader-dependent.db')
    await insertCard(db, 'card-dep')
    const putTx = await db.getNextCrudTransaction()
    const captured = captureTransaction(putTx?.crud ?? [], {
      userId: USER,
      powersyncClientId: await db.getClientId(),
    })
    const { row: quarantineRow } = await persistQuarantine(db, captured, {
      reason: 'undetermined-space',
      detail: 'simulado como no loop',
      userId: USER,
      powersyncClientId: await db.getClientId(),
      transactionId: putTx?.transactionId ?? null,
    })
    await putTx?.complete()

    // Servidor "perde" o pai (PUT em quarentena): PATCH é rejeitado.
    await db.execute("UPDATE cards SET title = 'Editado' WHERE id = 'card-dep'")
    let serverHasParent = false
    const serverLike: UploadTransactionHandler = async (request) => {
      const isPatch = request.entries.some((e) => e.op === 'PATCH')
      if (isPatch && !serverHasParent) {
        return {
          kind: 'permanent-rejection',
          operationId: request.operationId,
          code: 'rejected',
        }
      }
      if (request.entries.some((e) => e.op === 'PUT')) serverHasParent = true
      return { kind: 'accepted', operationId: request.operationId }
    }
    await runUploadLoop({ database: db, userId: USER, handler: serverLike })
    const rejections = await listRejections(db)
    expect(rejections).toHaveLength(1)
    expect(rejections[0]?.entity_id).toBe('card-dep')

    // Reprocessa o PUT (aceito), depois o PATCH rejeitado (agora aceito).
    const putOutcome = await reprocessQuarantine(
      db,
      quarantineRow.id,
      serverLike,
      USER,
    )
    expect(putOutcome.status).toBe('accepted')
    const patchOutcome = await reprocessRejection(
      db,
      rejections[0]?.id as string,
      serverLike,
      USER,
    )
    expect(patchOutcome.status).toBe('accepted')
  })
})

describe('createUploadHandler — classificação HTTP', () => {
  const request: UploadTransactionRequest = {
    operationId: '649bc1b9-fa54-8ad0-aca5-56a3ab99395d',
    identity: {
      userId: USER,
      powersyncClientId: 'client-x',
      crudClientIds: [1],
    },
    spaceId: 'espaco-1',
    entries: [
      {
        clientId: 1,
        id: 'card-1',
        op: UpdateType.PUT,
        table: 'cards',
        opData: { space_id: 'espaco-1' },
      },
    ],
    transactionId: 1,
  }

  function handlerWith(response: Partial<Response> & { jsonData?: unknown }) {
    const fetchFn = vi.fn(async () => ({
      ok: response.ok ?? true,
      status: response.status ?? 200,
      json: async () => response.jsonData,
    })) as unknown as typeof fetch
    return createUploadHandler({
      endpoint: 'https://example.invalid/functions/v1/upload-crud',
      apiKey: 'anon-key',
      getAccessToken: async () => 'jwt-teste',
      fetchFn,
    })
  }

  it('200 accepted (wire status) é mapeado para kind=accepted', async () => {
    const handler = handlerWith({
      jsonData: { status: 'accepted', operationId: request.operationId },
    })
    await expect(handler(request)).resolves.toEqual({
      kind: 'accepted',
      operationId: request.operationId,
    })
  })

  it('200 já-processada preserva alreadyProcessed', async () => {
    const handler = handlerWith({
      jsonData: {
        status: 'accepted',
        operationId: request.operationId,
        alreadyProcessed: true,
      },
    })
    await expect(handler(request)).resolves.toEqual({
      kind: 'accepted',
      operationId: request.operationId,
      alreadyProcessed: true,
    })
  })

  it('200 permanent-rejection é mapeado com código', async () => {
    const handler = handlerWith({
      jsonData: {
        status: 'permanent-rejection',
        code: 'rejected',
        operationId: request.operationId,
      },
    })
    await expect(handler(request)).resolves.toEqual({
      kind: 'permanent-rejection',
      operationId: request.operationId,
      code: 'rejected',
    })
  })

  it.each([
    ['401', { ok: false, status: 401, jsonData: { error: 'unauthorized' } }],
    ['500', { ok: false, status: 500, jsonData: { error: 'boom' } }],
    [
      'operationId divergente',
      { ok: true, status: 200, jsonData: { status: 'accepted', operationId: 'outro' } },
    ],
    ['corpo malformado', { ok: true, status: 200, jsonData: { oops: 1 } }],
    [
      'permanent sem código',
      {
        ok: true,
        status: 200,
        jsonData: { status: 'permanent-rejection', operationId: request.operationId },
      },
    ],
  ])('%s vira falha transitória (nunca completa)', async (_label, response) => {
    const handler = handlerWith(response)
    await expect(handler(request)).rejects.toBeInstanceOf(TransientUploadError)
  })

  it('falha de rede vira transitória', async () => {
    const handler = createUploadHandler({
      endpoint: 'https://example.invalid/functions/v1/upload-crud',
      apiKey: 'k',
      getAccessToken: async () => 't',
      fetchFn: (async () => {
        throw new Error('rede caiu')
      }) as unknown as typeof fetch,
    })
    await expect(handler(request)).rejects.toBeInstanceOf(TransientUploadError)
  })
})
