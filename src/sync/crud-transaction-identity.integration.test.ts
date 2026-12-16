/// <reference types="node" />
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import type { CrudEntry, CrudTransaction } from '@powersync/web'
import { PowerSyncDatabase, WASQLiteVFS } from '@powersync/web'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { revocationPocSchema } from '../powersync-revocation-poc/schema'
import { databaseFilenameForUser } from './powerSyncDatabase'

/**
 * Tarefa 7.9.1 — prova experimental da identidade candidata de uma transação
 * CRUD para o futuro uploader (ainda NÃO implementado; nada aqui é importado
 * pelo aplicativo).
 *
 * Hipótese sob teste:
 *   (user_id, powersync_client_id, lista ordenada de CrudEntry.clientId)
 * com `transactionId` apenas como metadado.
 *
 * Os testes de integração usam o SDK REAL `@powersync/web` 2.7.2 com
 * `WASQLiteVFS.InMemoryVfs` (mesmo padrão de
 * `src/powersync-revocation-poc/runner.integration.test.ts`), porque o jsdom
 * não implementa OPFS. Consequência: "recriar o banco" aqui modela um banco
 * NOVO (arquivo perdido/apagado), não a reabertura do mesmo arquivo OPFS —
 * ver relatório da tarefa.
 *
 * `candidateOperationIdentity` abaixo existe SOMENTE neste arquivo de teste,
 * para exercitar a hipótese. Não é código de produção.
 */

/** Constrói a identidade candidata a partir de uma transação entregue pelo SDK. */
function candidateOperationIdentity(
  userId: string,
  powersyncClientId: string,
  crud: readonly Pick<CrudEntry, 'clientId'>[],
): string {
  if (crud.length === 0) {
    throw new Error('Transação sem entradas não tem identidade de operação.')
  }
  // JSON (não concatenação) para a codificação ser inequívoca:
  // [1, 23] e [12, 3] não podem colidir.
  return JSON.stringify({
    user_id: userId,
    powersync_client_id: powersyncClientId,
    client_ids: crud.map((entry) => entry.clientId),
  })
}

function clientIdsOf(transaction: CrudTransaction): number[] {
  return transaction.crud.map((entry) => entry.clientId)
}

const nativeFetch = globalThis.fetch

beforeAll(() => {
  // O SDK carrega o WASM via `fetch(file://...)`; o Node não implementa esse
  // fetch, então fornecemos um leitor local apenas para arquivos WASM
  // (mesmo padrão da POC de revogação).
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

async function makeDatabase(dbFilename: string): Promise<PowerSyncDatabase> {
  const database = new PowerSyncDatabase({
    schema: revocationPocSchema,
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
    const database = openDatabases.pop()
    if (database) {
      await database.close()
    }
  }
})

function nowIso(): string {
  return new Date().toISOString()
}

async function insertCard(
  database: PowerSyncDatabase,
  id: string,
  spaceId = 'espaco-teste',
): Promise<void> {
  await database.execute(
    `INSERT INTO cards (id, space_id, title, updated_at)
     VALUES (?, ?, ?, ?)`,
    [id, spaceId, id, nowIso()],
  )
}

async function drainQueue(database: PowerSyncDatabase): Promise<void> {
  let transaction = await database.getNextCrudTransaction()
  while (transaction) {
    await transaction.complete()
    transaction = await database.getNextCrudTransaction()
  }
}

describe('agrupamento de getNextCrudTransaction() com o SDK real (2.7.2)', () => {
  it('agrupa várias entradas de um writeTransaction em uma única transação', async () => {
    const database = await makeDatabase('identity-grouping.db')

    await database.writeTransaction(async (tx) => {
      await tx.execute(
        `INSERT INTO cards (id, space_id, title, updated_at)
         VALUES (?, 'espaco-teste', ?, ?)`,
        ['card-a', 'card-a', nowIso()],
      )
      await tx.execute(
        `INSERT INTO cards (id, space_id, title, updated_at)
         VALUES (?, 'espaco-teste', ?, ?)`,
        ['card-b', 'card-b', nowIso()],
      )
      await tx.execute('UPDATE cards SET title = ? WHERE id = ?', [
        'card-a-editado',
        'card-a',
      ])
    })

    const transaction = await database.getNextCrudTransaction()

    expect(transaction).not.toBeNull()
    expect(transaction?.crud).toHaveLength(3)
    // O método retorna a ÚNICA transação; depois dela a fila está vazia
    // somente após complete().
    expect(typeof transaction?.transactionId).toBe('number')
    expect(transaction?.crud.every((entry) => entry.transactionId === transaction.transactionId)).toBe(true)
    // Ordem de entrega: clientIds estritamente crescentes e contíguos.
    const ids = clientIdsOf(transaction as CrudTransaction)
    const firstId = ids[0] as number
    expect(ids).toEqual(ids.map((_, index) => firstId + index))
    expect(transaction?.crud.map((entry) => entry.op)).toEqual([
      'PUT',
      'PUT',
      'PATCH',
    ])

    await transaction?.complete()
    expect(await database.getNextCrudTransaction()).toBeNull()
  })

  it('separa escritas avulsas em transações distintas, em ordem FIFO', async () => {
    const database = await makeDatabase('identity-separate.db')

    await insertCard(database, 'card-1')
    await insertCard(database, 'card-2')

    const first = await database.getNextCrudTransaction()
    expect(first?.crud.map((entry) => entry.id)).toEqual(['card-1'])
    expect(typeof first?.transactionId).toBe('number')

    await first?.complete()

    const second = await database.getNextCrudTransaction()
    expect(second?.crud.map((entry) => entry.id)).toEqual(['card-2'])
    expect(second?.transactionId).toBeGreaterThan(first?.transactionId as number)
    expect(clientIdsOf(second as CrudTransaction)[0]).toBeGreaterThan(
      clientIdsOf(first as CrudTransaction)[0] as number,
    )

    await second?.complete()
    expect(await database.getNextCrudTransaction()).toBeNull()
  })

  it('sem complete(), devolve sempre a transação mais antiga (reentrega idêntica)', async () => {
    const database = await makeDatabase('identity-redelivery.db')

    await database.writeTransaction(async (tx) => {
      await tx.execute(
        `INSERT INTO cards (id, space_id, title, updated_at)
         VALUES (?, 'espaco-teste', ?, ?)`,
        ['card-r1', 'card-r1', nowIso()],
      )
      await tx.execute(
        `INSERT INTO cards (id, space_id, title, updated_at)
         VALUES (?, 'espaco-teste', ?, ?)`,
        ['card-r2', 'card-r2', nowIso()],
      )
    })
    await insertCard(database, 'card-r3')

    const firstFetch = await database.getNextCrudTransaction()
    const secondFetch = await database.getNextCrudTransaction()

    // Mesma transação, mesmos clientIds, mesma ordem, mesmo transactionId:
    // é isto que torna a reentrega reconhecível pelo uploader.
    expect(clientIdsOf(secondFetch as CrudTransaction)).toEqual(
      clientIdsOf(firstFetch as CrudTransaction),
    )
    expect(secondFetch?.transactionId).toBe(firstFetch?.transactionId)
    expect(
      candidateOperationIdentity(
        'user-1',
        await database.getClientId(),
        (secondFetch as CrudTransaction).crud,
      ),
    ).toBe(
      candidateOperationIdentity(
        'user-1',
        await database.getClientId(),
        (firstFetch as CrudTransaction).crud,
      ),
    )

    // Só complete() remove da fila; a transação seguinte só então aparece.
    await firstFetch?.complete()
    const thirdFetch = await database.getNextCrudTransaction()
    expect(thirdFetch?.crud.map((entry) => entry.id)).toEqual(['card-r3'])
  })

  it('complete() remove somente até o último clientId daquela transação', async () => {
    const database = await makeDatabase('identity-complete.db')

    await insertCard(database, 'card-c1')
    await database.writeTransaction(async (tx) => {
      await tx.execute(
        `INSERT INTO cards (id, space_id, title, updated_at)
         VALUES (?, 'espaco-teste', ?, ?)`,
        ['card-c2', 'card-c2', nowIso()],
      )
      await tx.execute(
        `INSERT INTO cards (id, space_id, title, updated_at)
         VALUES (?, 'espaco-teste', ?, ?)`,
        ['card-c3', 'card-c3', nowIso()],
      )
    })

    const first = await database.getNextCrudTransaction()
    expect((await database.getUploadQueueStats()).count).toBe(3)

    await first?.complete()
    // Restam exatamente as 2 entradas da segunda transação.
    expect((await database.getUploadQueueStats()).count).toBe(2)
    const second = await database.getNextCrudTransaction()
    expect(second?.crud.map((entry) => entry.id)).toEqual(['card-c2', 'card-c3'])

    await second?.complete()
    expect((await database.getUploadQueueStats()).count).toBe(0)

    // complete() repetido sobre a mesma transação já concluída é inócuo
    // (não apaga entradas mais novas: apaga `id <= último clientId`).
    await first?.complete()
    await insertCard(database, 'card-c4')
    await first?.complete()
    expect((await database.getUploadQueueStats()).count).toBe(1)
  })

  it('getCrudTransactions() emite em sequência e complete() do primeiro não apaga os seguintes', async () => {
    const database = await makeDatabase('identity-iterator.db')

    await insertCard(database, 'card-i1')
    await insertCard(database, 'card-i2')

    const iterator = database.getCrudTransactions()[Symbol.asyncIterator]()
    const step1 = await iterator.next()
    const step2 = await iterator.next()

    expect(step1.done).toBe(false)
    expect(step2.done).toBe(false)
    const firstEmitted = step1.value as CrudTransaction
    const secondEmitted = step2.value as CrudTransaction
    expect(firstEmitted.crud.map((entry) => entry.id)).toEqual(['card-i1'])
    expect(secondEmitted.crud.map((entry) => entry.id)).toEqual(['card-i2'])

    // Conforme a documentação do SDK, completar marca aquela transação e
    // todas as anteriores já emitidas — nunca as seguintes.
    await firstEmitted.complete()
    expect((await database.getUploadQueueStats()).count).toBe(1)
    expect((await database.getNextCrudTransaction())?.crud[0]?.id).toBe('card-i2')
  })

  it('clientIds nunca são reutilizados após complete() esvaziar a fila', async () => {
    const database = await makeDatabase('identity-no-reuse.db')

    await insertCard(database, 'card-n1')
    const first = await database.getNextCrudTransaction()
    const firstClientIds = clientIdsOf(first as CrudTransaction)
    await first?.complete()
    expect(await database.getNextCrudTransaction()).toBeNull()

    await insertCard(database, 'card-n2')
    const second = await database.getNextCrudTransaction()

    // ps_crud.id é AUTOINCREMENT: drenar a fila não reinicia a sequência,
    // portanto uma transação nova jamais reaproveita os clientIds de uma
    // transação já entregue/concluída no mesmo banco.
    expect(clientIdsOf(second as CrudTransaction)[0]).toBeGreaterThan(
      Math.max(...firstClientIds),
    )
  })
})

describe('identidade candidata: propriedades', () => {
  it('duas transações diferentes têm identidades e listas de clientIds disjuntas', async () => {
    const database = await makeDatabase('identity-distinct.db')
    const powersyncClientId = await database.getClientId()

    await insertCard(database, 'card-d1')
    const first = await database.getNextCrudTransaction()
    const firstIdentity = candidateOperationIdentity(
      'user-1',
      powersyncClientId,
      (first as CrudTransaction).crud,
    )
    await first?.complete()

    await insertCard(database, 'card-d2')
    const second = await database.getNextCrudTransaction()
    const secondIdentity = candidateOperationIdentity(
      'user-1',
      powersyncClientId,
      (second as CrudTransaction).crud,
    )

    expect(secondIdentity).not.toBe(firstIdentity)
    expect(second?.transactionId).not.toBe(first?.transactionId)
    const overlap = clientIdsOf(first as CrudTransaction).filter((id) =>
      clientIdsOf(second as CrudTransaction).includes(id),
    )
    expect(overlap).toEqual([])
  })

  it('não depende de transactionId: mesmo conjunto de clientIds, transactionId diferente, mesma identidade', () => {
    // Função pura sobre objetos mínimos (CRUD-like): o ponto é que a chave
    // candidata ignora transactionId por desenho — ele é só metadado.
    const entry = (clientId: number, transactionId?: number) =>
      ({ clientId, transactionId }) as Pick<CrudEntry, 'clientId' | 'transactionId'>

    const withTransactionId = candidateOperationIdentity('user-1', 'client-x', [
      entry(7, 42),
      entry(8, 42),
    ])
    const withoutTransactionId = candidateOperationIdentity('user-1', 'client-x', [
      entry(7),
      entry(8),
    ])
    const otherTransactionId = candidateOperationIdentity('user-1', 'client-x', [
      entry(7, 999),
      entry(8, 999),
    ])

    expect(withoutTransactionId).toBe(withTransactionId)
    expect(otherTransactionId).toBe(withTransactionId)
  })

  it('distingue mesmo transactionId entregue em duas levas (listas diferentes)', () => {
    // Se o agrupamento algum dia fracionar uma transação (ver o teste com a
    // tabela interna ps_crud), o transactionId sozinho colidiria; a lista de
    // clientIds, não.
    const firstRun = candidateOperationIdentity('user-1', 'client-x', [
      { clientId: 10 },
    ])
    const secondRun = candidateOperationIdentity('user-1', 'client-x', [
      { clientId: 12 },
    ])
    expect(firstRun).not.toBe(secondRun)
  })

  it('codificação é inequívoca: [1, 23] não colide com [12, 3]', () => {
    const a = candidateOperationIdentity('user-1', 'client-x', [
      { clientId: 1 },
      { clientId: 23 },
    ])
    const b = candidateOperationIdentity('user-1', 'client-x', [
      { clientId: 12 },
      { clientId: 3 },
    ])
    expect(a).not.toBe(b)
  })

  it('rejeita transação vazia', () => {
    expect(() => candidateOperationIdentity('user-1', 'client-x', [])).toThrow()
  })

  it('user_id e powersync_client_id fazem parte da chave', () => {
    const crud = [{ clientId: 1 }]
    const base = candidateOperationIdentity('user-1', 'client-x', crud)
    expect(candidateOperationIdentity('user-2', 'client-x', crud)).not.toBe(base)
    expect(candidateOperationIdentity('user-1', 'client-y', crud)).not.toBe(base)
  })
})

describe('transactionId ausente — o que o SDK 2.7.2 realmente entrega', () => {
  it('caminhos públicos de escrita produzem transactionId numérico', async () => {
    const database = await makeDatabase('identity-public-paths.db')

    // execute() avulso
    await insertCard(database, 'card-p1')
    // executeBatch() com dois inserts
    await database.executeBatch(
      `INSERT INTO cards (id, space_id, title, updated_at)
       VALUES (?, 'espaco-teste', ?, ?)`,
      [
        ['card-p2', 'card-p2', nowIso()],
        ['card-p3', 'card-p3', nowIso()],
      ],
    )

    const first = await database.getNextCrudTransaction()
    expect(typeof first?.transactionId).toBe('number')
    await first?.complete()

    const second = await database.getNextCrudTransaction()
    expect(second?.crud).toHaveLength(2)
    expect(typeof second?.transactionId).toBe('number')
    expect(second?.crud.every((entry) => entry.transactionId === second.transactionId)).toBe(true)
  })

  it('linhas com tx_id NULL (legado/interno): cada uma vira sua própria transação, com transactionId null em runtime', async () => {
    // NOTA DE ESCOPO: manipular ps_crud diretamente NÃO é API pública e não
    // representa um caminho suportado de escrita. O objetivo é apenas
    // exercitar a semântica documentada nos tipos ("sem transação explícita
    // associada") e a SQL de agrupamento da versão instalada, para provar
    // que a identidade candidata continua distinguindo essas entregas onde
    // um transactionId usado como chave única colidiria (null == null).
    const database = await makeDatabase('identity-null-tx.db')
    const powersyncClientId = await database.getClientId()

    const rowFor = (id: string) =>
      JSON.stringify({
        op: 'PUT',
        id,
        type: 'cards',
        data: { space_id: 'espaco-teste', title: id, updated_at: nowIso() },
      })

    await database.execute('INSERT INTO ps_crud (data, tx_id) VALUES (?, NULL)', [
      rowFor('internal-null-1'),
    ])
    await database.execute('INSERT INTO ps_crud (data, tx_id) VALUES (?, NULL)', [
      rowFor('internal-null-2'),
    ])

    const first = await database.getNextCrudTransaction()
    // Runtime entrega `null` (o .d.ts de @powersync/common 2.5.1 declara
    // `number | undefined` — divergência registrada no relatório).
    expect(first?.transactionId).toBeNull()
    expect(first?.crud).toHaveLength(1)
    const firstIdentity = candidateOperationIdentity(
      'user-1',
      powersyncClientId,
      (first as CrudTransaction).crud,
    )

    await first?.complete()

    const second = await database.getNextCrudTransaction()
    expect(second?.transactionId).toBeNull()
    expect(second?.crud).toHaveLength(1)
    const secondIdentity = candidateOperationIdentity(
      'user-1',
      powersyncClientId,
      (second as CrudTransaction).crud,
    )

    // transactionId sozinho colidiria...
    expect(second?.transactionId).toBe(first?.transactionId)
    // ...mas a identidade candidata distingue as duas entregas.
    expect(secondIdentity).not.toBe(firstIdentity)
  })

  it('SQL de agrupamento só segue entradas contíguas com o mesmo tx_id (manipulação interna)', async () => {
    // Mesmo escopo do teste anterior: ps_crud é interna. Isto documenta que
    // getNextCrudTransaction() agrupa uma sequência CONTÍGUA de ids com o
    // mesmo tx_id; um tx_id repetido após uma interrupção chega como uma
    // segunda entrega com o mesmo transactionId — outro caso em que chavear
    // só por transactionId perderia a segunda leva. Pelos caminhos públicos
    // (lock global de escrita) as entradas de uma transação são contíguas,
    // como provado nos testes de agrupamento acima.
    const database = await makeDatabase('identity-sql-grouping.db')

    const rowFor = (id: string) =>
      JSON.stringify({
        op: 'PUT',
        id,
        type: 'cards',
        data: { space_id: 'espaco-teste', title: id, updated_at: nowIso() },
      })

    await database.execute('INSERT INTO ps_crud (data, tx_id) VALUES (?, 100)', [
      rowFor('gap-a'),
    ])
    await database.execute('INSERT INTO ps_crud (data, tx_id) VALUES (?, 101)', [
      rowFor('gap-b'),
    ])
    await database.execute('INSERT INTO ps_crud (data, tx_id) VALUES (?, 100)', [
      rowFor('gap-c'),
    ])

    const first = await database.getNextCrudTransaction()
    expect(first?.transactionId).toBe(100)
    expect(first?.crud.map((entry) => entry.id)).toEqual(['gap-a'])
    await first?.complete()

    const second = await database.getNextCrudTransaction()
    expect(second?.transactionId).toBe(101)
    await second?.complete()

    const third = await database.getNextCrudTransaction()
    expect(third?.transactionId).toBe(100)
    expect(third?.crud.map((entry) => entry.id)).toEqual(['gap-c'])
  })
})

describe('getClientId(): escopo e persistência observados', () => {
  it('é estável dentro de um banco e tem formato UUID', async () => {
    const database = await makeDatabase('identity-client-id.db')

    const first = await database.getClientId()
    const second = await database.getClientId()

    expect(second).toBe(first)
    expect(first).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    )
  })

  it('disconnectAndClear() preserva o powersync_client_id e NÃO reinicia as sequências', async () => {
    const database = await makeDatabase('identity-clear.db')

    const clientIdBefore = await database.getClientId()
    await insertCard(database, 'card-before-clear')
    const beforeClear = await database.getNextCrudTransaction()
    const maxClientIdBefore = Math.max(...clientIdsOf(beforeClear as CrudTransaction))
    const transactionIdBefore = beforeClear?.transactionId as number
    await beforeClear?.complete()

    await database.disconnectAndClear()

    // Confirma o .d.ts: "The id is not reset when the database is cleared".
    expect(await database.getClientId()).toBe(clientIdBefore)
    expect(await database.getNextCrudTransaction()).toBeNull()

    await insertCard(database, 'card-after-clear')
    const afterClear = await database.getNextCrudTransaction()

    // As sequências (ps_crud AUTOINCREMENT e ps_tx.next_tx) continuam de onde
    // pararam: nenhuma reutilização de clientId/transactionId após o clear,
    // logo a identidade composta também não colide com o passado do mesmo banco.
    expect(clientIdsOf(afterClear as CrudTransaction)[0]).toBeGreaterThan(
      maxClientIdBefore,
    )
    expect(afterClear?.transactionId).toBeGreaterThan(transactionIdBefore)
    expect(
      candidateOperationIdentity(
        'user-1',
        clientIdBefore,
        (afterClear as CrudTransaction).crud,
      ),
    ).not.toBe(
      candidateOperationIdentity(
        'user-1',
        clientIdBefore,
        (beforeClear as CrudTransaction).crud,
      ),
    )
  })

  it('banco novo (arquivo perdido/recriado): novo powersync_client_id separa sequências reiniciadas', async () => {
    const firstDatabase = await makeDatabase('identity-recreated-a.db')
    const firstClientId = await firstDatabase.getClientId()
    await insertCard(firstDatabase, 'card-original')
    const original = await firstDatabase.getNextCrudTransaction()
    const originalIds = clientIdsOf(original as CrudTransaction)
    await firstDatabase.close()
    openDatabases.splice(openDatabases.indexOf(firstDatabase), 1)

    // InMemory: uma nova instância equivale a um arquivo de banco novo
    // (apagado). A reabertura do MESMO arquivo OPFS não é reproduzível em
    // jsdom — limitação explícita, ver relatório.
    const recreated = await makeDatabase('identity-recreated-b.db')
    const recreatedClientId = await recreated.getClientId()
    await insertCard(recreated, 'card-after-recreation')
    const afterRecreation = await recreated.getNextCrudTransaction()

    expect(recreatedClientId).not.toBe(firstClientId)
    // As sequências reiniciam: clientIds e transactionId colidiriam se fossem
    // a chave inteira...
    expect(clientIdsOf(afterRecreation as CrudTransaction)).toEqual(originalIds)
    expect(afterRecreation?.transactionId).toBe(original?.transactionId)
    // ...mas o powersync_client_id novo mantém as identidades distintas.
    expect(
      candidateOperationIdentity(
        'user-1',
        recreatedClientId,
        (afterRecreation as CrudTransaction).crud,
      ),
    ).not.toBe(
      candidateOperationIdentity('user-1', firstClientId, (original as CrudTransaction).crud),
    )
  })
})

describe('troca de usuário no mesmo dispositivo (modelo do aplicativo: um banco por usuário)', () => {
  it('bancos de usuários distintos geram clientIds/transações iguais, mas identidades diferentes', async () => {
    const userA = '11111111-2222-3333-4444-555555555555'
    const userB = '66666666-7777-8888-9999-000000000000'

    // Mesmo padrão de arquivo do aplicativo (databaseFilenameForUser), mas
    // com VFS em memória para rodar em jsdom. No aplicativo real o OPFS é
    // usado e o serviço fecha/limpa o banco do usuário anterior antes de
    // abrir o próximo (ver powerSyncService.ts).
    const databaseA = await makeDatabase(databaseFilenameForUser(userA))
    const databaseB = await makeDatabase(databaseFilenameForUser(userB))

    await insertCard(databaseA, 'card-user-a', 'espaco-a')
    await insertCard(databaseB, 'card-user-b', 'espaco-b')

    const transactionA = await databaseA.getNextCrudTransaction()
    const transactionB = await databaseB.getNextCrudTransaction()

    // Sem os componentes user_id/powersync_client_id, as duas transações
    // pareceriam a mesma operação:
    expect(transactionB?.transactionId).toBe(transactionA?.transactionId)
    expect(clientIdsOf(transactionB as CrudTransaction)).toEqual(
      clientIdsOf(transactionA as CrudTransaction),
    )

    const powersyncClientIdA = await databaseA.getClientId()
    const powersyncClientIdB = await databaseB.getClientId()
    expect(powersyncClientIdB).not.toBe(powersyncClientIdA)

    expect(
      candidateOperationIdentity(userB, powersyncClientIdB, (transactionB as CrudTransaction).crud),
    ).not.toBe(
      candidateOperationIdentity(userA, powersyncClientIdA, (transactionA as CrudTransaction).crud),
    )
  })
})

describe('sanidade da fila', () => {
  it('escritas em tabela localOnly nunca entram na fila de upload', async () => {
    const database = await makeDatabase('identity-local-only.db')

    await database.execute(
      `INSERT INTO poc_discard_log
         (id, transaction_id, space_id, reason, operation_count, operation_types, discarded_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ['log-1', 123, 'espaco-teste', 'space_revoked', 1, 'PUT', nowIso()],
    )

    expect((await database.getUploadQueueStats()).count).toBe(0)
    expect(await database.getNextCrudTransaction()).toBeNull()
    await drainQueue(database)
  })
})
