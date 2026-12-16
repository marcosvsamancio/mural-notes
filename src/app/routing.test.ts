import { describe, expect, it } from 'vitest'
import { BASENAME } from './routing'

describe('routing', () => {
  it('usa o prefixo /mural configurado no base do Vite', () => {
    expect(BASENAME).toBe('/mural')
  })
})
