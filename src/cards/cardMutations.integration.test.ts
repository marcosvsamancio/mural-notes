/// <reference types="node" />
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { PowerSyncDatabase, WASQLiteVFS } from '@powersync/web'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { syncSchema } from '../sync/schema'
import { fetchCardsForSpace } from './cardsQuery'
import {
  createCard,
  deleteCard,
  updateCard,
  validateCardDraft,
} from './cardMutations'

/**
 * Tarefa 8.2 — escrita de cartões pela API pública do PowerSync sobre o
 * banco real (em memória, sem conexão): cria/edita/exclui geram as
 * entradas CRUD esperadas na fila e a consulta é isolada por espaço.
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

const SPACE_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const SPACE_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

describe('cardMutations — escrita local e fila', () => {
  it('criar grava no espaço certo, aparece só nele e enfileira PUT', async () => {
    const db = await makeDatabase('cards-create.db')
    const id = await createCard(db, {
      spaceId: SPACE_A,
      title: '  Cartão um  ',
      body: 'corpo',
      userId: 'user-1',
    })

    const inA = await fetchCardsForSpace(db, SPACE_A)
    expect(inA).toHaveLength(1)
    expect(inA[0]).toMatchObject({ id, title: 'Cartão um', body: 'corpo', created_by: 'user-1' })
    expect(await fetchCardsForSpace(db, SPACE_B)).toEqual([])
    expect((await db.getUploadQueueStats()).count).toBe(1)

    const tx = await db.getNextCrudTransaction()
    expect(tx?.crud).toHaveLength(1)
    expect(tx?.crud[0]).toMatchObject({
      id,
      op: 'PUT',
      table: 'cards',
      opData: { space_id: SPACE_A, title: 'Cartão um' },
    })
  })

  it('editar preserva os demais campos e enfileira PATCH com previousValues.space_id', async () => {
    const db = await makeDatabase('cards-edit.db')
    const id = await createCard(db, {
      spaceId: SPACE_A,
      title: 'Original',
      body: 'corpo original',
      userId: 'user-1',
    })
    await (await db.getNextCrudTransaction())?.complete()

    await updateCard(db, id, { title: 'Editado', body: 'corpo novo' })
    const rows = await fetchCardsForSpace(db, SPACE_A)
    expect(rows[0]).toMatchObject({
      id,
      title: 'Editado',
      body: 'corpo novo',
      created_by: 'user-1',
      space_id: SPACE_A,
    })

    const tx = await db.getNextCrudTransaction()
    expect(tx?.crud[0]?.op).toBe('PATCH')
    expect(tx?.crud[0]?.opData).toMatchObject({ title: 'Editado' })
    expect(tx?.crud[0]?.previousValues).toMatchObject({ space_id: SPACE_A })
  })

  it('excluir remove localmente e enfileira DELETE', async () => {
    const db = await makeDatabase('cards-delete.db')
    const id = await createCard(db, {
      spaceId: SPACE_A,
      title: 'Para excluir',
      body: '',
      userId: 'user-1',
    })
    await (await db.getNextCrudTransaction())?.complete()

    await deleteCard(db, id)
    expect(await fetchCardsForSpace(db, SPACE_A)).toEqual([])
    const tx = await db.getNextCrudTransaction()
    expect(tx?.crud[0]?.op).toBe('DELETE')
    expect(tx?.crud[0]?.previousValues).toMatchObject({ space_id: SPACE_A })
  })

  it('validação rejeita título vazio/longo e espaço vazio sem escrever', async () => {
    const db = await makeDatabase('cards-validation.db')
    expect(validateCardDraft({ title: ' ', spaceId: SPACE_A })).toContain('título')
    expect(
      validateCardDraft({ title: 'x'.repeat(201), spaceId: SPACE_A }),
    ).toContain('200')
    expect(validateCardDraft({ title: 'ok', spaceId: ' ' })).toContain('espaço')

    await expect(
      createCard(db, { spaceId: SPACE_A, title: ' ', body: '', userId: 'user-1' }),
    ).rejects.toThrow()
    expect((await db.getUploadQueueStats()).count).toBe(0)
    expect(await fetchCardsForSpace(db, SPACE_A)).toEqual([])
  })
})
