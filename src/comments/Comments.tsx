import { useEffect, useState, type FormEvent } from 'react'
import { useProfiles } from '../profiles/profiles'
import type { CardDatabase } from '../cards/cardMutations'
import type { PowerSyncDatabaseLike } from '../sync/powerSyncDatabase'
import { useSync } from '../sync/sync-context'
import styles from '../pages/pages.module.css'

type Comment = { id: string; author_id: string; body: string; created_at: string }

export function Comments({ cardId, spaceId, readOnly = false }: {
  cardId: string; spaceId: string; readOnly?: boolean
}) {
  const database = useSync().service.getDatabase()
  const { userId, names } = useProfiles()
  const [comments, setComments] = useState<Comment[]>([])
  const [text, setText] = useState('')
  const [error, setError] = useState(false)

  useEffect(() => {
    if (!database) return
    const controller = new AbortController()
    ;(database as PowerSyncDatabaseLike).watchWithCallback(
      'SELECT id, author_id, body, created_at FROM comments WHERE card_id = ? ORDER BY julianday(created_at), id',
      [cardId],
      { onResult: (r) => setComments((r.array ?? []) as Comment[]) },
      { signal: controller.signal },
    )
    return () => controller.abort()
  }, [database, cardId])

  async function run(sql: string, params: unknown[]) {
    setError(false)
    try {
      await (database as unknown as CardDatabase).execute(sql, params)
      return true
    } catch {
      setError(true)
      return false
    }
  }

  async function send(event: FormEvent) {
    event.preventDefault()
    const body = text.trim()
    if (!body || !userId) return
    const ok = await run(
      'INSERT INTO comments (id, card_id, space_id, author_id, body, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      [crypto.randomUUID(), cardId, spaceId, userId, body, new Date().toISOString()],
    )
    if (ok) setText('')
  }

  if (readOnly && !comments.length) return null

  return (
    <details>
      <summary>Comentários{comments.length ? ` (${comments.length})` : ''}</summary>
      {comments.map((c) => (
        <div key={c.id}>
          <p className={styles.description}>
            {c.author_id === userId ? 'Você' : (names[c.author_id] ?? 'Outra pessoa')} ·{' '}
            {new Date(c.created_at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}
          </p>
          <p className={styles.cardBody}>{c.body}</p>
          {!readOnly && c.author_id === userId && (
            <button type="button" className={styles.secondaryButton}
              onClick={() => {
                if (window.confirm('Excluir este comentário?')) void run('DELETE FROM comments WHERE id = ?', [c.id])
              }}>
              Excluir comentário
            </button>
          )}
        </div>
      ))}
      {!readOnly && (
      <form onSubmit={(e) => void send(e)}>
        <textarea className={styles.fieldInput} aria-label="Novo comentário" rows={2} maxLength={10000}
          value={text} onChange={(e) => setText(e.target.value)} />
        <button type="submit" className={styles.secondaryButton} disabled={!text.trim()}>Comentar</button>
      </form>
      )}
      {error && <p role="alert" className={styles.errorText}>Não foi possível salvar neste dispositivo.</p>}
    </details>
  )
}
