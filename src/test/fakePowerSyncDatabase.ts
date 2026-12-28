import { vi, type Mock } from 'vitest'
import type {
  PowerSyncDatabaseLike,
  SyncStatusLike,
  WatchHandlerLike,
} from '../sync/powerSyncDatabase'
import type { CardRow, SpaceRow } from '../sync/schema'

export interface FakePowerSyncDatabaseOptions {
  connectError?: Error | null
  disconnectAndClearErrorForUserId?: string | null
  spacesByUser?: Record<string, SpaceRow[]>
  spaceMembersCount?: number
  cardsCount?: number
  cardsBySpace?: Record<string, CardRow[]>
  getAllError?: Error | null
}

type StatusListener = (status: SyncStatusLike) => void

export class FakePowerSyncDatabase implements PowerSyncDatabaseLike {
  readonly userId: string
  readonly #options: FakePowerSyncDatabaseOptions
  readonly #events: string[]

  readonly #cards: CardRow[] = []

  constructor(
    userId: string,
    options: FakePowerSyncDatabaseOptions,
    events: string[],
  ) {
    this.userId = userId
    this.#options = options
    this.#events = events
    for (const rows of Object.values(options.cardsBySpace ?? {})) {
      this.#cards.push(...rows)
    }
  }

  #cardsForSpace(spaceId: string): CardRow[] {
    return this.#cards.filter((card) => card.space_id === spaceId)
  }

  #notifyCardWatchers(): void {
    for (const watcher of this.watchers) {
      if (!watcher.sql.includes('FROM cards')) continue
      const spaceId =
        typeof watcher.parameters[0] === 'string' ? watcher.parameters[0] : ''
      watcher.handler.onResult({ array: this.#cardsForSpace(spaceId) })
    }
  }
  currentStatus: SyncStatusLike = {
    connected: false,
    connecting: false,
    downloading: false,
  }

  readonly listeners = new Set<StatusListener>()
  readonly unregisterStatusListener: Mock = vi.fn()

  readonly init: Mock = vi.fn(async () => {
    this.#events.push(`init:${this.userId}`)
  })

  readonly connect: Mock = vi.fn(
    async (options: { powerSyncEndpoint: string }) => {
      void options
      this.#events.push(`connect:${this.userId}`)
      if (this.#options.connectError) {
        throw this.#options.connectError
      }
      this.emitStatus({
        connected: true,
        connecting: false,
        downloading: false,
        hasSynced: true,
      })
    },
  )

  readonly disconnectAndClear: Mock = vi.fn(
    async (options?: { soft?: boolean; clearLocal?: boolean }) => {
      void options
      this.#events.push(`disconnectAndClear:${this.userId}`)
      if (
        this.#options.disconnectAndClearErrorForUserId === this.userId
      ) {
        throw new Error('Falha simulada na limpeza')
      }
    },
  )

  readonly disconnect: Mock = vi.fn(async () => {
    this.#events.push(`disconnect:${this.userId}`)
  })

  readonly close: Mock = vi.fn(async () => {
    this.#events.push(`close:${this.userId}`)
  })

  readonly execute: Mock = vi.fn(
    async (sql: string, parameters?: unknown[]) => {
      if (sql.includes('INSERT INTO cards')) {
        const [id, space_id, title, body, created_by, created_at, updated_at] =
          parameters as [string, string, string, string, string, string, string]
        this.#cards.push({
          id,
          space_id,
          type: 'text',
          title,
          body,
          created_by,
          created_at,
          updated_at,
          state: 'active',
          previous_state: null,
          is_priority: 0,
          is_pinned: 0,
          archived_at: null,
          trashed_at: null,
          last_activity_at: updated_at,
          url: null,
          link_description: null,
          starts_at: null,
          ends_at: null,
          start_date: null,
          end_date: null,
          location: null,
          notes: null,
        })
        this.#notifyCardWatchers()
      } else if (sql.includes('UPDATE cards')) {
        const [title, body, updated_at, id] = parameters as [
          string,
          string,
          string,
          string,
        ]
        const card = this.#cards.find((c) => c.id === id)
        if (card) {
          card.title = title
          card.body = body
          card.updated_at = updated_at
        }
        this.#notifyCardWatchers()
      } else if (sql.includes('DELETE FROM cards')) {
        const [id] = parameters as [string]
        const index = this.#cards.findIndex((c) => c.id === id)
        if (index >= 0) this.#cards.splice(index, 1)
        this.#notifyCardWatchers()
      }
      return undefined
    },
  )

  readonly getNextCrudTransaction: Mock = vi.fn(async () => null)

  readonly getClientId: Mock = vi.fn(async () => 'fake-client-id')

  registerListener(listener: {
    statusChanged?: (status: SyncStatusLike) => void
  }): () => void {
    if (listener.statusChanged) {
      this.listeners.add(listener.statusChanged)
    }
    return () => {
      this.unregisterStatusListener()
      if (listener.statusChanged) {
        this.listeners.delete(listener.statusChanged)
      }
    }
  }

  emitStatus(status: SyncStatusLike): void {
    this.currentStatus = status
    for (const listener of this.listeners) {
      listener(status)
    }
  }

  readonly watchers: Array<{
    sql: string
    parameters: unknown[]
    handler: WatchHandlerLike
    signal?: AbortSignal | undefined
  }> = []

  readonly getAll: Mock = vi.fn(
    async (sql: string, parameters?: unknown[]) => {
      if (this.#options.getAllError) {
        throw this.#options.getAllError
      }
      const userId = typeof parameters?.[0] === 'string' ? parameters[0] : ''
      const spaces = this.#spacesForUser(userId)
      if (sql.includes('COUNT(*)')) {
        if (sql.includes('FROM space_members')) {
          return [{ n: this.#options.spaceMembersCount ?? spaces.length }]
        }
        if (sql.includes('FROM cards')) {
          return [{ n: this.#options.cardsCount ?? 0 }]
        }
        const totalSpaces = userId
          ? spaces.length
          : Object.values(this.#options.spacesByUser ?? {}).reduce(
              (total, rows) => total + rows.length,
              0,
            )
        return [{ n: totalSpaces }]
      }
      if (sql.includes('FROM cards')) {
        const spaceId = typeof parameters?.[0] === 'string' ? parameters[0] : ''
        return spaceId ? this.#cardsForSpace(spaceId) : [...this.#cards]
      }
      return spaces
    },
  )

  readonly watchWithCallback: Mock = vi.fn(
    (
      sql: string,
      parameters: unknown[] | undefined,
      handler: WatchHandlerLike,
      options?: { signal?: AbortSignal | undefined },
    ) => {
      const watcher = {
        sql,
        parameters: parameters ?? [],
        handler,
        signal: options?.signal,
      }
      this.watchers.push(watcher)

      const remove = () => {
        const index = this.watchers.indexOf(watcher)
        if (index >= 0) {
          this.watchers.splice(index, 1)
        }
      }
      options?.signal?.addEventListener('abort', remove, { once: true })

      if (this.#options.getAllError) {
        handler.onError?.(this.#options.getAllError)
        return
      }

      const userId =
        typeof parameters?.[0] === 'string' ? parameters[0] : ''
      if (sql.includes('FROM cards')) {
        handler.onResult({ array: this.#cardsForSpace(userId) })
      } else {
        handler.onResult({ array: this.#spacesForUser(userId) })
      }
    },
  )

  emitSpacesForUser(userId: string, spaces: SpaceRow[]): void {
    this.#options.spacesByUser = {
      ...(this.#options.spacesByUser ?? {}),
      [userId]: spaces,
    }
    for (const watcher of [...this.watchers]) {
      if (watcher.sql.includes('FROM cards')) continue
      if (watcher.parameters[0] === userId && !watcher.signal?.aborted) {
        watcher.handler.onResult({ array: spaces })
      }
    }
  }

  #spacesForUser(userId: string): SpaceRow[] {
    return this.#options.spacesByUser?.[userId] ?? []
  }
}

export interface FakeDatabaseFactory {
  factory: (userId: string) => FakePowerSyncDatabase
  created: FakePowerSyncDatabase[]
  events: string[]
  options: FakePowerSyncDatabaseOptions
}

export function createFakeDatabaseFactory(
  options: FakePowerSyncDatabaseOptions = {},
): FakeDatabaseFactory {
  const created: FakePowerSyncDatabase[] = []
  const events: string[] = []

  const factory = (userId: string) => {
    events.push(`create:${userId}`)
    const database = new FakePowerSyncDatabase(userId, options, events)
    created.push(database)
    return database
  }

  return { factory, created, events, options }
}
