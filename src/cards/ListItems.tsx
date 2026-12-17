import { useEffect, useState } from 'react'
import type { PowerSyncDatabaseLike } from '../sync/powerSyncDatabase'
import type { CardDatabase } from './cardMutations'
import styles from '../pages/pages.module.css'
import {
  addItem,
  removeItem,
  setItemChecked,
  setItemText,
  watchItems,
  type ListItem,
} from './listItems'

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

  useEffect(() => watchItems(database, cardId, setItems), [database, cardId])

  function run(action: Promise<void>) {
    setFailed(false)
    action.catch(() => setFailed(true))
  }

  return (
    <div>
      <ul className={styles.listItems}>
        {items.map((item) => (
          <li key={item.id} className={styles.listItem}>
            <input
              type="checkbox"
              aria-label={`Marcar ${item.text}`}
              checked={item.is_checked === 1}
              onChange={(event) =>
                run(setItemChecked(writer, item.id, event.target.checked))
              }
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
        ))}
      </ul>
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
