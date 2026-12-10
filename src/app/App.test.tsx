import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { App } from './App'

function renderApp(initialPath = '/') {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <App />
    </MemoryRouter>,
  )
}

describe('App', () => {
  it('exibe o Mural e as quatro áreas na navegação principal', () => {
    renderApp()

    expect(
      screen.getByRole('heading', { level: 1, name: 'Mural' }),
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

    await user.click(
      screen.getByRole('link', {
        name: 'Mural Compartilhado — ir para o Mural',
      }),
    )

    expect(
      screen.getByRole('heading', { level: 1, name: 'Mural' }),
    ).toBeInTheDocument()
  })

  it('redireciona rotas desconhecidas para o Mural', () => {
    renderApp('/rota-inexistente')

    expect(
      screen.getByRole('heading', { level: 1, name: 'Mural' }),
    ).toBeInTheDocument()
  })

  it('mostra o seletor de espaço como indisponível, sem dados fictícios', () => {
    renderApp()

    const spaceButton = screen.getByRole('button', {
      name: 'Nenhum espaço selecionado',
    })

    expect(spaceButton).toHaveAttribute('aria-disabled', 'true')
    expect(spaceButton).toHaveAccessibleDescription(
      /ainda não gerencia espaços/i,
    )
  })
})
