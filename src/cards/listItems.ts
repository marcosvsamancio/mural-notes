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
