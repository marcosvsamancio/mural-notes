import type { PowerSyncDatabaseLike } from '../sync/powerSyncDatabase'
import type { CardDatabase } from './cardMutations'

export interface ListItem {
  id: string
  text: string
  is_checked: number
}

export const ITEMS_FOR_CARD_SQL = `
  SELECT id, text, is_checked FROM card_list_items
  WHERE card_id = ? ORDER BY position, created_at, id`

export function watchItems(
  database: Pick<PowerSyncDatabaseLike, 'watchWithCallback'>,
  cardId: string,
  onItems: (items: ListItem[]) => void,
): () => void {
  const controller = new AbortController()
  database.watchWithCallback(
    ITEMS_FOR_CARD_SQL,
    [cardId],
    { onResult: (result) => onItems(result.array as unknown as ListItem[]) },
    { signal: controller.signal },
  )
  return () => controller.abort()
}

export async function addItem(
  database: CardDatabase,
  input: { cardId: string; spaceId: string; text: string },
): Promise<void> {
  const text = input.text.trim()
  if (!text) return
  const now = new Date().toISOString()
  await database.execute(
    `INSERT INTO card_list_items
       (id, card_id, space_id, text, is_checked, position, created_at, updated_at)
     SELECT ?, ?, ?, ?, 0, COALESCE(MAX(position), -1) + 1, ?, ?
     FROM card_list_items WHERE card_id = ?`,
    [crypto.randomUUID(), input.cardId, input.spaceId, text, now, now, input.cardId],
  )
}

// As condições "<>" evitam PATCH vazio, que o servidor rejeita.
export async function setItemChecked(
  database: CardDatabase,
  id: string,
  checked: boolean,
): Promise<void> {
  const value = checked ? 1 : 0
  await database.execute(
    'UPDATE card_list_items SET is_checked = ? WHERE id = ? AND is_checked <> ?',
    [value, id, value],
  )
}

export async function setItemText(
  database: CardDatabase,
  id: string,
  text: string,
): Promise<void> {
  const value = text.trim()
  if (!value) return
  await database.execute(
    'UPDATE card_list_items SET text = ? WHERE id = ? AND text <> ?',
    [value, id, value],
  )
}

export async function removeItem(database: CardDatabase, id: string): Promise<void> {
  await database.execute('DELETE FROM card_list_items WHERE id = ?', [id])
}

export interface ReorderDatabase {
  writeTransaction: <T>(
    fn: (tx: { execute: (sql: string, parameters?: unknown[]) => Promise<unknown> }) => Promise<T>,
  ) => Promise<T>
}

/** Move um elemento de lugar, sem alterar o array original. */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list]
  const [moved] = next.splice(from, 1)
  if (moved === undefined || to < 0 || to > next.length) return [...list]
  next.splice(to, 0, moved)
  return next
}

/**
 * Grava a nova ordem completa numa única transação. O servidor exige que as
 * entradas declarem a lista inteira em `_metadata`; só mudam as linhas cuja
 * posição realmente muda (UPDATE sem mudança não gera entrada).
 */
export async function reorderItems(
  database: ReorderDatabase,
  cardId: string,
  currentIds: readonly string[],
  orderedIds: readonly string[],
): Promise<void> {
  if (
    orderedIds.length !== currentIds.length ||
    new Set(orderedIds).size !== orderedIds.length ||
    orderedIds.some((id) => !currentIds.includes(id))
  ) {
    throw new Error('Ordem inválida.')
  }
  const metadata = JSON.stringify({
    kind: 'list-reorder',
    cardId,
    orderedItemIds: orderedIds,
  })
  await database.writeTransaction(async (tx) => {
    for (const [index, id] of orderedIds.entries()) {
      await tx.execute(
        'UPDATE card_list_items SET position = ?, _metadata = ? WHERE id = ? AND position <> ?',
        [index, metadata, id, index],
      )
    }
  })
}
