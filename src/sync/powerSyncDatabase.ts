import type { Authenticator, MutationUploader } from '@powersync/web'
import { PowerSyncDatabase, WASQLiteVFS } from '@powersync/web'
import { syncSchema } from './schema'

/** Subconjunto do status do SDK necessário para mapear o estado da UI. */
export interface SyncStatusLike {
  connected: boolean
  connecting: boolean
  downloading: boolean
  hasSynced?: boolean | undefined
  lastSyncedAt?: Date | undefined
  downloadProgress?:
    | {
        downloadedOperations: number
        totalOperations: number
        downloadedFraction: number
      }
    | null
    | undefined
  downloadError?: Error | undefined
}

/** Resultado mínimo de uma consulta observada (`QueryResult` do SDK). */
export interface QueryResultLike {
  array: Array<Record<string, unknown>>
}

export interface WatchHandlerLike {
  onResult: (result: QueryResultLike) => void
  onError?: (error: Error) => void
}

/**
 * Subconjunto do `PowerSyncDatabase` usado pelo serviço de sincronização.
 * O banco real satisfaz esta interface; os testes usam um dublê.
 */
export interface PowerSyncDatabaseLike {
  init: () => Promise<void>
  connect: (options: {
    powerSyncEndpoint: string
    authenticator: Authenticator
    upload?: MutationUploader
  }) => Promise<void>
  disconnect: () => Promise<void>
  disconnectAndClear: (options?: {
    soft?: boolean
    clearLocal?: boolean
  }) => Promise<void>
  close: () => Promise<void>
  /** Presentes no banco real; opcionais para não quebrar dublês de teste. */
  execute?: (sql: string, parameters?: unknown[]) => Promise<unknown>
  getNextCrudTransaction?: () => Promise<unknown>
  getClientId?: () => Promise<string>
  registerListener: (listener: {
    statusChanged?: (status: SyncStatusLike) => void
  }) => () => void
  getAll: <T>(sql: string, parameters?: unknown[]) => Promise<T[]>
  watchWithCallback: (
    sql: string,
    parameters: unknown[] | undefined,
    handler: WatchHandlerLike,
    options?: { signal?: AbortSignal },
  ) => void
  readonly currentStatus: SyncStatusLike
}

/**
 * Nome do arquivo SQLite local isolado por usuário. Contas diferentes nunca
 * compartilham o mesmo banco: o UUID do usuário autenticado faz parte do
 * nome, e caracteres não seguros para nome de arquivo são removidos.
 */
export function databaseFilenameForUser(userId: string): string {
  const safeUserId = userId.replace(/[^A-Za-z0-9-]/g, '')
  if (!safeUserId) {
    throw new Error('Identificador de usuário inválido para o banco local.')
  }
  return `mural-user-${safeUserId}.db`
}

/**
 * Cria (sem abrir) o banco PowerSync do usuário, com OPFS explícito — o
 * mesmo VFS já validado nas POCs, sem fallback para memória. Com
 * `enableMultiTabs`, múltiplas abas da mesma conta reutilizam o mesmo banco
 * por meio do mecanismo do SDK. A abertura (`init`) e a conexão são
 * responsabilidade do serviço de sincronização.
 */
export function createPowerSyncDatabaseForUser(
  userId: string,
): PowerSyncDatabase {
  return new PowerSyncDatabase({
    schema: syncSchema,
    database: {
      dbFilename: databaseFilenameForUser(userId),
      vfs: WASQLiteVFS.SimpleOpfsVFS,
      useWebWorker: true,
      enableMultiTabs: true,
    },
  })
}
