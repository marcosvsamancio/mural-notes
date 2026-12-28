import { useState, type FormEvent } from 'react'
import type { CardDatabase } from '../cards/cardMutations'
import styles from '../pages/pages.module.css'
import type { CardRow } from '../sync/schema'
import { useSync } from '../sync/sync-context'
import { toInstant, wallTime } from './eventTime'

export function EventForm({ card, spaceId, userId, timeZone, onDone, onCreated }: {
  card?: CardRow | undefined; spaceId: string; userId: string; timeZone: string; onDone: () => void
  onCreated?: (cardId: string) => Promise<void>
}) {
  const database = useSync().service.getDatabase() as unknown as CardDatabase | null
  const start = card?.starts_at ? wallTime(card.starts_at, timeZone) : ''
  const end = card?.ends_at ? wallTime(card.ends_at, timeZone) : ''
  const [title, setTitle] = useState(card?.title ?? '')
  const [allDay, setAllDay] = useState(!!card?.start_date)
  const [date, setDate] = useState(card?.start_date ?? start.slice(0, 10))
  const [endDate, setEndDate] = useState(card?.end_date ?? end.slice(0, 10))
  const [time, setTime] = useState(start.slice(11))
  const [endTime, setEndTime] = useState(end.slice(11))
  const [location, setLocation] = useState(card?.location ?? '')
  const [notes, setNotes] = useState(card?.notes ?? '')
  const [error, setError] = useState('')

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!database) return
    if (!title.trim() || !date || (!allDay && !time)) return setError('Informe título, data e horário.')
    const last = endDate || date
    const startsAt = allDay ? null : toInstant(`${date}T${time}`, timeZone)
    const endsAt = !allDay && endTime ? toInstant(`${last}T${endTime}`, timeZone) : null
    if (allDay ? last < date : !!endsAt && endsAt < startsAt!) return setError('O término é antes do início.')
    const now = new Date().toISOString()
    const values = [title.trim(), startsAt, endsAt, allDay ? date : null, allDay ? last : null,
      location.trim() || null, notes.trim() || null, now]
    try {
      if (card) {
        await database.execute(
          'UPDATE cards SET title = ?, starts_at = ?, ends_at = ?, start_date = ?, end_date = ?, location = ?, notes = ?, updated_at = ? WHERE id = ?',
          [...values, card.id])
      } else {
        const id = crypto.randomUUID()
        await database.execute(
          `INSERT INTO cards (title, starts_at, ends_at, start_date, end_date, location, notes, updated_at, id, space_id, type, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'event', ?, ?)`,
          [...values, id, spaceId, userId, now])
        await onCreated?.(id)
      }
      onDone()
    } catch {
      setError('Não foi possível salvar neste dispositivo.')
    }
  }

  const field = (label: string, type: string, value: string, set: (v: string) => void, max?: number) => (
    <label className={styles.fieldLabel}>
      {label}
      <input className={styles.fieldInput} type={type} value={value} maxLength={max}
        onChange={(e) => set(e.target.value)} />
    </label>
  )

  return (
    <form className={styles.cardForm} onSubmit={(e) => void submit(e)}>
      <h2 className={styles.formTitle}>{card ? 'Editar evento' : 'Novo evento'}</h2>
      {field('Título', 'text', title, setTitle, 200)}
      <label>
        <input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} /> Dia inteiro
      </label>
      {field('Data', 'date', date, setDate)}
      {!allDay && field('Início', 'time', time, setTime)}
      {field('Data final (opcional)', 'date', endDate, setEndDate)}
      {!allDay && field('Término (opcional)', 'time', endTime, setEndTime)}
      {field('Local (opcional)', 'text', location, setLocation, 2000)}
      {field('Observações (opcional)', 'text', notes, setNotes, 2000)}
      {error && <p role="alert" className={styles.errorText}>{error}</p>}
      <div className={styles.formActions}>
        <button type="submit" className={styles.primaryButton}>Salvar evento</button>
        <button type="button" className={styles.secondaryButton} onClick={onDone}>Cancelar</button>
      </div>
    </form>
  )
}
