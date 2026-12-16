import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { PowerSyncService } from '../sync/powerSyncService'
import { createFakeDatabaseFactory } from '../test/fakePowerSyncDatabase'
import {
  createMockSession,
  createMockSupabaseClient,
  type MockSupabaseClientOptions,
} from '../test/mockSupabaseClient'
import { App } from './App'
import { BASENAME } from './routing'

function createFakeSyncService() {
  const fakeFactory = createFakeDatabaseFactory()
  return new PowerSyncService({
    endpoint: 'https://example.invalid',
    createDatabase: fakeFactory.factory,
    createAuthenticator: () => ({
      resolveCredentials: vi.fn(async () => 'jwt-de-teste'),
    }),
  })
}

function renderApp(
  initialPath = '/',
  options: MockSupabaseClientOptions = {},
) {
  const mock = createMockSupabaseClient({
    initialSession: createMockSession(),
    ...options,
  })

  const view = render(
    <MemoryRouter
      basename={BASENAME}
      initialEntries={[`${BASENAME}${initialPath}`]}
    >
      <App
        supabaseClient={mock.client}
        powerSyncService={createFakeSyncService()}
      />
    </MemoryRouter>,
  )

  return { mock, ...view }
}

describe('App', () => {
  it('gera links de navegação com o prefixo /mural/', async () => {
    renderApp()

    const navigation = await screen.findByRole('navigation', {
      name: 'Navegação principal',
    })

    expect(
      within(navigation).getByRole('link', { name: 'Mural' }),
    ).toHaveAttribute('href', '/mural')
    expect(
      within(navigation).getByRole('link', { name: 'Prioridades' }),
    ).toHaveAttribute('href', '/mural/prioridades')
    expect(
      within(navigation).getByRole('link', { name: 'Arquivo' }),
    ).toHaveAttribute('href', '/mural/arquivo')
    expect(
      within(navigation).getByRole('link', { name: 'Ajustes' }),
    ).toHaveAttribute('href', '/mural/ajustes')
    expect(
      screen.getByRole('link', {
        name: 'Mural Compartilhado — ir para o Mural',
      }),
    ).toHaveAttribute('href', '/mural')
  })

  it('exibe o Mural e as quatro áreas na navegação principal', async () => {
    renderApp()

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Mural' }),
    ).toBeInTheDocument()

    const navigation = screen.getByRole('navigation', {
      name: 'Navegação principal',
    })

    expect(within(navigation).getAllByRole('link')).toHaveLength(4)
    expect(
      within(navigation).getByRole('link', { name: 'Mural' }),
    ).toHaveAttribute('aria-current', 'page')
    expect(
      within(navigation).getByRole('link', { name: 'Prioridades' }),
    ).toBeInTheDocument()
    expect(
      within(navigation).getByRole('link', { name: 'Arquivo' }),
    ).toBeInTheDocument()
    expect(
      within(navigation).getByRole('link', { name: 'Ajustes' }),
    ).toBeInTheDocument()
  })

  it('navega entre as quatro áreas', async () => {
    const user = userEvent.setup()
    renderApp()

    await screen.findByRole('heading', { level: 1, name: 'Mural' })

    const navigation = screen.getByRole('navigation', {
      name: 'Navegação principal',
    })

    await user.click(
      within(navigation).getByRole('link', { name: 'Prioridades' }),
    )
    expect(
      screen.getByRole('heading', { level: 1, name: 'Prioridades' }),
    ).toBeInTheDocument()
    expect(
      within(navigation).getByRole('link', { name: 'Prioridades' }),
    ).toHaveAttribute('aria-current', 'page')

    await user.click(within(navigation).getByRole('link', { name: 'Arquivo' }))
    expect(
      screen.getByRole('heading', { level: 1, name: 'Arquivo' }),
    ).toBeInTheDocument()
    expect(
      within(navigation).getByRole('link', { name: 'Arquivo' }),
    ).toHaveAttribute('aria-current', 'page')

    await user.click(within(navigation).getByRole('link', { name: 'Ajustes' }))
    expect(
      screen.getByRole('heading', { level: 1, name: 'Ajustes' }),
    ).toBeInTheDocument()
    expect(
      within(navigation).getByRole('link', { name: 'Ajustes' }),
    ).toHaveAttribute('aria-current', 'page')

    await user.click(within(navigation).getByRole('link', { name: 'Mural' }))
    expect(
      screen.getByRole('heading', { level: 1, name: 'Mural' }),
    ).toBeInTheDocument()
    expect(
      within(navigation).getByRole('link', { name: 'Mural' }),
    ).toHaveAttribute('aria-current', 'page')
  })

  it('volta para o Mural ao usar o link da marca', async () => {
    const user = userEvent.setup()
    renderApp('/ajustes')

    await screen.findByRole('heading', { level: 1, name: 'Ajustes' })

    await user.click(
      screen.getByRole('link', {
        name: 'Mural Compartilhado — ir para o Mural',
      }),
    )

    expect(
      screen.getByRole('heading', { level: 1, name: 'Mural' }),
    ).toBeInTheDocument()
  })

  it('redireciona rotas desconhecidas para o Mural', async () => {
    renderApp('/rota-inexistente')

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Mural' }),
    ).toBeInTheDocument()
  })

  it('mostra o estado vazio do seletor quando não há espaços locais', async () => {
    renderApp()

    await screen.findByRole('heading', { level: 1, name: 'Mural' })

    const nameElement = await screen.findByText('Nenhum espaço disponível')
    expect(nameElement.parentElement).toHaveAttribute('aria-disabled', 'true')
  })

  it('redireciona usuário não autenticado para a tela de entrada', async () => {
    renderApp('/', { initialSession: null })

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Entrar' }),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('navigation', { name: 'Navegação principal' }),
    ).not.toBeInTheDocument()
  })

  it('após o login, volta para a rota protegida pretendida', async () => {
    const user = userEvent.setup()
    renderApp('/prioridades', { initialSession: null })

    await screen.findByRole('heading', { level: 1, name: 'Entrar' })

    await user.type(screen.getByLabelText('E-mail'), 'ana@exemplo.com')
    await user.type(screen.getByLabelText('Senha'), 'senha-secreta')
    await user.click(screen.getByRole('button', { name: 'Entrar' }))

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Prioridades' }),
    ).toBeInTheDocument()
  })

  it('exibe carregamento enquanto a sessão é recuperada', () => {
    renderApp('/', {
      getSession: () => new Promise(() => {}),
    })

    expect(screen.getByRole('status')).toHaveTextContent(
      /carregando sua sessão/i,
    )
    expect(
      screen.queryByRole('heading', { level: 1, name: 'Mural' }),
    ).not.toBeInTheDocument()
  })

  it('logout em Ajustes encerra a sessão e volta para a entrada', async () => {
    const user = userEvent.setup()
    const { mock } = renderApp('/ajustes')

    await screen.findByRole('heading', { level: 1, name: 'Ajustes' })

    expect(screen.getByText(/pessoa@exemplo\.com/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Sair' }))

    expect(mock.signOut).toHaveBeenCalledTimes(1)
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Entrar' }),
    ).toBeInTheDocument()
  })
})
