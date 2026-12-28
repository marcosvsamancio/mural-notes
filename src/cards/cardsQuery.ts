import type { PowerSyncDatabaseLike } from '../sync/powerSyncDatabase'
import type { CardRow } from '../sync/schema'

/**
 * Cartões visíveis do espaço atual: somente linhas cujo `space_id` é o do
 * espaço selecionado (cuja associação do usuário já foi resolvida pelo
 * `SpacesProvider`). O `space_id` é sempre parâmetro — nunca derivado de
 * texto da interface além da seleção feita pelo provider.
 */
export const CARDS_FOR_SPACE_SQL = `
  SELECT id, space_id, type, title, body, created_by, created_at, updated_at,
         state, previous_state, is_priority, is_pinned,
         archived_at, trashed_at, last_activity_at, url, link_description, starts_at, ends_at, start_date, end_date, location, notes,
         (SELECT group_concat(text, char(10)) FROM card_list_items i
          WHERE i.card_id = cards.id) AS items_text
  FROM cards
  WHERE space_id = ?
  ORDER BY COALESCE(is_priority, 0) DESC,
    julianday(COALESCE(last_activity_at, updated_at, created_at)) DESC, id ASC
`

type CardsDatabase = Pick<PowerSyncDatabaseLike, 'getAll' | 'watchWithCallback'>

export async function fetchCardsForSpace(
  database: CardsDatabase,
  spaceId: string,
): Promise<CardRow[]> {
  return database.getAll<CardRow>(CARDS_FOR_SPACE_SQL, [spaceId])
}

export interface WatchCardsHandlers {
  onCards: (cards: CardRow[]) => void
  onError?: (error: Error) => void
}

/**
 * Observa reativamente os cartões do espaço no banco já gerenciado pelo
 * PowerSyncService. Retorna a função de cancelamento (aborta o watcher).
 */
export function watchCardsForSpace(
  database: CardsDatabase,
  spaceId: string,
  handlers: WatchCardsHandlers,
): () => void {
  const controller = new AbortController()
  database.watchWithCallback(
    CARDS_FOR_SPACE_SQL,
    [spaceId],
    {
      onResult: (result) => {
        handlers.onCards(result.array as CardRow[])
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
