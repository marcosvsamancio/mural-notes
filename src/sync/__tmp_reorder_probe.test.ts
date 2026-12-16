/// <reference types="node" />
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { PowerSyncDatabase, Schema, Table, WASQLiteVFS, column } from '@powersync/web'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

const nativeFetch = globalThis.fetch
beforeAll(() => {
  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url.startsWith('file://')) {
      const file = await readFile(fileURLToPath(url))
      return new Response(file, { status: 200, headers: { 'Content-Type': 'application/wasm' } })
    }
    return nativeFetch(input, init)
  }
})
afterAll(() => { globalThis.fetch = nativeFetch })
const dbs: PowerSyncDatabase[] = []
afterEach(async () => { while (dbs.length) await dbs.pop()?.close() })

const schema = new Schema({
  cards: new Table({
    space_id: column.text, type: column.text, title: column.text, body: column.text,
    created_by: column.text, created_at: column.text, updated_at: column.text,
  }, { trackPrevious: { columns: ['space_id'] } }),
  card_list_items: new Table({
    card_id: column.text, space_id: column.text, text: column.text,
    is_checked: column.integer, position: column.integer,
    created_at: column.text, updated_at: column.text,
  }, { trackPrevious: { columns: ['space_id', 'card_id', 'position'] } }),
})

async function make(name: string) {
  const db = new PowerSyncDatabase({
    schema,
    database: { dbFilename: name, vfs: WASQLiteVFS.InMemoryVfs, useWebWorker: false, enableMultiTabs: false },
  })
  await db.init()
  dbs.push(db)
  return db
}
async function drain(db: PowerSyncDatabase) {
  const out = []
  for (;;) {
    const tx = await db.getNextCrudTransaction()
    if (!tx) break
    out.push(tx)
    await tx.complete()
  }
  return out
}

describe('probe trackPrevious', () => {
  it('shows previousValues on patch/noop', async () => {
    const db = await make('probe2.db')
    await db.writeTransaction(async (tx) => {
      for (const [id, pos] of [['i1', 0], ['i2', 1], ['i3', 2]] as const) {
        await tx.execute(`INSERT INTO card_list_items (id, card_id, space_id, text, is_checked, position, created_at, updated_at)
          VALUES (?, 'c1','s1',?,0,?,'2026-01-01T00:00:00Z','2026-01-01T00:00:00Z')`, [id, id, pos])
      }
    })
    await drain(db)
    await db.writeTransaction(async (tx) => {
      await tx.execute('UPDATE card_list_items SET position = ? WHERE id = ?', [0, 'i1'])
      await tx.execute('UPDATE card_list_items SET position = ? WHERE id = ?', [2, 'i2'])
      await tx.execute('UPDATE card_list_items SET position = ? WHERE id = ?', [1, 'i3'])
    })
    const out = await drain(db)
    console.log('TRACK', JSON.stringify(out.map(tx => tx.crud.map(e => ({
      id: e.id, op: e.op, opData: e.opData, previousValues: e.previousValues,
    }))), null, 2))
    expect(out.length).toBeGreaterThanOrEqual(0)
  })
})
