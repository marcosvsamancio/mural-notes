import type { Authenticator, MutationUploader } from '@powersync/web'
import { tryGetSupabaseClient } from '../auth/supabaseClient'
import {
  createPowerSyncDatabaseForUser,
  type PowerSyncDatabaseLike,
  type SyncStatusLike,
} from './powerSyncDatabase'
import { SupabaseAuthenticator } from './supabaseAuthenticator'
import {
  createMutationUploader,
  tryCreateDefaultUploadHandler,
  type UploaderDatabase,
} from './uploader'

export type {
  PowerSyncDatabaseLike,
  SyncStatusLike,
} from './powerSyncDatabase'

export type PowerSyncSyncState =
  | { kind: 'idle' }
  | { kind: 'not-configured'; userId: string; message: string }
  | { kind: 'connecting'; userId: string }
  | { kind: 'syncing'; userId: string }
  | { kind: 'synced'; userId: string }
  | { kind: 'offline'; userId: string; message: string }
  | { kind: 'error'; userId: string; message: string }

/** Mapeia o status bruto do SDK para o estado exibido pela interface. */
export function mapSyncStatus(
  status: SyncStatusLike,
  userId: string,
  isOnline: boolean,
): PowerSyncSyncState {
  if (status.downloadError) {
    return isOnline
      ? {
          kind: 'error',
          userId,
          message: 'Erro de sincronização. Tentando novamente…',
        }
      : {
          kind: 'offline',
          userId,
          message: 'Sem conexão. A sincronização será retomada ao reconectar.',
        }
  }
  if (status.downloading) {
    return { kind: 'syncing', userId }
  }
  if (status.hasSynced) {
    return { kind: 'synced', userId }
  }
  if (status.connected) {
    return { kind: 'syncing', userId }
  }
  return { kind: 'connecting', userId }
}

export function resolvePowerSyncEndpoint(
  env: Readonly<Record<string, string | undefined>>,
): string | null {
  const endpoint = env.VITE_POWERSYNC_URL?.trim()
  return endpoint ? endpoint : null
}

export interface PowerSyncServiceDependencies {
  endpoint: string | null
  createDatabase: (userId: string) => PowerSyncDatabaseLike
  createAuthenticator: (userId: string) => Authenticator
  /**
   * Constrói o uploader do usuário (ausente = download-only, como antes).
   * Recebe o banco recém-criado para o loop de upload da 7.9.8.
   */
  createUploader?:
    | ((userId: string, database: PowerSyncDatabaseLike) => MutationUploader)
    | undefined
  isOnline?: (() => boolean) | undefined
}

type StateListener = (state: PowerSyncSyncState) => void

function sameState(a: PowerSyncSyncState, b: PowerSyncSyncState): boolean {
  if (a.kind !== b.kind) {
    return false
  }
  if (a.kind === 'idle' || b.kind === 'idle') {
    return true
  }
  if (a.userId !== b.userId) {
    return false
  }
  const aMessage = 'message' in a ? a.message : undefined
  const bMessage = 'message' in b ? b.message : undefined
  return aMessage === bMessage
}

/**
 * Serviço central da conexão PowerSync (download-only), independente dos
 * componentes visuais.
 *
 * Garantias:
 * - uma única instância de banco ativa por vez, isolada pelo usuário;
 * - conexões duplicadas para o mesmo usuário são deduplicadas (inclusive sob
 *   React StrictMode, que monta os efeitos duas vezes);
 * - troca de usuário e logout passam por `disconnectAndClear` + `close` do
 *   banco anterior antes de criar o do novo usuário, serializados por uma
 *   fila interna — sem corrida entre conectar e limpar;
 * - erros de conexão/limpeza nunca mantêm referência ao banco anterior.
 */
export class PowerSyncService {
  readonly #endpoint: string | null
  readonly #createDatabase: (userId: string) => PowerSyncDatabaseLike
  readonly #createAuthenticator: (userId: string) => Authenticator
  readonly #createUploader:
    | ((userId: string, database: PowerSyncDatabaseLike) => MutationUploader)
    | undefined
  readonly #isOnline: () => boolean

  #state: PowerSyncSyncState = { kind: 'idle' }
  readonly #listeners = new Set<StateListener>()
  #database: PowerSyncDatabaseLike | null = null
  #unregisterStatusListener: (() => void) | null = null
  #currentUserId: string | null = null
  #activeConnect: { userId: string; promise: Promise<void> } | null = null
  #generation = 0
  #operationQueue: Promise<void> = Promise.resolve()

  constructor(deps: PowerSyncServiceDependencies) {
    this.#endpoint = deps.endpoint
    this.#createDatabase = deps.createDatabase
    this.#createAuthenticator = deps.createAuthenticator
    this.#createUploader = deps.createUploader
    this.#isOnline =
      deps.isOnline ??
      (() => typeof navigator === 'undefined' || navigator.onLine)
  }

  // Arrow property: pode ser passada sem bind ao useSyncExternalStore.
  getState = (): PowerSyncSyncState => {
    return this.#state
  }

  getDatabase(): PowerSyncDatabaseLike | null {
    return this.#database
  }

  subscribe = (listener: StateListener): (() => void) => {
    this.#listeners.add(listener)
    return () => {
      this.#listeners.delete(listener)
    }
  }

  /** Sincroniza o serviço com a sessão: conecta com usuário; limpa sem usuário. */
  syncUser(userId: string | null): Promise<void> {
    return userId === null
      ? this.closeCurrent()
      : this.connectForUser(userId)
  }

  connectForUser(userId: string): Promise<void> {
    if (this.#activeConnect?.userId === userId) {
      return this.#activeConnect.promise
    }
    // Sem atalho de "já conectado": a tarefa entra na fila serializada, para
    // que um logout ainda não processado não limpe um login recém-feito da
    // mesma conta. A tarefa interna reconhece o caso "já conectado".

    const promise = this.#enqueue(() => this.#connectForUserInternal(userId))
    this.#activeConnect = { userId, promise }
    const clearActive = () => {
      if (this.#activeConnect?.promise === promise) {
        this.#activeConnect = null
      }
    }
    void promise.then(clearActive, clearActive)
    return promise
  }

  /** Saída explícita: apaga a réplica e a fila de envio. */
  async disconnectAndClearCurrent(): Promise<void> {
    this.#activeConnect = null
    await this.#enqueue(() => this.#teardownCurrentDatabase(true))
  }

  /**
   * Sessão perdida ou troca de usuário: fecha sem apagar, para não perder o
   * que ainda não foi enviado. O arquivo é isolado por usuário.
   */
  async closeCurrent(): Promise<void> {
    this.#activeConnect = null
    await this.#enqueue(() => this.#teardownCurrentDatabase(false))
  }

  /** Quantidade de operações locais ainda não enviadas. */
  async pendingUploads(): Promise<number> {
    const database = this.#database as unknown as {
      getUploadQueueStats?: () => Promise<{ count: number }>
    } | null
    if (!database?.getUploadQueueStats) return 0
    return (await database.getUploadQueueStats()).count
  }

  #enqueue(task: () => Promise<void>): Promise<void> {
    const run = this.#operationQueue.then(task, task)
    this.#operationQueue = run.catch(() => undefined)
    return run
  }

  async #connectForUserInternal(userId: string): Promise<void> {
    if (this.#currentUserId === userId && this.#database) {
      return
    }

    if (this.#database || this.#currentUserId) {
      await this.#teardownCurrentDatabase(false)
    }

    if (this.#endpoint === null) {
      this.#setState({
        kind: 'not-configured',
        userId,
        message:
          'Sincronização não configurada (VITE_POWERSYNC_URL ausente).',
      })
      return
    }

    const generation = ++this.#generation
    this.#currentUserId = userId
    this.#setState({ kind: 'connecting', userId })

    let database: PowerSyncDatabaseLike | null = null
    try {
      database = this.#createDatabase(userId)
      this.#database = database

      await database.init()
      if (generation !== this.#generation) {
        return
      }

      this.#unregisterStatusListener = database.registerListener({
        statusChanged: (status) => {
          if (generation !== this.#generation) {
            return
          }
          this.#setState(mapSyncStatus(status, userId, this.#isOnline()))
        },
      })
      this.#setState(
        mapSyncStatus(database.currentStatus, userId, this.#isOnline()),
      )

      const upload = this.#createUploader?.(userId, database)
      await database.connect({
        powerSyncEndpoint: this.#endpoint,
        authenticator: this.#createAuthenticator(userId),
        ...(upload ? { upload } : {}),
      })

      if (generation !== this.#generation) {
        return
      }
      this.#setState(
        mapSyncStatus(database.currentStatus, userId, this.#isOnline()),
      )
    } catch {
      try {
        this.#unregisterStatusListener?.()
      } catch {
        // Apenas descartamos a referência; nada mais a liberar aqui.
      }
      this.#unregisterStatusListener = null
      if (database) {
        try {
          await database.close()
        } catch {
          // O banco com falha é descartado de qualquer forma.
        }
      }
      if (generation === this.#generation) {
        this.#database = null
        this.#currentUserId = null
        this.#setState({
          kind: 'error',
          userId,
          message: 'Erro ao conectar à sincronização.',
        })
      }
    }
  }

  async #teardownCurrentDatabase(clear: boolean): Promise<void> {
    this.#generation++
    const database = this.#database
    const unregister = this.#unregisterStatusListener
    this.#database = null
    this.#unregisterStatusListener = null
    this.#currentUserId = null
    this.#activeConnect = null

    try {
      unregister?.()
    } catch {
      // Segue para a limpeza mesmo se o listener falhar ao sair.
    }

    if (database) {
      if (clear) {
        try {
          // clearLocal: false preserva as tabelas localOnly (quarentena e
          // rejeições do uploader) no arquivo OPFS do próprio usuário; o
          // arquivo é isolado por usuário, então nada vaza entre contas.
          await database.disconnectAndClear({ soft: false, clearLocal: false })
        } catch {
          // Mesmo com falha na limpeza, a referência é descartada abaixo e o
          // próximo usuário abre o próprio banco: nunca há acesso cruzado.
        }
      } else {
        try {
          await database.disconnect()
        } catch {
          // O fechamento abaixo descarta a conexão.
        }
      }
      try {
        await database.close()
      } catch {
        // Idem: a instância é descartada independentemente do fechamento.
      }
    }

    this.#setState({ kind: 'idle' })
  }

  #setState(next: PowerSyncSyncState): void {
    if (sameState(this.#state, next)) {
      return
    }
    this.#state = next
    for (const listener of this.#listeners) {
      listener(next)
    }
  }
}

let defaultService: PowerSyncService | null = null

function resolveSupabaseClientForSync() {
  const { client, configError } = tryGetSupabaseClient()
  if (!client) {
    throw new Error(configError ?? 'Supabase não configurado.')
  }
  return client
}

/** Serviço singleton do aplicativo (uma instância por aba/processo). */
export function getDefaultPowerSyncService(): PowerSyncService {
  if (!defaultService) {
    const handler = tryCreateDefaultUploadHandler()
    defaultService = new PowerSyncService({
      endpoint: resolvePowerSyncEndpoint(import.meta.env),
      createDatabase: createPowerSyncDatabaseForUser,
      createAuthenticator: (userId) =>
        new SupabaseAuthenticator(resolveSupabaseClientForSync(), userId),
      // Sem Supabase configurado, o serviço permanece download-only.
      ...(handler
        ? {
            createUploader: (userId, database) =>
              createMutationUploader({
                database: database as unknown as UploaderDatabase,
                userId,
                handler,
              }),
          }
        : {}),
    })
  }
  return defaultService
}
