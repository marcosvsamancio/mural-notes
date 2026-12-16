import { describe, expect, it } from 'vitest'
import { databaseFilenameForUser } from './powerSyncDatabase'

describe('databaseFilenameForUser', () => {
  it('inclui o UUID do usuário no nome do banco', () => {
    const userId = '11111111-2222-3333-4444-555555555555'

    expect(databaseFilenameForUser(userId)).toBe(
      `mural-user-${userId}.db`,
    )
  })

  it('usuários diferentes nunca compartilham o nome do banco', () => {
    expect(databaseFilenameForUser('user-a')).not.toBe(
      databaseFilenameForUser('user-b'),
    )
  })

  it('remove caracteres inseguros para nome de arquivo', () => {
    expect(databaseFilenameForUser('../user/a')).toBe('mural-user-usera.db')
  })

  it('rejeita identificador vazio após a sanitização', () => {
    expect(() => databaseFilenameForUser('///')).toThrow()
    expect(() => databaseFilenameForUser('')).toThrow()
  })
})
