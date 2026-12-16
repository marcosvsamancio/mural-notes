import { PowerSyncDatabase, WASQLiteVFS } from '@powersync/web'
import { revocationPocSchema } from './schema'

/**
 * Banco próprio da prova. O nome não coincide com o banco do aplicativo nem
 * com o da prova de persistência (`mural-poc-v1.db`).
 */
export const REVOCATION_POC_DATABASE_FILENAME = 'mural-revogacao-poc-v1.db'

/**
 * VFS explícito para impedir fallback silencioso para memória: se o OPFS não
 * estiver disponível, a POC falha com mensagem clara em vez de fingir
 * persistência.
 */
export const REVOCATION_POC_VFS = WASQLiteVFS.SimpleOpfsVFS

let databasePromise: Promise<PowerSyncDatabase> | null = null

async function opfsIsAccessible(): Promise<boolean> {
  if (
    typeof navigator === 'undefined' ||
    typeof navigator.storage?.getDirectory !== 'function'
  ) {
    return false
  }

  try {
    await navigator.storage.getDirectory()
    return true
  } catch {
    return false
  }
}

async function assertPersistentEnvironment(): Promise<void> {
  if (typeof window === 'undefined' || !window.isSecureContext) {
    throw new Error(
      'A prova exige contexto seguro (HTTPS ou localhost). Nenhum banco em memória será usado como substituto.',
    )
  }

  if (typeof Worker === 'undefined') {
    throw new Error(
      'Web Workers indisponíveis. O VFS OPFS do PowerSync não pode ser aberto sem worker.',
    )
  }

  if (!(await opfsIsAccessible())) {
    throw new Error(
      'OPFS indisponível ou com acesso negado. A prova não abre o banco e não usa memória como fallback.',
    )
  }
}

async function createDatabase(): Promise<PowerSyncDatabase> {
  await assertPersistentEnvironment()

  const database = new PowerSyncDatabase({
    schema: revocationPocSchema,
    database: {
      dbFilename: REVOCATION_POC_DATABASE_FILENAME,
      vfs: REVOCATION_POC_VFS,
      useWebWorker: true,
      // Multi-abas fica desligado para que a prova tenha um único escritor e
      // não dependa de coordenação entre abas ao limpar o banco.
      enableMultiTabs: false,
    },
  })

  await database.init()
  return database
}

export function getRevocationPocDatabase(): Promise<PowerSyncDatabase> {
  if (!databasePromise) {
    databasePromise = createDatabase().catch((error: unknown) => {
      databasePromise = null
      throw error
    })
  }

  return databasePromise
}
