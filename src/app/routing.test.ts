import { describe, expect, it } from 'vitest'
import { BASENAME } from './routing'

describe('routing', () => {
  it('serve o app na raiz do domínio', () => {
    expect(BASENAME).toBe('')
  })
})
