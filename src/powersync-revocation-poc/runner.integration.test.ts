/// <reference types="node" />
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { PowerSyncDatabase, WASQLiteVFS } from '@powersync/web'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { RevocationPocRunner } from './runner'
import { revocationPocSchema } from './schema'

/**
 * Teste de integração com o SDK REAL do PowerSync, usando o VFS em memória
 * apenas para rodar no Node/jsdom. A página da POC usa OPFS e continua sendo a
 * validação de persistência.
 *
 * O SDK carrega o WASM via `fetch(file://...)`; o Node não implementa esse
 * fetch, então o teste fornece um leitor local apenas para arquivos WASM.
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

let database: PowerSyncDatabase
let runner: RevocationPocRunner

beforeEach(async () => {
  database = new PowerSyncDatabase({
    schema: revocationPocSchema,
    database: {
      dbFilename: 'mural-revogacao-poc-test.db',
      vfs: WASQLiteVFS.InMemoryVfs,
      useWebWorker: false,
      enableMultiTabs: false,
    },
  })

  await database.init()
  runner = await RevocationPocRunner.create(database)
})

afterEach(async () => {
  await database.close()
})

describe('RevocationPocRunner com o SDK real', () => {
  it('identifica, descarta e preserva os espaços nos testes 1 a 3', async () => {
    const results = await runner.runRevocationScenario()
    const snapshot = await runner.snapshot()

    expect(results.map((result) => result.status)).toEqual([
      'PASSOU',
      'PASSOU',
      'PARCIAL',
    ])

    expect(snapshot.queueCount).toBe(0)
    expect(snapshot.discardLog).toHaveLength(5)
    // Sem serviço real, as linhas do espaço A continuam no SQLite local após o
    // descarte: a remoção depende de um checkpoint sincronizado.
    expect(
      snapshot.cards.filter((card) => card.space_id === 'espaco-a'),
    ).toHaveLength(2)
    expect(snapshot.discardLog.every((row) => row.space_id === 'espaco-a')).toBe(
      true,
    )

    // O espaço B continua no banco local; o espaço A também permanece até um
    // checkpoint sincronizado, o que é justamente a limitação documentada.
    expect(snapshot.cards.some((card) => card.space_id === 'espaco-b')).toBe(
      true,
    )

    const test1 = results[0]
    const patchCheck = test1?.checks.find((item) =>
      item.label.includes('PATCH do espaço A'),
    )
    const deleteCheck = test1?.checks.find((item) =>
      item.label.includes('DELETE do espaço A'),
    )

    expect(patchCheck?.status).toBe('pass')
    expect(deleteCheck?.status).toBe('pass')
  })

  it('detecta transação mista e não descarta automaticamente', async () => {
    const result = await runner.runMixedTransactionScenario()
    const snapshot = await runner.snapshot()

    expect(result.status).toBe('PASSOU')
    // O teste chama complete() de propósito depois das verificações para provar
    // que ele descarta as duas operações da transação mista.
    expect(snapshot.queueCount).toBe(0)
    expect(snapshot.discardLog).toHaveLength(0)
    expect(snapshot.cards).toHaveLength(2)
  })

  it('valida reenvio idempotente e tombstone simulados', async () => {
    const result = await runner.runRetryScenario()

    expect(result.status).toBe('PASSOU')
  })

  it('executa todos os cenários em sequência', async () => {
    const results = await runner.runAll()

    expect(results.map((result) => result.status)).toEqual([
      'PASSOU',
      'PASSOU',
      'PARCIAL',
      'PASSOU',
      'PASSOU',
    ])
  })
})
