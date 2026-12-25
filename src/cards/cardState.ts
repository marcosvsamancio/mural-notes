import type { CardDatabase } from './cardMutations'

/**
 * Transições de estado. Cada UPDATE grava juntos os campos que o servidor
 * exige coerentes; o WHERE evita operação vazia ou transição inválida.
 */
export async function archiveCard(db: CardDatabase, id: string): Promise<void> {
  const now = new Date().toISOString()
  await db.execute(
    `UPDATE cards SET state = 'archived', archived_at = ?, updated_at = ?
     WHERE id = ? AND COALESCE(state, 'active') = 'active'`,
    [now, now, id],
  )
}

export async function unarchiveCard(db: CardDatabase, id: string): Promise<void> {
  await db.execute(
    `UPDATE cards SET state = 'active', archived_at = NULL, updated_at = ?
     WHERE id = ? AND state = 'archived'`,
    [new Date().toISOString(), id],
  )
}

export async function trashCard(db: CardDatabase, id: string): Promise<void> {
  const now = new Date().toISOString()
  await db.execute(
    `UPDATE cards SET previous_state = COALESCE(state, 'active'), state = 'trash',
       trashed_at = ?, updated_at = ?
     WHERE id = ? AND COALESCE(state, 'active') <> 'trash'`,
    [now, now, id],
  )
}

export async function restoreCard(db: CardDatabase, id: string): Promise<void> {
  await db.execute(
    `UPDATE cards SET state = previous_state, previous_state = NULL,
       trashed_at = NULL, updated_at = ?
     WHERE id = ? AND state = 'trash'`,
    [new Date().toISOString(), id],
  )
}

export async function setPinned(
  db: CardDatabase,
  id: string,
  pinned: boolean,
): Promise<void> {
  await db.execute('UPDATE cards SET is_pinned = ?, updated_at = ? WHERE id = ?', [
    pinned ? 1 : 0,
    new Date().toISOString(),
    id,
  ])
}

export async function setPriority(
  db: CardDatabase,
  id: string,
  priority: boolean,
): Promise<void> {
  await db.execute('UPDATE cards SET is_priority = ?, updated_at = ? WHERE id = ?', [
    priority ? 1 : 0,
    new Date().toISOString(),
    id,
  ])
}

/** Retenção padrão da Lixeira (dias). O servidor exclui após esse prazo. */
export const TRASH_RETENTION_DAYS = 30

/** Dias inteiros que faltam para a exclusão automática (mínimo 0). */
export function trashDaysLeft(trashedAt: string | null, now: Date = new Date()): number | null {
  if (!trashedAt) return null
  const start = new Date(trashedAt).getTime()
  if (Number.isNaN(start)) return null
  const left = Math.ceil(TRASH_RETENTION_DAYS - (now.getTime() - start) / 86_400_000)
  return Math.max(0, left)
}
