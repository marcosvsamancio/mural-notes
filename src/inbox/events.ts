export type SpaceEvent = {
  id: string; actor_id: string; kind: string; card_id: string | null; title: string; created_at: string
}
export type Row = SpaceEvent & { at: number }

export const eventTime = (value: string) => Date.parse(value.replace(' ', 'T'))

const WINDOW = 30 * 60 * 1000

/** Edições seguidas (30 min) da mesma pessoa no mesmo cartão viram uma linha. */
export function groupEvents(events: SpaceEvent[]): Row[] {
  const rows: Row[] = []
  const open = new Map<string, Row>()
  for (const event of events.map((e) => ({ ...e, at: eventTime(e.created_at) })).sort((a, b) => a.at - b.at)) {
    const key = `${event.actor_id}:${event.card_id}`
    const previous = open.get(key)
    if (event.kind === 'edited' && previous && event.at - previous.at <= WINDOW) {
      previous.at = event.at
      previous.title = event.title
      continue
    }
    rows.push(event)
    if (event.card_id && (event.kind === 'created' || event.kind === 'edited')) open.set(key, event)
  }
  return rows.sort((a, b) => b.at - a.at)
}
