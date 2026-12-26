import { describe, expect, it } from 'vitest'
import { friendlyError } from './spaceApi'

describe('mensagens de convite', () => {
  it('traduz códigos do servidor e cai numa mensagem segura', () => {
    expect(friendlyError({ message: 'ALREADY_MEMBER' })).toMatch(/já participa/)
    expect(friendlyError({ message: 'INVITE_EXPIRED' })).toMatch(/expirou/)
    expect(friendlyError({ message: 'NOT_OWNER' })).toMatch(/quem criou/)
    expect(friendlyError({ message: 'FetchError: boom' })).toMatch(/conexão/)
  })
})
