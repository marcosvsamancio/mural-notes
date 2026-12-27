import { describe, expect, it } from 'vitest'
import { groupEvents } from './events'

const event = (id: string, kind: string, minute: number) => ({
  id, kind, actor_id: 'a', card_id: 'c', title: 't',
  created_at: `2026-12-27 10:${String(minute).padStart(2, '0')}:00Z`,
})

describe('groupEvents', () => {
  it('junta edições seguidas e mantém o comentário separado', () => {
    const rows = groupEvents([event('1', 'created', 0), event('2', 'edited', 5), event('3', 'commented', 6), event('4', 'edited', 20)])
    expect(rows.map((r) => r.kind)).toEqual(['created', 'commented'])
  })
  it('separa edições com mais de 30 minutos', () => {
    expect(groupEvents([event('1', 'edited', 0), event('2', 'edited', 45)])).toHaveLength(2)
  })
})
