/// <reference types="node" />
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { PowerSyncDatabase, WASQLiteVFS } from '@powersync/web'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { syncSchema } from './schema'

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

async function make(name: string) {
  const db = new PowerSyncDatabase({
    schema: syncSchema,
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
    out.push(tx.crud.map((e) => ({ id: e.id, op: e.op, data: e.opData, prev: e.previousValues })))
    await tx.complete()
  }
  return out
}

describe('probe2', () => {
  it('logs various reorder updates', async () => {
    const db = await make('probe2.db')
    await db.writeTransaction(async (tx) => {
      for (const [id, pos] of [['i1', 0], ['i2', 1], ['i3', 2]] as const) {
        await tx.execute(`INSERT INTO card_list_items (id, card_id, space_id, text, is_checked, position, created_at, updated_at)
          VALUES (?, 'c1','s1',?,0,?,'2026-01-01T00:00:00Z','2026-01-01T00:00:00Z')`, [id, id, pos])
      }
    })
    console.log('INSERT', JSON.stringify(await drain(db)))

    // reorder i2 to front: new order i2,i1,i3 => positions i1=1, i2=0, i3=2
    await db.writeTransaction(async (tx) => {
      await tx.execute('UPDATE card_list_items SET position = ? WHERE id = ?', [1, 'i1'])
      await tx.execute('UPDATE card_list_items SET position = ? WHERE id = ?', [0, 'i2'])
      await tx.execute('UPDATE card_list_items SET position = ? WHERE id = ?', [2, 'i3'])
    })
    console.log('ORDER A', JSON.stringify(await drain(db)))

    // reorder i3 to front: new order i3,i2,i1 => i1=2,i2=1,i3=0
    await db.writeTransaction(async (tx) => {
      await tx.execute('UPDATE card_list_items SET position = ? WHERE id = ?', [2, 'i1'])
      await tx.execute('UPDATE card_list_items SET position = ? WHERE id = ?', [1, 'i2'])
      await tx.execute('UPDATE card_list_items SET position = ? WHERE id = ?', [0, 'i3'])
    })
    console.log('ORDER B', JSON.stringify(await drain(db)))

    // reorder with temp values then final: i1=0,i2=1,i3=2 (all change from 2,1,0 anyway; test fixed point later)
    await db.writeTransaction(async (tx) => {
      for (const id of ['i1', 'i2', 'i3']) await tx.execute('UPDATE card_list_items SET position = -99 WHERE id = ?', [id])
      await tx.execute('UPDATE card_list_items SET position = ? WHERE id = ?', [0, 'i1'])
      await tx.execute('UPDATE card_list_items SET position = ? WHERE id = ?', [1, 'i2'])
      await tx.execute('UPDATE card_list_items SET position = ? WHERE id = ?', [2, 'i3'])
    })
    console.log('TEMP FINAL', JSON.stringify(await drain(db)))

    // reorder where i2 stays same: current i1=0,i2=1,i3=2; move i1 last => i2=0,i3=1,i1=2 (none fixed)
    // move i1 to middle from i1=2,i2=0,i3=1? Let's test swapping i2 and i3 only: i1=0 unchanged, i2=2, i3=1
    await db.writeTransaction(async (tx) => {
      await tx.execute('UPDATE card_list_items SET position = ? WHERE id = ?', [0, 'i1'])
      await tx.execute('UPDATE card_list_items SET position = ? WHERE id = ?', [2, 'i2'])
      await tx.execute('UPDATE card_list_items SET position = ? WHERE id = ?', [1, 'i3'])
    })
    console.log('SWAP WITH FIXED', JSON.stringify(await drain(db)))

    // temp then final with fixed point i1=0, i2=2, i3=1 -> final i1=0, i2=1, i3=2
    await db.writeTransaction(async (tx) => {
      for (const id of ['i1', 'i2', 'i3']) {
        await tx.execute('UPDATE card_list_items SET position = ? WHERE id = ?', [-7, id])
      }
      await tx.execute('UPDATE card_list_items SET position = ? WHERE id = ?', [0, 'i1'])
      await tx.execute('UPDATE card_list_items SET position = ? WHERE id = ?', [1, 'i2'])
      await tx.execute('UPDATE card_list_items SET position = ? WHERE id = ?', [2, 'i3'])
    })
    console.log('TEMP FINAL FIXED', JSON.stringify(await drain(db)))
    expect(true).toBe(true)
  })
})
