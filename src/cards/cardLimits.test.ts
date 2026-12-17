import { describe, expect, it } from 'vitest'
import { CARD_BODY_MAX_LENGTH, validateCardBody } from './cardMutations'

describe('limite do conteúdo do cartão', () => {
  it('aceita até o limite do servidor e recusa acima', () => {
    expect(validateCardBody('x'.repeat(CARD_BODY_MAX_LENGTH))).toBeNull()
    expect(validateCardBody('x'.repeat(CARD_BODY_MAX_LENGTH + 1))).not.toBeNull()
  })
})
