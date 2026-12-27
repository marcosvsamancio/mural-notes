import { useState } from 'react'
import styles from '../pages/pages.module.css'
import { readInboxMode, type InboxMode } from './useInbox'

export function InboxModeSetting() {
  const [mode, setMode] = useState(readInboxMode)
  function save(next: InboxMode) {
    setMode(next)
    try {
      localStorage.setItem('mural.inboxMode', JSON.stringify(next))
    } catch {
      // Sem armazenamento: volta ao padrão ao reabrir.
    }
  }
  return (
    <fieldset className={styles.cardForm}>
      <legend className={styles.formTitle}>Comportamento da Entrada</legend>
      <label>
        <input type="radio" name="inbox" checked={!mode.onlyNew} onChange={() => save({ ...mode, onlyNew: false })} />{' '}
        Mostrar as últimas atualizações
      </label>
      {!mode.onlyNew && (
        <select className={styles.fieldInput} aria-label="Período" value={mode.days}
          onChange={(e) => save({ ...mode, days: Number(e.target.value) })}>
          <option value={1}>1 dia</option>
          <option value={7}>7 dias</option>
          <option value={30}>30 dias</option>
        </select>
      )}
      <label>
        <input type="radio" name="inbox" checked={mode.onlyNew} onChange={() => save({ ...mode, onlyNew: true })} />{' '}
        Mostrar somente as novidades
      </label>
    </fieldset>
  )
}
