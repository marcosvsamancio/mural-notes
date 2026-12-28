import type { CardRow } from '../sync/schema'

/** Data e hora de parede (AAAA-MM-DDTHH:mm) de um instante, no fuso do espaço. */
export function wallTime(instant: string | number, timeZone: string) {
  const date = new Date(typeof instant === 'string' ? instant.replace(' ', 'T') : instant)
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).format(date).replace(' ', 'T')
}

/** Inverso de wallTime. */
export function toInstant(wall: string, timeZone: string) {
  const target = Date.parse(`${wall}:00Z`)
  let guess = target
  for (let i = 0; i < 2; i += 1) guess += target - Date.parse(`${wallTime(guess, timeZone)}:00Z`)
  return new Date(guess).toISOString()
}

export function isPast(card: CardRow, timeZone: string, now = Date.now()) {
  if (card.starts_at) return Date.parse((card.ends_at ?? card.starts_at).replace(' ', 'T')) < now
  return !!card.end_date && card.end_date < wallTime(now, timeZone).slice(0, 10)
}

const br = (date: string) => date.slice(0, 10).split('-').reverse().join('/')

export function eventWhen(card: CardRow, timeZone: string) {
  if (card.starts_at) {
    const start = wallTime(card.starts_at, timeZone)
    const end = card.ends_at ? wallTime(card.ends_at, timeZone) : null
    const until = end ? ` até ${end.slice(0, 10) === start.slice(0, 10) ? '' : `${br(end)} `}${end.slice(11)}` : ''
    return `${br(start)} ${start.slice(11)}${until}`
  }
  if (!card.start_date) return ''
  const range = card.end_date && card.end_date !== card.start_date ? ` a ${br(card.end_date)}` : ''
  return `${br(card.start_date)}${range} (dia inteiro)`
}
