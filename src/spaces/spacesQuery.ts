import type { PowerSyncDatabaseLike } from '../sync/powerSyncDatabase'
import type { SpaceRow } from '../sync/schema'

/**
 * Espaços visíveis para o usuário autenticado: interseção de `spaces` com a
 * sua linha em `space_members` (a mesma fonte de autorização das Sync
 * Streams). O user_id é sempre o UUID da sessão Supabase, passado como
 * parâmetro — nunca um valor vindo da interface.
 * Ordenação estável: nome (sem diferenciar caixa) e, em empate, id.
 */
export const SPACES_FOR_USER_SQL = `
  SELECT s.id, s.name, s.created_by, s.created_at
  FROM spaces AS s
  INNER JOIN space_members AS m
    ON m.space_id = s.id
  WHERE m.user_id = ?
  ORDER BY s.name COLLATE NOCASE ASC, s.id ASC
`

export const SPACE_COUNTS_SQL = {
  spaces: 'SELECT COUNT(*) AS n FROM spaces',
  spaceMembers: 'SELECT COUNT(*) AS n FROM space_members',
  cards: 'SELECT COUNT(*) AS n FROM cards',
  spacesList: 'SELECT id, name FROM spaces ORDER BY name COLLATE NOCASE ASC, id ASC',
} as const

type SpacesDatabase = Pick<
  PowerSyncDatabaseLike,
  'getAll' | 'watchWithCallback'
>

export async function fetchSpacesForUser(
  database: SpacesDatabase,
  userId: string,
): Promise<SpaceRow[]> {
  return database.getAll<SpaceRow>(SPACES_FOR_USER_SQL, [userId])
}

export interface WatchSpacesHandlers {
  onSpaces: (spaces: SpaceRow[]) => void
  onError?: (error: Error) => void
}

/**
 * Observa reativamente os espaços do usuário no banco já gerenciado pelo
 * PowerSyncService. Retorna a função de cancelamento (aborta o watcher);
 * deve ser chamada na limpeza de quem assina.
 */
export function watchSpacesForUser(
  database: SpacesDatabase,
  userId: string,
  handlers: WatchSpacesHandlers,
): () => void {
  const controller = new AbortController()

  database.watchWithCallback(
    SPACES_FOR_USER_SQL,
    [userId],
    {
      onResult: (result) => {
        handlers.onSpaces(result.array as SpaceRow[])
      },
      onError: (error: Error) => {
        handlers.onError?.(error)
      },
    },
    { signal: controller.signal },
  )

  return () => {
    controller.abort()
  }
}
