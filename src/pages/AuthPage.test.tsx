import { AuthError } from '@supabase/supabase-js'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { AuthProvider } from '../auth/AuthProvider'
import {
  createMockSession,
  createMockSupabaseClient,
  type MockSupabaseClientOptions,
} from '../test/mockSupabaseClient'
import { AuthPage } from './AuthPage'

function renderAuthPage(
  options: MockSupabaseClientOptions = {},
  initialPath = '/entrar',
) {
  const mock = createMockSupabaseClient(options)

  const view = render(
    <MemoryRouter initialEntries={[initialPath]}>
      <AuthProvider supabaseClient={mock.client}>
        <Routes>
          <Route path="/entrar" element={<AuthPage />} />
          <Route path="/" element={<h1>Destino pós-login</h1>} />
          <Route path="/prioridades" element={<h1>Destino prioridades</h1>} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  )

  return { mock, ...view }
}

async function awaitAuthReady() {
  expect(
    await screen.findByRole('heading', { name: 'Entrar', level: 1 }),
  ).toBeInTheDocument()
}

async function fillCredentials(
  user: ReturnType<typeof userEvent.setup>,
  email = 'ana@exemplo.com',
  password = 'senha-secreta',
) {
  await user.type(screen.getByLabelText('E-mail'), email)
  await user.type(screen.getByLabelText('Senha'), password)
}

describe('AuthPage', () => {
  it('entrar com sucesso navega para o destino', async () => {
    const user = userEvent.setup()
    renderAuthPage()
    await awaitAuthReady()

    await fillCredentials(user)
    await user.click(screen.getByRole('button', { name: 'Entrar' }))

    expect(
      await screen.findByRole('heading', { name: 'Destino pós-login' }),
    ).toBeInTheDocument()
  })

  it('exibe o erro quando o login falha', async () => {
    const user = userEvent.setup()
    renderAuthPage({
      signInError: new AuthError('E-mail ou senha inválidos', 400),
    })

    await awaitAuthReady()
    await fillCredentials(user, 'ana@exemplo.com', 'senha-errada')
    await user.click(screen.getByRole('button', { name: 'Entrar' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'E-mail ou senha inválidos',
    )
    expect(
      screen.getByRole('heading', { name: 'Entrar', level: 1 }),
    ).toBeInTheDocument()
  })

  it('cadastro com sessão imediata navega para o destino', async () => {
    const user = userEvent.setup()
    renderAuthPage()

    await awaitAuthReady()
    await user.click(screen.getByRole('tab', { name: 'Criar conta' }))
    await user.type(screen.getByLabelText('Nome'), 'Ana')
    await fillCredentials(user)
    await user.click(screen.getByRole('button', { name: 'Criar conta' }))

    expect(
      await screen.findByRole('heading', { name: 'Destino pós-login' }),
    ).toBeInTheDocument()
  })

  it('cadastro sem sessão informa a confirmação de e-mail e não navega', async () => {
    const user = userEvent.setup()
    renderAuthPage({ signUpRequiresEmailConfirmation: true })

    await awaitAuthReady()
    await user.click(screen.getByRole('tab', { name: 'Criar conta' }))
    await user.type(screen.getByLabelText('Nome'), 'Ana')
    await fillCredentials(user)
    await user.click(screen.getByRole('button', { name: 'Criar conta' }))

    expect(await screen.findByRole('status')).toHaveTextContent(
      /confirme o link enviado/i,
    )
    expect(
      screen.queryByRole('heading', { name: 'Destino pós-login' }),
    ).not.toBeInTheDocument()
    expect(screen.getByLabelText('Senha')).toHaveValue('')
  })

  it('exibe o erro quando o cadastro falha', async () => {
    const user = userEvent.setup()
    renderAuthPage({
      signUpError: new AuthError('Senha muito curta', 422),
    })

    await awaitAuthReady()
    await user.click(screen.getByRole('tab', { name: 'Criar conta' }))
    await user.type(screen.getByLabelText('Nome'), 'Ana')
    await fillCredentials(user, 'ana@exemplo.com', 'curta')
    await user.click(screen.getByRole('button', { name: 'Criar conta' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Senha muito curta',
    )
  })

  it('usuário já autenticado é redirecionado para fora da tela de entrada', async () => {
    renderAuthPage({ initialSession: createMockSession() })

    expect(
      await screen.findByRole('heading', { name: 'Destino pós-login' }),
    ).toBeInTheDocument()
  })
})
