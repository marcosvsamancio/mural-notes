import { useEffect, useState, type FormEvent } from 'react'
import type { CardDatabase } from '../cards/cardMutations'
import type { PowerSyncDatabaseLike } from '../sync/powerSyncDatabase'
import { useSpaces } from '../spaces/spaces-context'
import { useSync } from '../sync/sync-context'
import styles from '../pages/pages.module.css'

export type Label = { id: string; name: string; color: string | null }
type Link = { card_id: string; label_id: string }

function useRows<T>(sql: string, spaceId: string | null): T[] {
  const database = useSync().service.getDatabase()
  const [state, setState] = useState<{ spaceId: string | null; rows: T[] }>({ spaceId: null, rows: [] })
  useEffect(() => {
    if (!database || !spaceId) return
    const controller = new AbortController()
    ;(database as PowerSyncDatabaseLike).watchWithCallback(
      sql,
      [spaceId],
      { onResult: (r) => setState({ spaceId, rows: (r.array ?? []) as T[] }) },
      { signal: controller.signal },
    )
    return () => controller.abort()
  }, [database, spaceId, sql])
  return state.spaceId === spaceId ? state.rows : []
}

// eslint-disable-next-line react-refresh/only-export-components
export function useLabels(spaceId: string | null) {
  const labels = useRows<Label>('SELECT id, name, color FROM labels WHERE space_id = ? ORDER BY position, name', spaceId)
  const links = useRows<Link>('SELECT card_id, label_id FROM card_labels WHERE space_id = ?', spaceId)
  return { labels, links }
}

export function LabelName({ label }: { label: Label }) {
  return (
    <span>
      <span aria-hidden="true" style={{ color: label.color ?? 'currentColor' }}>● </span>
      {label.name}
    </span>
  )
}

export function CardLabels({ cardId, spaceId, labels, links }: {
  cardId: string; spaceId: string; labels: Label[]; links: Link[]
}) {
  const database = useSync().service.getDatabase() as unknown as CardDatabase | null
  const [error, setError] = useState(false)
  const selected = new Set(links.filter((l) => l.card_id === cardId).map((l) => l.label_id))
  if (!labels.length) return null

  async function toggle(labelId: string) {
    setError(false)
    try {
      if (selected.has(labelId)) {
        await database?.execute('DELETE FROM card_labels WHERE card_id = ? AND label_id = ?', [cardId, labelId])
      } else {
        await database?.execute(
          'INSERT INTO card_labels (id, card_id, label_id, space_id, created_at) VALUES (?, ?, ?, ?, ?)',
          [crypto.randomUUID(), cardId, labelId, spaceId, new Date().toISOString()],
        )
      }
    } catch {
      setError(true)
    }
  }

  return (
    <details>
      <summary>
        {selected.size
          ? labels.filter((l) => selected.has(l.id)).map((l) => <span key={l.id}><LabelName label={l} /> </span>)
          : 'Etiquetas'}
      </summary>
      {labels.map((label) => (
        <label key={label.id} style={{ display: 'block', minHeight: 32 }}>
          <input type="checkbox" checked={selected.has(label.id)} onChange={() => void toggle(label.id)} />{' '}
          <LabelName label={label} />
        </label>
      ))}
      {error && <p role="alert" className={styles.errorText}>Não foi possível salvar neste dispositivo.</p>}
    </details>
  )
}

export function LabelsSection() {
  const database = useSync().service.getDatabase() as unknown as CardDatabase | null
  const spaceId = useSpaces().currentSpace?.id ?? null
  const { labels } = useLabels(spaceId)
  const [name, setName] = useState('')
  const [color, setColor] = useState('#4a7bd0')
  const [error, setError] = useState<string | null>(null)
  if (!spaceId) return null

  async function run(sql: string, params: unknown[]) {
    setError(null)
    try {
      await database?.execute(sql, params)
    } catch {
      setError('Não foi possível salvar neste dispositivo.')
    }
  }

  // Renumera todas: corrige buracos e empates de posição.
  async function move(index: number, step: -1 | 1) {
    const order = labels.map((l) => l.id)
    const [id = ''] = order.splice(index, 1)
    order.splice(index + step, 0, id)
    for (const [position, labelId] of order.entries()) {
      await run('UPDATE labels SET position = ? WHERE id = ? AND position IS NOT ?', [position, labelId, position])
    }
  }

  async function create(event: FormEvent) {
    event.preventDefault()
    const clean = name.trim()
    if (!clean) return setError('Informe um nome.')
    const now = new Date().toISOString()
    await run(
      'INSERT INTO labels (id, space_id, name, color, position, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [crypto.randomUUID(), spaceId, clean, color, labels.length, now, now],
    )
    setName('')
  }

  return (
    <section className={styles.cardForm} aria-labelledby="etiquetas-title">
      <h2 id="etiquetas-title" className={styles.formTitle}>Etiquetas</h2>
      {labels.map((label, index) => (
        <div key={label.id} className={styles.formActions}>
          <button type="button" className={styles.secondaryButton} aria-label={`Subir ${label.name}`}
            disabled={index === 0} onClick={() => void move(index, -1)}>↑</button>
          <button type="button" className={styles.secondaryButton} aria-label={`Descer ${label.name}`}
            disabled={index === labels.length - 1} onClick={() => void move(index, 1)}>↓</button>
          <input type="color" aria-label={`Cor de ${label.name}`} value={label.color ?? '#4a7bd0'}
            onChange={(e) => void run('UPDATE labels SET color = ? WHERE id = ? AND color IS NOT ?', [e.target.value, label.id, e.target.value])} />
          <input key={label.name} className={styles.fieldInput} aria-label={`Nome de ${label.name}`} defaultValue={label.name} maxLength={60}
            onBlur={(e) => {
              const next = e.target.value.trim()
              if (next) void run('UPDATE labels SET name = ? WHERE id = ? AND name <> ?', [next, label.id, next])
              else e.target.value = label.name
            }} />
          <button type="button" className={styles.secondaryButton}
            onClick={() => {
              if (window.confirm(`Excluir a etiqueta “${label.name}”? Os cartões não serão excluídos.`))
                void run('DELETE FROM labels WHERE id = ?', [label.id])
            }}>
            Excluir
          </button>
        </div>
      ))}
      <form className={styles.formActions} onSubmit={(e) => void create(e)}>
        <input type="color" aria-label="Cor da nova etiqueta" value={color} onChange={(e) => setColor(e.target.value)} />
        <input className={styles.fieldInput} aria-label="Nome da nova etiqueta" placeholder="Nova etiqueta" value={name} maxLength={60}
          onChange={(e) => setName(e.target.value)} />
        <button type="submit" className={styles.primaryButton}>Criar etiqueta</button>
      </form>
      {error && <p role="alert" className={styles.errorText}>{error}</p>}
    </section>
  )
}
