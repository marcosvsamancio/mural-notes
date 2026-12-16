import { PowerSyncDatabase, Schema, Table, WASQLiteVFS, column } from '@powersync/web'
import { deriveOperationId } from '../sync/operationIdentity'
import { syncSchema } from '../sync/schema'
import { runUploadLoop } from '../sync/uploader'
import { listQuarantine } from '../sync/uploadProblems'

/**
 * Harness EXPERIMENTAL isolado da Tarefa 7.9.5 (não é parte do aplicativo,
 * não é importado por nenhuma rota produtiva e não registra uploadData).
 * Valida, em navegador real com OPFS, a persistência do mesmo arquivo e a
 * estabilidade de getClientId()/fila CRUD entre instâncias, recargas e
 * reinicializações do navegador, usando o mesmíssimo mecanismo de
 * abertura do aplicativo (SimpleOpfsVFS) com um schema descartável próprio.
 *
 * Etapas via query string (?step=...), conduzidas externamente:
 *  create  -> cria o banco principal, 1 tx avulsa + 1 agrupada, NÃO completa
 *  reopen  -> reabre o MESMO arquivo e compara (sem complete)
 *  reload  -> recarrega a própria página uma vez (sessionStorage) e compara
 *  final   -> verifica a 1ª tx, completa-a e verifica a 2ª (FIFO) + banco novo (G)
 *  mtab-a  -> abre o banco multiabas, semente, abre a aba parceira e observa
 *  mtab-b  -> segunda aba: abre o mesmo arquivo, insere uma linha, permanece
 *
 * O resultado de cada etapa vai para <pre id="result"> como
 * "RESULT_JSON:{...}" para leitura determinística do DOM despejado.
 */

const params = new URLSearchParams(location.search)
const step = params.get('step') ?? 'create'
const multiTabs = params.get('multi') !== '0'
const useWorker = params.get('worker') !== '0'
const MAIN_DB = 'task793-opfs-main.db'
const SECOND_DB = 'task793-opfs-second.db'
const MTAB_DB = 'task793-opfs-multitab.db'
const SPACE = 'espaco-793'
const USER = 'usuario-experimento-793'

const schema = new Schema({
  probe_items: new Table(
    {
      space_id: column.text,
      title: column.text,
      quantity: column.integer,
    },
    { trackPrevious: { columns: ['space_id'] } },
  ),
})

function render(payload: Record<string, unknown>, done = true): void {
  const pre = document.getElementById('result')
  if (pre) pre.textContent = `RESULT_JSON:${JSON.stringify(payload)}`
  if (done) document.title = 'DONE793'
}

function plainEntries(
  entries: readonly {
    clientId: number
    id: string
    op: string
    table: string
    opData?: unknown
    previousValues?: unknown
  }[],
): unknown[] {
  return entries.map((e) => ({
    clientId: e.clientId,
    id: e.id,
    op: e.op,
    table: e.table,
    opData: e.opData === undefined ? '__undefined__' : e.opData,
    previousValues:
      e.previousValues === undefined ? '__undefined__' : e.previousValues,
  }))
}

async function openDb(filename: string): Promise<PowerSyncDatabase> {
  const database = new PowerSyncDatabase({
    schema,
    database: {
      dbFilename: filename,
      vfs: WASQLiteVFS.SimpleOpfsVFS,
      useWebWorker: useWorker,
      enableMultiTabs: multiTabs,
    },
  })
  await database.init()
  return database
}

async function storageInfo(): Promise<Record<string, unknown>> {
  let persisted: boolean | null
  try {
    persisted = await navigator.storage.persisted()
  } catch {
    persisted = null
  }
  return {
    isSecureContext: window.isSecureContext,
    origin: location.origin,
    protocol: location.protocol,
    hasOpfsGetDirectory:
      typeof navigator.storage?.getDirectory === 'function',
    persisted,
    userAgent: navigator.userAgent,
  }
}

function parseExpect(): {
  clientId?: string
  tx1?: { transactionId?: number; entries?: unknown[] }
} {
  const raw = params.get('expect')
  if (!raw) return {}
  return JSON.parse(raw) as ReturnType<typeof parseExpect>
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function insertRow(
  db: PowerSyncDatabase,
  id: string,
  title: string,
): Promise<void> {
  await db.execute(
    'INSERT INTO probe_items (id, space_id, title, quantity) VALUES (?, ?, ?, ?)',
    [id, SPACE, title, 1],
  )
}

async function main(): Promise<void> {
  const storage = await storageInfo()
  render({ step, phase: 'storage-ok', storage }, false)

  if (step === 'diag-worker') {
    const pong: Promise<string> = new Promise((resolve) => {
      const timer = setTimeout(() => resolve('timeout-8s'), 8000)
      try {
        const worker = new Worker(
          URL.createObjectURL(
            new Blob([
              `onmessage = () => { postMessage('pong') }`,
            ]),
          ),
        )
        worker.onmessage = () => {
          clearTimeout(timer)
          resolve('pong')
        }
        worker.onerror = () => {
          clearTimeout(timer)
          resolve('worker-error')
        }
        worker.postMessage('ping')
      } catch {
        clearTimeout(timer)
        resolve('worker-threw')
      }
    })
    const opfsInWorker: Promise<string> = new Promise((resolve) => {
      const timer = setTimeout(() => resolve('timeout-10s'), 10000)
      try {
        const code = `
          onmessage = async () => {
            try {
              const root = await navigator.storage.getDirectory()
              const handle = await root.getFileHandle('probe-793.txt', { create: true })
              const access = handle.createSyncAccessHandle()
              access.write(new TextEncoder().encode('ok793'), { at: 0 })
              access.flush()
              const size = access.getSize()
              access.close()
              postMessage('opfs-ok size=' + size)
            } catch (e) {
              postMessage('opfs-error: ' + (e && e.message ? e.message : String(e)))
            }
          }`
        const worker = new Worker(URL.createObjectURL(new Blob([code])))
        worker.onmessage = (event) => {
          clearTimeout(timer)
          resolve(String(event.data))
        }
        worker.onerror = () => {
          clearTimeout(timer)
          resolve('opfs-worker-error-event')
        }
        worker.postMessage('go')
      } catch {
        clearTimeout(timer)
        resolve('opfs-worker-threw')
      }
    })
    render({
      step,
      storage,
      pong: await pong,
      opfsInWorker: await opfsInWorker,
    })
    return
  }

  if (step === 'create') {
    const db = await openDb(MAIN_DB)
    render({ step, phase: 'db-opened', storage }, false)
    const clientId = await db.getClientId()
    render({ step, phase: 'client-id', clientId, storage }, false)
    await insertRow(db, 'a1', 'A1')
    await db.writeTransaction(async (tx) => {
      await tx.execute(
        'INSERT INTO probe_items (id, space_id, title, quantity) VALUES (?, ?, ?, ?)',
        ['b1', SPACE, 'B1', 2],
      )
      await tx.execute('UPDATE probe_items SET title = ? WHERE id = ?', [
        'A1-editado',
        'a1',
      ])
    })
    const stats = await db.getUploadQueueStats()
    const tx1 = await db.getNextCrudTransaction()
    const tx1Again = await db.getNextCrudTransaction()
    const rereadIdentical =
      JSON.stringify(plainEntries(tx1?.crud ?? [])) ===
        JSON.stringify(plainEntries(tx1Again?.crud ?? [])) &&
      tx1?.transactionId === tx1Again?.transactionId
    render({
      step,
      file: MAIN_DB,
      multiTabs,
      useWorker,
      storage,
      clientId,
      queueCount: stats.count,
      rereadIdentical,
      tx1: {
        transactionId: tx1?.transactionId ?? null,
        entries: plainEntries(tx1?.crud ?? []),
      },
    })
    await db.close()
    return
  }

  if (step === 'reopen' || step === 'reload') {
    if (step === 'reload' && !sessionStorage.getItem('793-reloaded')) {
      sessionStorage.setItem('793-reloaded', '1')
      location.reload()
      return
    }
    const expect = parseExpect()
    const db = await openDb(MAIN_DB)
    const clientId = await db.getClientId()
    const stats = await db.getUploadQueueStats()
    const tx = await db.getNextCrudTransaction()
    const entries = plainEntries(tx?.crud ?? [])
    render({
      step,
      subStep: step === 'reload' ? 'after-reload' : 'reopen',
      file: MAIN_DB,
      multiTabs,
      useWorker,
      storage,
      clientId,
      expectedClientId: expect.clientId ?? null,
      sameClientId: clientId === expect.clientId,
      queueCount: stats.count,
      tx: {
        transactionId: tx?.transactionId ?? null,
        entries,
      },
      sameTransactionId: tx?.transactionId === expect.tx1?.transactionId,
      sameEntries:
        JSON.stringify(entries) === JSON.stringify(expect.tx1?.entries),
    })
    await db.close()
    return
  }

  if (step === 'final') {
    const expect = parseExpect()
    const db = await openDb(MAIN_DB)
    const clientId = await db.getClientId()
    const tx1 = await db.getNextCrudTransaction()
    const tx1Entries = plainEntries(tx1?.crud ?? [])
    const tx1Ok =
      clientId === expect.clientId &&
      tx1?.transactionId === expect.tx1?.transactionId &&
      JSON.stringify(tx1Entries) === JSON.stringify(expect.tx1?.entries)

    // Só agora, com a verificação registrada, completa a 1ª para revelar
    // a 2ª (cenário F: FIFO entre transações distintas após reabertura).
    await tx1?.complete()
    const tx2 = await db.getNextCrudTransaction()
    const tx2Entries = plainEntries(tx2?.crud ?? [])

    // Cenário G: banco novo (arquivo diferente) no mesmo perfil/origem.
    const db2 = await openDb(SECOND_DB)
    const clientId2 = await db2.getClientId()
    await insertRow(db2, 's1', 'Segundo banco')
    const txSecond = await db2.getNextCrudTransaction()
    const secondEntries = plainEntries(txSecond?.crud ?? [])
    const firstClientIdOfSecond =
      (secondEntries[0] as { clientId?: number } | undefined)?.clientId ?? null
    const opIdMain = deriveOperationId({
      userId: USER,
      powersyncClientId: clientId,
      crudClientIds: [1],
    })
    const opIdSecond = deriveOperationId({
      userId: USER,
      powersyncClientId: clientId2,
      crudClientIds: [firstClientIdOfSecond as number],
    })
    render({
      step,
      file: MAIN_DB,
      storage,
      clientId,
      tx1Ok,
      tx1: { transactionId: tx1?.transactionId ?? null, entries: tx1Entries },
      tx2: {
        transactionId: tx2?.transactionId ?? null,
        entries: tx2Entries,
      },
      second: {
        file: SECOND_DB,
        clientId: clientId2,
        differentClientId: clientId2 !== clientId,
        firstClientId: firstClientIdOfSecond,
        entries: secondEntries,
      },
      opIdMain,
      opIdSecond,
      opIdsDiffer: opIdMain !== opIdSecond,
    })
    await db2.close()
    await db.close() // tx2 permanece pendente de propósito (sem complete)
    return
  }

  if (step === 'mtab-a') {
    const db = await openDb(MTAB_DB)
    const clientId = await db.getClientId()
    await insertRow(db, 'mtab-seed', 'from-a-seed')
    const statsBefore = await db.getUploadQueueStats()
    const partnerUrl = new URL(location.href)
    partnerUrl.searchParams.set('step', 'mtab-b')
    const opened =
      params.get('partner') === 'driver'
        ? ({} as WindowProxy)
        : window.open(partnerUrl.toString(), '_blank')
    let titles: string[] = []
    let sawFromB = false
    for (let attempt = 0; attempt < 40 && !sawFromB; attempt += 1) {
      await sleep(500)
      const rows = await db.getAll<{ title: string }>(
        'SELECT title FROM probe_items ORDER BY title',
      )
      titles = rows.map((r) => r.title)
      sawFromB = titles.includes('from-b')
    }
    const clientIdAfter = await db.getClientId()
    const statsAfter = await db.getUploadQueueStats()
    const tx = await db.getNextCrudTransaction()
    render({
      step,
      file: MTAB_DB,
      partnerOpened: opened !== null,
      clientId,
      clientIdAfter,
      sameClientId: clientIdAfter === clientId,
      queueBefore: statsBefore.count,
      queueAfter: statsAfter.count,
      sawFromB,
      titles,
      firstTx: {
        transactionId: tx?.transactionId ?? null,
        entries: plainEntries(tx?.crud ?? []),
      },
    })
    await db.close()
    return
  }

  if (step === 'mtab-b') {
    const db = await openDb(MTAB_DB)
    const clientId = await db.getClientId()
    await insertRow(db, 'mtab-b-row', 'from-b')
    const stats = await db.getUploadQueueStats()
    render({
      step,
      file: MTAB_DB,
      clientId,
      insertedFromB: true,
      queueCount: stats.count,
    })
    // Permanece aberta para a aba A observar; a aba parceira não é fechada.
    await sleep(30000)
    await db.close()
    return
  }

  if (step === 'upload-persist') {
    const mode = params.get('mode') ?? 'create'
    const db = new PowerSyncDatabase({
      schema: syncSchema,
      database: {
        dbFilename: 'task793-uploader-main.db',
        vfs: WASQLiteVFS.SimpleOpfsVFS,
        useWebWorker: true,
        enableMultiTabs: true,
      },
    })
    await db.init()
    const clientId = await db.getClientId()
    if (mode === 'create') {
      const insertCard = async (id: string, spaceId: string, title: string) =>
        db.execute(
          `INSERT INTO cards (id, space_id, type, title, body, created_by, created_at, updated_at)
           VALUES (?, ?, 'text', ?, '', 'user-browser-793', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
          [id, spaceId, title],
        )
      await insertCard('card-up-1', 'espaco-1', 'Upload 1')
      await db.writeTransaction(async (tx) => {
        await tx.execute(
          `INSERT INTO cards (id, space_id, type, title, body, created_by, created_at, updated_at)
           VALUES ('card-up-2', 'espaco-2', 'text', 'Upload 2', '', 'user-browser-793', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
        )
        await tx.execute(
          `INSERT INTO cards (id, space_id, type, title, body, created_by, created_at, updated_at)
           VALUES ('card-up-3', 'espaco-1', 'text', 'Upload 3', '', 'user-browser-793', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`,
        )
      })
      let handlerCalls = 0
      const result = await runUploadLoop({
        database: db,
        userId: 'user-browser-793',
        handler: async (request) => {
          handlerCalls += 1
          return { kind: 'accepted', operationId: request.operationId }
        },
      })
      const quarantine = (await listQuarantine(db)).map((row) => ({
        reason: row.reason,
        status: row.status,
        operationId: row.operation_id,
        hasEntries: row.entries_json !== null,
      }))
      const stats = await db.getUploadQueueStats()
      render({ step, mode, clientId, handlerCalls, result, quarantine, queueCount: stats.count })
    } else {
      const quarantine = await listQuarantine(db)
      const stats = await db.getUploadQueueStats()
      render({
        step,
        mode,
        clientId,
        expectedClientId: params.get('expectClientId'),
        sameClientId: clientId === params.get('expectClientId'),
        quarantineCount: quarantine.length,
        quarantineReasons: quarantine.map((row) => row.reason),
        queueCount: stats.count,
      })
    }
    await db.close()
    return
  }

  render({ step, error: `step desconhecido: ${step}` })
}

main().catch((error: unknown) => {
  render({
    step,
    error: error instanceof Error ? error.message : String(error),
    stack: error instanceof Error ? error.stack ?? null : null,
  })
})
