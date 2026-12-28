import styles from '../pages/pages.module.css'
import type { CardRow } from '../sync/schema'
import { eventWhen, isPast } from './eventTime'

export function EventDetails({ card, timeZone }: { card: CardRow; timeZone: string }) {
  if (card.type !== 'event') return null
  return (
    <>
      <p className={styles.cardBody}>
        <strong>{eventWhen(card, timeZone)}</strong>
        {isPast(card, timeZone) && ' · Já passou'}
      </p>
      {card.location && <p className={styles.cardBody}>Local: {card.location}</p>}
      {card.notes && <p className={styles.cardBody}>{card.notes}</p>}
    </>
  )
}
