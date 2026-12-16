import { AuthError } from '@supabase/supabase-js'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import {
  createMockSession,
  createMockSupabaseClient,
  createMockUser,
} from '../test/mockSupabaseClient'
import { useAuth } from './auth-context'
import { AuthProvider } from './AuthProvider'

function AuthProbe() {
  const { user, isLoading, configError } = useAuth()

  if (configError) {
    return <p role="alert">{configError}</p>
  }

  return (
    <div>
      <p>{isLoading ? 'carregando' : 'pronto'}</p>
      <p>{user ? `usuário:${user.email ?? ''}` : 'sem usuário'}</p>
    </div>
  )
}

function AuthActionsProbe() {
  const { signIn, signUp, signOut } = useAuth()
  const [result, setResult] = useState('sem ação')

  return (
    <div>
      <p>{result}</p>
      <button
        type="button"
        onClick={async () => {
          const { error } = await signIn('ana@exemplo.com', 'senha-secreta')
          setResult(error ? `erro:${error.message}` : 'login ok')
        }}
      >
        entrar
      </button>
      <button
        type="button"
        onClick={async () => {
          const outcome = await signUp('ana@exemplo.com', 'senha-secreta')
          setResult(
            outcome.error
              ? `erro:${outcome.error.message}`
              : `confirmação:${outcome.needsEmailConfirmation}`,
          )
        }}
      >
        cadastrar
      </button>
      <button
        type="button"
        onClick={async () => {
          const { error } = await signOut()
          setResult(error ? `erro:${error.message}` : 'logout ok')
        }}
      >
        sair
      </button>
    </div>
  )
}

describe('AuthProvider', () => {
  it('começa em carregamento enquanto a sessão é recuperada', async () => {
    const mock = createMockSupabaseClient({
      getSession: () => new Promise(() => {}),
    })

    render(
      <AuthProvider supabaseClient={mock.client}>
        <AuthProbe />
      </AuthProvider>,
    )

    expect(await screen.findByText('carregando')).toBeInTheDocument()
    expect(screen.getByText('sem usuário')).toBeInTheDocument()
  })

  it('expõe a sessão existente recuperada no carregamento', async () => {
    const session = createMockSession(createMockUser('ana@exemplo.com'))
    const mock = createMockSupabaseClient({ initialSession: session })

    render(
      <AuthProvider supabaseClient={mock.client}>
        <AuthProbe />
      </AuthProvider>,
    )

    expect(
      await screen.findByText('usuário:ana@exemplo.com'),
    ).toBeInTheDocument()
    expect(screen.getByText('pronto')).toBeInTheDocument()
  })

  it('expõe usuário nulo quando não há sessão', async () => {
    const mock = createMockSupabaseClient({ initialSession: null })

    render(
      <AuthProvider supabaseClient={mock.client}>
        <AuthProbe />
      </AuthProvider>,
    )

    expect(await screen.findByText('sem usuário')).toBeInTheDocument()
    expect(screen.getByText('pronto')).toBeInTheDocument()
  })

  it('prioriza o evento de autenticação sobre um getSession pendente', async () => {
    const mock = createMockSupabaseClient({
      getSession: () => new Promise(() => {}),
    })

    render(
      <AuthProvider supabaseClient={mock.client}>
        <AuthProbe />
      </AuthProvider>,
    )

    await screen.findByText('carregando')

    act(() => {
      mock.emitAuthState(
        createMockSession(createMockUser('bia@exemplo.com')),
      )
    })

    expect(
      await screen.findByText('usuário:bia@exemplo.com'),
    ).toBeInTheDocument()
    expect(screen.getByText('pronto')).toBeInTheDocument()
    expect(mock.listeners.size).toBeGreaterThan(0)
  })

  it('remove a assinatura ao desmontar o provider', async () => {
    const mock = createMockSupabaseClient()

    const { unmount } = render(
      <AuthProvider supabaseClient={mock.client}>
        <AuthProbe />
      </AuthProvider>,
    )

    await screen.findByText('pronto')
    unmount()

    expect(mock.unsubscribe).toHaveBeenCalled()
    expect(mock.listeners.size).toBe(0)
  })

  it('apresenta erro claro de configuração quando as variáveis estão ausentes', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', '')
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', '')
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', '')

    try {
      render(
        <AuthProvider>
          <AuthProbe />
        </AuthProvider>,
      )

      const alert = await screen.findByRole('alert')
      expect(alert.textContent).toContain('VITE_SUPABASE_URL')
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('login repassa credenciais e devolve o erro do Supabase', async () => {
    const user = userEvent.setup()
    const error = new AuthError('Credenciais inválidas', 400)
    const mock = createMockSupabaseClient({ signInError: error })

    render(
      <AuthProvider supabaseClient={mock.client}>
        <AuthActionsProbe />
      </AuthProvider>,
    )

    await user.click(screen.getByRole('button', { name: 'entrar' }))

    expect(mock.signInWithPassword).toHaveBeenCalledWith({
      email: 'ana@exemplo.com',
      password: 'senha-secreta',
    })
    expect(
      await screen.findByText('erro:Credenciais inválidas'),
    ).toBeInTheDocument()
  })

  it('cadastro sem sessão sinaliza confirmação de e-mail pendente', async () => {
    const user = userEvent.setup()
    const mock = createMockSupabaseClient({
      signUpRequiresEmailConfirmation: true,
    })

    render(
      <AuthProvider supabaseClient={mock.client}>
        <AuthActionsProbe />
      </AuthProvider>,
    )

    await user.click(screen.getByRole('button', { name: 'cadastrar' }))

    expect(mock.signUp).toHaveBeenCalledWith({
      email: 'ana@exemplo.com',
      password: 'senha-secreta',
    })
    expect(
      await screen.findByText('confirmação:true'),
    ).toBeInTheDocument()
  })

  it('logout chama signOut do cliente', async () => {
    const user = userEvent.setup()
    const mock = createMockSupabaseClient()

    render(
      <AuthProvider supabaseClient={mock.client}>
        <AuthActionsProbe />
      </AuthProvider>,
    )

    await user.click(screen.getByRole('button', { name: 'sair' }))

    expect(mock.signOut).toHaveBeenCalledTimes(1)
    expect(await screen.findByText('logout ok')).toBeInTheDocument()
  })
})
