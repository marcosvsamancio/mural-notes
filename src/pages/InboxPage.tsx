import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { eventTime, groupEvents, type Row } from '../inbox/events'
import { readInboxMode, useInbox } from '../inbox/useInbox'
import { useProfiles } from '../profiles/profiles'
import styles from './pages.module.css'

const PHRASES: Record<string, string> = {
  created: 'criou o cartão', edited: 'editou o cartão', commented: 'comentou no cartão',
  archived: 'arquivou o cartão', unarchived: 'desarquivou o cartão', deleted: 'excluiu o cartão',
  restored: 'restaurou o cartão', priority_on: 'marcou como Prioridade', priority_off: 'removeu a Prioridade de',
  label_created: 'criou a etiqueta', label_edited: 'editou a etiqueta', label_deleted: 'excluiu a etiqueta',
}

function ago(at: number, now: number) {
  const minutes = Math.floor((now - at) / 60000)
  if (minutes < 1) return 'agora'
  if (minutes < 60) return `há ${minutes} min`
  if (minutes < 1440) return `há ${Math.floor(minutes / 60)} h`
  return `há ${Math.floor(minutes / 1440)} d`
}

function target(row: Row) {
  if (row.kind.startsWith('label_')) return '/ajustes'
  if (row.kind === 'archived' || row.kind === 'deleted') return `/arquivo#cartao-${row.card_id}`
  return `/#cartao-${row.card_id}`
}

export function InboxPage() {
  const { userId, events, seenAt, markSeen } = useInbox()
  const { names } = useProfiles()
  const [mode] = useState(readInboxMode)
  const [openedAt] = useState(() => Date.now())
  // O que era novo ao abrir continua destacado até sair da tela.
  const [baseline, setBaseline] = useState<number>()
  if (baseline === undefined && seenAt !== undefined) setBaseline(seenAt)

  useEffect(() => {
    if (baseline === undefined || !events.length) return
    markSeen(Math.max(...events.map((e) => eventTime(e.created_at))))
  }, [baseline, events, markSeen])

  const isNew = (actor: string, at: number) => baseline !== undefined && actor !== userId && at > baseline
  const since = openedAt - mode.days * 86400000
  const rows = groupEvents(
    events.filter((e) =>
      mode.onlyNew ? isNew(e.actor_id, eventTime(e.created_at)) : eventTime(e.created_at) >= since,
    ),
  )

  return (
    <section className={styles.page}>
      <h1 className={styles.title}>Entrada</h1>
      {baseline !== undefined && rows.length === 0 && (
        <>
          <p className={styles.description}>Nada novo por aqui</p>
          <div className={styles.formActions}>
            {([['text', 'Novo texto'], ['list', 'Nova lista'], ['link', 'Novo link'], ['event', 'Novo evento']] as const).map(([kind, label]) => (
              <Link key={kind} className={styles.secondaryButton} to="/" state={{ create: kind }}>{label}</Link>
            ))}
          </div>
        </>
      )}
      <ul>
        {rows.map((row) => (
          <li key={row.id} style={{ listStyle: 'none', padding: '12px 0' }}>
            <Link to={target(row)}>
              {isNew(row.actor_id, row.at) && <strong>● Novo · </strong>}
              {names[row.actor_id] ?? 'Outra pessoa'} {PHRASES[row.kind] ?? 'alterou'} “{row.title}”
            </Link>
            <br />
            <time className={styles.description} dateTime={new Date(row.at).toISOString()}>
              {ago(row.at, openedAt)} · {new Date(row.at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}
            </time>
          </li>
        ))}
      </ul>
    </section>
  )
}
