import { useEffect, useState } from 'react'
import {
  DndContext,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import type { PowerSyncDatabaseLike } from '../sync/powerSyncDatabase'
import type { CardDatabase } from './cardMutations'
import styles from '../pages/pages.module.css'
import {
  addItem,
  moveItem,
  reorderItems,
  type ReorderDatabase,
  removeItem,
  setItemChecked,
  setItemText,
  watchItems,
  type ListItem,
} from './listItems'

/** No mouse só a alça arrasta (não atrapalha selecionar texto). */
class HandleMouseSensor extends MouseSensor {
  static override activators = [
    {
      eventName: 'onMouseDown' as const,
      handler: ({ nativeEvent }: { nativeEvent: MouseEvent }) =>
        (nativeEvent.target as HTMLElement | null)?.closest('[data-drag-handle]') != null,
    },
  ]
}

function SortableItem({
  item,
  run,
  writer,
}: {
  item: ListItem
  run: (action: Promise<void>) => void
  writer: CardDatabase
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id: item.id })
  return (
    <li
      ref={setNodeRef}
      className={styles.listItem}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.6 : 1,
        touchAction: 'manipulation',
      }}
      {...attributes}
      {...listeners}
    >
      <span
        ref={setActivatorNodeRef}
        data-drag-handle
        className={styles.dragHandle}
        aria-label="Arraste para reordenar"
      >
        ⠿
      </span>
      <input
        type="checkbox"
        aria-label={`Marcar ${item.text}`}
        checked={item.is_checked === 1}
        onChange={(event) => run(setItemChecked(writer, item.id, event.target.checked))}
      />
      <input
        key={item.text}
        className={item.is_checked === 1 ? styles.itemDone : styles.itemText}
        aria-label="Texto do item"
        defaultValue={item.text}
        maxLength={2000}
        onBlur={(event) => {
          if (!event.target.value.trim()) event.target.value = item.text
          else run(setItemText(writer, item.id, event.target.value))
        }}
      />
      <button
        type="button"
        className={styles.itemRemove}
        aria-label={`Remover ${item.text}`}
        onClick={() => run(removeItem(writer, item.id))}
      >
        ×
      </button>
    </li>
  )
}

export function ListItems({
  database,
  cardId,
  spaceId,
}: {
  database: PowerSyncDatabaseLike
  cardId: string
  spaceId: string
}) {
  const [items, setItems] = useState<ListItem[]>([])
  const [draft, setDraft] = useState('')
  const [failed, setFailed] = useState(false)
  const writer = database as unknown as CardDatabase

  const sensors = useSensors(
    useSensor(HandleMouseSensor, { activationConstraint: { distance: 6 } }),
    // Toque: segurar o item por um instante antes de arrastar (rolagem livre).
    useSensor(TouchSensor, { activationConstraint: { delay: 300, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event
    if (!over || active.id === over.id) return
    const ids = items.map((i) => i.id)
    const ordered = moveItem(ids, ids.indexOf(String(active.id)), ids.indexOf(String(over.id)))
    setItems(ordered.map((id) => items.find((i) => i.id === id) as ListItem))
    run(reorderItems(database as unknown as ReorderDatabase, cardId, ids, ordered))
  }

  useEffect(() => watchItems(database, cardId, setItems), [database, cardId])

  function run(action: Promise<void>) {
    setFailed(false)
    action.catch(() => setFailed(true))
  }

  return (
    <div>
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={handleDragEnd}
      >
        <SortableContext items={items.map((i) => i.id)} strategy={verticalListSortingStrategy}>
          <ul className={styles.listItems}>
            {items.map((item) => (
              <SortableItem key={item.id} item={item} run={run} writer={writer} />
            ))}
          </ul>
        </SortableContext>
      </DndContext>
      <form
        className={styles.listItem}
        onSubmit={(event) => {
          event.preventDefault()
          run(addItem(writer, { cardId, spaceId, text: draft }))
          setDraft('')
        }}
      >
        <input
          className={styles.fieldInput}
          aria-label="Novo item"
          placeholder="Novo item"
          maxLength={2000}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
        />
        <button type="submit" className={styles.secondaryButton}>
          Adicionar
        </button>
      </form>
      {failed && (
        <p className={styles.errorText} role="alert">
          Não foi possível salvar o item neste dispositivo.
        </p>
      )}
    </div>
  )
}
