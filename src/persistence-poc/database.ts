import { PowerSyncDatabase, WASQLiteVFS } from '@powersync/web'
import { pocSchema, type TestRecord } from './schema'
import { probeOpfsAccess } from './storage-support'

export const DATABASE_FILENAME = 'mural-poc-v1.db'

/**
 * O VFS é escolhido explicitamente para impedir que o SDK caia em memória.
 * `vfs: 'auto'` não é usado nesta prova de conceito.
 */
export const CONFIGURED_VFS = WASQLiteVFS.SimpleOpfsVFS

let databasePromise: Promise<PowerSyncDatabase> | null = null

export function isOpfsAvailable(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.storage?.getDirectory === 'function'
  )
}

function assertPersistentEnvironment() {
  if (!window.isSecureContext) {
    throw new Error(
      'O banco local exige um contexto seguro (HTTPS ou localhost). Nenhum armazenamento em memória será usado como substituto.',
    )
  }

  if (!isOpfsAvailable()) {
    throw new Error(
      'OPFS indisponível neste navegador ou contexto. A prova de conceito não abre o banco e não usa memória como fallback.',
    )
  }

  if (typeof Worker === 'undefined') {
    throw new Error(
      'Web Workers indisponíveis. O VFS OPFS persistente do PowerSync não pode ser aberto sem worker.',
    )
  }
}

async function createDatabase(): Promise<PowerSyncDatabase> {
  assertPersistentEnvironment()

  if (!(await probeOpfsAccess())) {
    throw new Error(
      'O navegador expõe a API OPFS, mas negou acesso ao armazenamento. A prova de conceito não abre o banco e não usa memória como fallback.',
    )
  }

  const database = new PowerSyncDatabase({
    schema: pocSchema,
    database: {
      dbFilename: DATABASE_FILENAME,
      vfs: CONFIGURED_VFS,
      useWebWorker: true,
      enableMultiTabs: true,
    },
  })

  await database.init()
  return database
}

export function getPocDatabase(): Promise<PowerSyncDatabase> {
  if (!databasePromise) {
    databasePromise = createDatabase().catch((error: unknown) => {
      databasePromise = null
      throw error
    })
  }

  return databasePromise
}

export async function listTestRecords(): Promise<TestRecord[]> {
  const database = await getPocDatabase()

  return database.getAll<TestRecord>(
    'SELECT id, label, created_at FROM test_records ORDER BY created_at DESC',
  )
}

export async function createTestRecord(label: string): Promise<TestRecord> {
  const database = await getPocDatabase()
  const record: TestRecord = {
    id: crypto.randomUUID(),
    label,
    created_at: new Date().toISOString(),
  }

  await database.execute(
    'INSERT INTO test_records (id, label, created_at) VALUES (?, ?, ?)',
    [record.id, record.label, record.created_at],
  )

  return record
}

export async function deleteTestRecord(id: string): Promise<void> {
  const database = await getPocDatabase()
  await database.execute('DELETE FROM test_records WHERE id = ?', [id])
}
