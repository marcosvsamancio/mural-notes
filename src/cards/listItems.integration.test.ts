/// <reference types="node" />
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { PowerSyncDatabase, WASQLiteVFS } from '@powersync/web'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { syncSchema } from '../sync/schema'
import { fetchCardsForSpace } from './cardsQuery'
import { toServerData } from '../sync/uploader'
import { addItem, moveItem, reorderItems, setItemChecked } from './listItems'
import { createList } from './cardMutations'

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


describe('listas — fila local', () => {
  it('envia is_checked como boolean e não gera PATCH vazio', async () => {
    const database = await makeDatabase('lists.db')
    const spaceId = crypto.randomUUID()
    const cardId = await createList(database, {
      title: 'Compras',
      spaceId,
      userId: crypto.randomUUID(),
    })
    await addItem(database, { cardId, spaceId, text: 'leite' })
    const item = await database.get<{ id: string }>('SELECT id FROM card_list_items')
    await setItemChecked(database, item.id, true)
    await setItemChecked(database, item.id, true)

    const [found] = await fetchCardsForSpace(database, spaceId)
    expect(found?.items_text).toBe('leite')

    const batch = await database.getCrudBatch(20)
    const sent = (batch?.crud ?? []).map((e) => ({
      op: e.op,
      table: e.table,
      data: toServerData(e.table, e.opData ?? {}),
    }))
    expect(sent.map((e) => `${e.op} ${e.table}`)).toEqual([
      'PUT cards',
      'PUT card_list_items',
      'PATCH card_list_items',
    ])
    expect(sent[0]?.data).not.toHaveProperty('body')
    expect(sent[1]?.data.is_checked).toBe(false)
    expect(sent[2]?.data.is_checked).toBe(true)
  })
})

describe('listas — reordenação', () => {
  it('uma transação, só linhas que mudam, com a lista completa em metadata', async () => {
    const database = await makeDatabase('reorder.db')
    const spaceId = crypto.randomUUID()
    const cardId = await createList(database, { title: 'L', spaceId, userId: crypto.randomUUID() })
    for (const text of ['a', 'b', 'c']) await addItem(database, { cardId, spaceId, text })
    await database.getCrudBatch(50).then((b) => b?.complete())
    const rows = await database.getAll<{ id: string }>(
      'SELECT id FROM card_list_items ORDER BY position',
    )
    const ids = rows.map((r) => r.id)
    const ordered = moveItem(ids, 0, 2)
    await reorderItems(database as never, cardId, ids, ordered)

    const tx = await database.getNextCrudTransaction()
    const entries = tx?.crud ?? []
    expect(entries.length).toBe(3)
    const meta = JSON.parse(entries[0]?.metadata ?? '{}')
    expect(meta).toEqual({ kind: 'list-reorder', cardId, orderedItemIds: ordered })
    expect(entries.every((e) => e.metadata === entries[0]?.metadata)).toBe(true)
  })
})
