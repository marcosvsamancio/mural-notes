import { render, screen, waitFor } from '@testing-library/react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthProvider } from './AuthProvider'
import { useAuth } from './auth-context'

function Probe() {
  const { user, isLoading } = useAuth()
  return <p>{isLoading ? 'carregando' : (user?.id ?? 'sem-usuario')}</p>
}

function fakeClient(result: unknown): SupabaseClient {
  return {
    auth: {
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: vi.fn() } } }),
      getSession: vi.fn().mockResolvedValue(result),
    },
  } as unknown as SupabaseClient
}

const networkFailure = {
  data: { session: null },
  error: Object.assign(new Error('Failed to fetch'), { name: 'AuthRetryableFetchError' }),
}

describe('sessão sem rede', () => {
  beforeEach(() => window.localStorage.clear())
  afterEach(() => window.localStorage.clear())

  it('abre em modo local com a sessão guardada quando falta rede', async () => {
    window.localStorage.setItem(
      'sb-abc-auth-token',
      JSON.stringify({ refresh_token: 'r', access_token: 'a', user: { id: 'u1' } }),
    )
    render(
      <AuthProvider supabaseClient={fakeClient(networkFailure)}>
        <Probe />
      </AuthProvider>,
    )
    await waitFor(() => expect(screen.getByText('u1')).toBeTruthy())
  })

  it('sem rede, abre na hora sem esperar o Supabase', async () => {
    window.localStorage.setItem(
      'sb-abc-auth-token',
      JSON.stringify({ refresh_token: 'r', user: { id: 'u1' } }),
    )
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false)
    const never = { data: { session: null }, error: null }
    const client = fakeClient(never)
    ;(client.auth.getSession as ReturnType<typeof vi.fn>).mockReturnValue(new Promise(() => {}))
    render(
      <AuthProvider supabaseClient={client}>
        <Probe />
      </AuthProvider>,
    )
    await waitFor(() => expect(screen.getByText('u1')).toBeTruthy(), { timeout: 500 })
    vi.restoreAllMocks()
  })

  it('rede lenta: após 3 s abre em modo local', async () => {
    window.localStorage.setItem(
      'sb-abc-auth-token',
      JSON.stringify({ refresh_token: 'r', user: { id: 'u1' } }),
    )
    const client = fakeClient(networkFailure)
    ;(client.auth.getSession as ReturnType<typeof vi.fn>).mockReturnValue(new Promise(() => {}))
    render(
      <AuthProvider supabaseClient={client}>
        <Probe />
      </AuthProvider>,
    )
    expect(screen.getByText('carregando')).toBeTruthy()
    await waitFor(() => expect(screen.getByText('u1')).toBeTruthy(), { timeout: 4500 })
  }, 8000)

  it('sem sessão guardada, segue para o login', async () => {
    render(
      <AuthProvider supabaseClient={fakeClient(networkFailure)}>
        <Probe />
      </AuthProvider>,
    )
    await waitFor(() => expect(screen.getByText('sem-usuario')).toBeTruthy())
  })

  it('erro que não é de rede não usa a sessão guardada', async () => {
    window.localStorage.setItem(
      'sb-abc-auth-token',
      JSON.stringify({ refresh_token: 'r', user: { id: 'u1' } }),
    )
    const rejected = { data: { session: null }, error: Object.assign(new Error('Invalid Refresh Token'), { name: 'AuthApiError' }) }
    render(
      <AuthProvider supabaseClient={fakeClient(rejected)}>
        <Probe />
      </AuthProvider>,
    )
    await waitFor(() => expect(screen.getByText('sem-usuario')).toBeTruthy())
  })
})
