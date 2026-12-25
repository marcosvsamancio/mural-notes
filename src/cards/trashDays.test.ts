import { describe, expect, it } from 'vitest'
import { trashDaysLeft } from './cardState'

describe('trashDaysLeft', () => {
  const now = new Date('2026-12-26T12:00:00Z')
  it('conta os dias que faltam para os 30 da retenção', () => {
    expect(trashDaysLeft('2026-12-26T11:00:00Z', now)).toBe(30)
    expect(trashDaysLeft('2026-12-16T12:00:00Z', now)).toBe(20)
    expect(trashDaysLeft('2026-11-01T00:00:00Z', now)).toBe(0)
  })
  it('sem data válida não mostra prazo', () => {
    expect(trashDaysLeft(null, now)).toBeNull()
    expect(trashDaysLeft('lixo', now)).toBeNull()
  })
})
