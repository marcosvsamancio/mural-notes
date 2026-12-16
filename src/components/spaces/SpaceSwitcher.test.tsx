import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { createMockSession } from '../../test/mockSupabaseClient'
import {
  createSpacesHarness,
  makeSpace,
} from '../../test/spacesTestHarness'
import { SpaceSwitcher } from './SpaceSwitcher'

const SPACE_A = makeSpace('space-a', 'POC - Compartilhado')
const SPACE_B = makeSpace('space-b', 'POC - Privado A')

describe('SpaceSwitcher', () => {
  beforeEach(() => {
    window.localStorage.clear()
  })

  it('exibe carregando enquanto a sessão é recuperada', () => {
    const { renderWithSpaces } = createSpacesHarness({
      getSession: () => new Promise(() => {}),
    })

    renderWithSpaces(<SpaceSwitcher />)

    expect(screen.getByRole('status')).toHaveTextContent(
      'Carregando espaços…',
    )
  })

  it('exibe nenhum espaço disponível quando a lista está vazia', async () => {
    const { renderWithSpaces } = createSpacesHarness(
      { initialSession: createMockSession() },
      { spacesByUser: { 'user-1': [] } },
    )

    renderWithSpaces(<SpaceSwitcher />)

    expect(
      await screen.findByText('Nenhum espaço disponível'),
    ).toBeInTheDocument()
  })

  it('exibe erro quando a consulta falha', async () => {
    const { renderWithSpaces } = createSpacesHarness(
      { initialSession: createMockSession() },
      { getAllError: new Error('falha simulada') },
    )

    renderWithSpaces(<SpaceSwitcher />)

    expect(
      await screen.findByText('Erro ao carregar espaços'),
    ).toBeInTheDocument()
    expect(screen.getByRole('alert')).toBeInTheDocument()
  })

  it('mostra o espaço atual, abre a lista e permite alternar', async () => {
    const user = userEvent.setup()
    const { renderWithSpaces } = createSpacesHarness(
      { initialSession: createMockSession() },
      { spacesByUser: { 'user-1': [SPACE_A, SPACE_B] } },
    )

    renderWithSpaces(<SpaceSwitcher />)

    const switcherButton = await screen.findByRole('button', {
      name: /Espaço atual: POC - Compartilhado/,
    })
    expect(switcherButton).toHaveAttribute('aria-expanded', 'false')

    await user.click(switcherButton)

    expect(switcherButton).toHaveAttribute('aria-expanded', 'true')
    const optionA = screen.getByRole('menuitemradio', {
      name: 'POC - Compartilhado',
    })
    const optionB = screen.getByRole('menuitemradio', {
      name: 'POC - Privado A',
    })
    expect(optionA).toHaveAttribute('aria-checked', 'true')
    expect(optionB).toHaveAttribute('aria-checked', 'false')

    await user.click(optionB)

    expect(
      await screen.findByRole('button', {
        name: /Espaço atual: POC - Privado A/,
      }),
    ).toBeInTheDocument()
  })

  it('fecha o menu com Escape', async () => {
    const user = userEvent.setup()
    const { renderWithSpaces } = createSpacesHarness(
      { initialSession: createMockSession() },
      { spacesByUser: { 'user-1': [SPACE_A, SPACE_B] } },
    )

    renderWithSpaces(<SpaceSwitcher />)

    const switcherButton = await screen.findByRole('button', {
      name: /Espaço atual: POC - Compartilhado/,
    })
    await user.click(switcherButton)
    expect(
      screen.getByRole('menuitemradio', { name: 'POC - Privado A' }),
    ).toBeInTheDocument()

    await user.keyboard('{Escape}')

    expect(
      screen.queryByRole('menuitemradio', { name: 'POC - Privado A' }),
    ).not.toBeInTheDocument()
    expect(switcherButton).toHaveAttribute('aria-expanded', 'false')
  })
})
