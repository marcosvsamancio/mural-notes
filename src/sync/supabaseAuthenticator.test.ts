import type { Session } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import {
  SupabaseAuthenticator,
  type SupabaseSessionSource,
} from './supabaseAuthenticator'

function makeSession(accessToken: string, userId = 'user-1'): Session {
  return {
    access_token: accessToken,
    refresh_token: 'refresh-token',
    expires_in: 3600,
    expires_at: 1767225600,
    token_type: 'bearer',
    user: { id: userId },
  } as unknown as Session
}

function createSessionSource(initialToken: string | null = 'token-1') {
  let currentToken = initialToken
  let getSessionError: unknown = null

  const getSession = vi.fn(async () => ({
    data: {
      session: currentToken ? makeSession(currentToken) : null,
    },
    error: getSessionError,
  }))

  const refreshSession = vi.fn(async () => {
    currentToken = 'token-2'
    return {
      data: { session: makeSession('token-2') },
      error: null,
    }
  })

  const source: SupabaseSessionSource = {
    auth: { getSession, refreshSession },
  }

  return {
    source,
    getSession,
    refreshSession,
    setToken(token: string | null) {
      currentToken = token
    },
    setGetSessionError(error: unknown) {
      getSessionError = error
    },
  }
}

describe('SupabaseAuthenticator', () => {
  it('retorna o access_token da sessão válida', async () => {
    const fake = createSessionSource('token-1')
    const authenticator = new SupabaseAuthenticator(fake.source)

    await expect(authenticator.resolveCredentials()).resolves.toBe('token-1')
    expect(fake.getSession).toHaveBeenCalledTimes(1)
  })

  it('lança erro quando não há sessão (nunca devolve a chave anon/publicável)', async () => {
    const fake = createSessionSource(null)
    const authenticator = new SupabaseAuthenticator(fake.source)

    await expect(authenticator.resolveCredentials()).rejects.toThrow(
      /nenhuma sessão/i,
    )
  })

  it('lança erro quando o Supabase falha ao ler a sessão (falha temporária)', async () => {
    const fake = createSessionSource('token-1')
    fake.setGetSessionError(new Error('rede indisponível'))
    const authenticator = new SupabaseAuthenticator(fake.source)

    await expect(authenticator.resolveCredentials()).rejects.toThrow(
      /sessão do supabase/i,
    )
  })

  it('invalidateCredentials pede renovação e o próximo resolve devolve o token novo', async () => {
    const fake = createSessionSource('token-1')
    const authenticator = new SupabaseAuthenticator(fake.source)

    await expect(authenticator.resolveCredentials()).resolves.toBe('token-1')

    authenticator.invalidateCredentials()
    expect(fake.refreshSession).toHaveBeenCalledTimes(1)

    await expect(authenticator.resolveCredentials()).resolves.toBe('token-2')
  })

  it('recusa token de outro usuário quando há usuário esperado', async () => {
    const fake = createSessionSource('token-de-outro')
    const authenticator = new SupabaseAuthenticator(fake.source, 'user-1')

    // A sessão falsa pertence a user-1; simulamos outro usuário trocando o id.
    fake.getSession.mockResolvedValueOnce({
      data: { session: makeSession('token-de-outro', 'user-2') },
      error: null,
    })

    await expect(authenticator.resolveCredentials()).rejects.toThrow(
      /outro usuário/i,
    )
  })

  it('respeita o AbortSignal já cancelado', async () => {
    const fake = createSessionSource('token-1')
    const authenticator = new SupabaseAuthenticator(fake.source)
    const controller = new AbortController()
    controller.abort(new Error('cancelado'))

    await expect(
      authenticator.resolveCredentials({ abort: controller.signal }),
    ).rejects.toThrow('cancelado')
    expect(fake.getSession).not.toHaveBeenCalled()
  })
})
