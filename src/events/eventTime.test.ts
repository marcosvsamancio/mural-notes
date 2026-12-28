import { describe, expect, it } from 'vitest'
import { toInstant, wallTime } from './eventTime'

describe('fuso do espaço', () => {
  it('converte ida e volta', () => {
    const instant = toInstant('2027-01-03T19:00', 'America/Sao_Paulo')
    expect(instant).toBe('2027-01-03T22:00:00.000Z')
    expect(wallTime(instant, 'America/Sao_Paulo')).toBe('2027-01-03T19:00')
  })
})
