import { closestCenter, DndContext, type DragEndEvent } from '@dnd-kit/core'
import { arrayMove, SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { useDragSensors } from '../cards/dragSensors'
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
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

function SortableRow({ id, name, children }: { id: string; name: string; children: ReactNode }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id })
  return (
    <div ref={setNodeRef} className={styles.formActions} {...attributes} {...listeners}
      style={{ transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.6 : 1, touchAction: 'manipulation' }}>
      <span ref={setActivatorNodeRef} data-drag-handle className={styles.dragHandle}
        aria-label={`Arraste para reordenar ${name}`}>⠿</span>
      {children}
    </div>
  )
}

export function LabelsSection() {
  const sensors = useDragSensors()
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

  // Ao soltar, renumera todas: corrige buracos e empates de posição.
  async function reorder({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return
    const ids = labels.map((l) => l.id)
    const order = arrayMove(ids, ids.indexOf(String(active.id)), ids.indexOf(String(over.id)))
    for (const [position, id] of order.entries()) {
      await run('UPDATE labels SET position = ? WHERE id = ? AND position IS NOT ?', [position, id, position])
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
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={(e) => void reorder(e)}>
        <SortableContext items={labels.map((l) => l.id)} strategy={verticalListSortingStrategy}>
      {labels.map((label) => (
        <SortableRow key={label.id} id={label.id} name={label.name}>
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
        </SortableRow>
      ))}
        </SortableContext>
      </DndContext>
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
