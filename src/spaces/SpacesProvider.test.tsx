import { act, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { createMockSession } from '../test/mockSupabaseClient'
import {
  createSpacesHarness,
  makeSpace,
  sessionForUser,
} from '../test/spacesTestHarness'
import { useSpaces } from './spaces-context'

const SPACE_A = makeSpace('space-a', 'POC - Compartilhado')
const SPACE_B = makeSpace('space-b', 'POC - Privado A')

function SpacesProbe() {
  const { status, spaces, currentSpace, selectSpace, errorMessage } =
    useSpaces()

  return (
    <div>
      <p>status:{status}</p>
      {errorMessage && <p role="alert">{errorMessage}</p>}
      <p>atual:{currentSpace?.name ?? 'nenhum'}</p>
      <ul>
        {spaces.map((space) => (
          <li key={space.id}>{space.name}</li>
        ))}
      </ul>
      {spaces.map((space) => (
        <button
          key={space.id}
          type="button"
          onClick={() => selectSpace(space.id)}
        >
          selecionar:{space.name}
        </button>
      ))}
      <button type="button" onClick={() => selectSpace('space-inexistente')}>
        selecionar:inexistente
      </button>
    </div>
  )
}

describe('SpacesProvider', () => {
  beforeEach(() => {
    window.localStorage.clear()
  })

  it('lista dois espaços do usuário e seleciona o primeiro inicialmente', async () => {
    const { renderWithSpaces } = createSpacesHarness(
      { initialSession: createMockSession() },
      { spacesByUser: { 'user-1': [SPACE_A, SPACE_B] } },
    )

    renderWithSpaces(<SpacesProbe />)

    expect(await screen.findByText('atual:POC - Compartilhado')).toBeInTheDocument()
    expect(screen.getByText('status:ready')).toBeInTheDocument()
    expect(screen.getByText('POC - Privado A')).toBeInTheDocument()
  })

  it('consulta associando espaços ao UUID da sessão', async () => {
    const { fakeFactory, renderWithSpaces } = createSpacesHarness(
      { initialSession: createMockSession() },
      { spacesByUser: { 'user-1': [SPACE_A], 'user-2': [SPACE_B] } },
    )

    renderWithSpaces(<SpacesProbe />)
    await screen.findByText('atual:POC - Compartilhado')

    const database = fakeFactory.created[0]
    expect(database?.getAll).toHaveBeenCalled()
    const calls = database?.watchers ?? []
    expect(calls.length).toBeGreaterThan(0)
    expect(calls[calls.length - 1]?.parameters).toEqual(['user-1'])
    expect(screen.queryByText('POC - Privado A')).not.toBeInTheDocument()
  })

  it('estado vazio quando não há espaços', async () => {
    const { renderWithSpaces } = createSpacesHarness(
      { initialSession: createMockSession() },
      { spacesByUser: { 'user-1': [] } },
    )

    renderWithSpaces(<SpacesProbe />)

    expect(await screen.findByText('status:ready')).toBeInTheDocument()
    expect(screen.getByText('atual:nenhum')).toBeInTheDocument()
  })

  it('loading enquanto a sessão é recuperada', async () => {
    const { fakeFactory, renderWithSpaces } = createSpacesHarness({
      getSession: () => new Promise(() => {}),
    })

    renderWithSpaces(<SpacesProbe />)

    expect(screen.getByText('status:loading')).toBeInTheDocument()
    expect(fakeFactory.created).toHaveLength(0)
  })

  it('erro de consulta entra em estado de erro seguro', async () => {
    const { renderWithSpaces } = createSpacesHarness(
      { initialSession: createMockSession() },
      { getAllError: new Error('falha simulada') },
    )

    renderWithSpaces(<SpacesProbe />)

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não foi possível carregar os espaços',
    )
    expect(screen.getByText('status:error')).toBeInTheDocument()
  })

  it('atualiza reativamente quando um novo espaço chega', async () => {
    const { fakeFactory, renderWithSpaces } = createSpacesHarness(
      { initialSession: createMockSession() },
      { spacesByUser: { 'user-1': [SPACE_A] } },
    )

    renderWithSpaces(<SpacesProbe />)
    await screen.findByText('atual:POC - Compartilhado')

    const database = fakeFactory.created[fakeFactory.created.length - 1]
    if (!database) {
      throw new Error('banco fake não criado')
    }
    act(() => {
      database.emitSpacesForUser('user-1', [SPACE_A, SPACE_B])
    })

    expect(
      await screen.findByText('POC - Privado A'),
    ).toBeInTheDocument()
  })

  it('permite alternar o espaço atual e persiste a seleção por usuário', async () => {
    const user = userEvent.setup()
    const { renderWithSpaces } = createSpacesHarness(
      { initialSession: createMockSession() },
      { spacesByUser: { 'user-1': [SPACE_A, SPACE_B] } },
    )

    renderWithSpaces(<SpacesProbe />)
    await screen.findByText('atual:POC - Compartilhado')

    await user.click(screen.getByRole('button', { name: 'selecionar:POC - Privado A' }))

    expect(
      await screen.findByText('atual:POC - Privado A'),
    ).toBeInTheDocument()
    expect(
      window.localStorage.getItem('mural-current-space:user-1'),
    ).toBe('space-b')
  })

  it('restaura a seleção persistida do usuário ao carregar', async () => {
    window.localStorage.setItem('mural-current-space:user-1', 'space-b')
    const { renderWithSpaces } = createSpacesHarness(
      { initialSession: createMockSession() },
      { spacesByUser: { 'user-1': [SPACE_A, SPACE_B] } },
    )

    renderWithSpaces(<SpacesProbe />)

    expect(
      await screen.findByText('atual:POC - Privado A'),
    ).toBeInTheDocument()
  })

  it('não permite selecionar ID fora da lista', async () => {
    const user = userEvent.setup()
    const { renderWithSpaces } = createSpacesHarness(
      { initialSession: createMockSession() },
      { spacesByUser: { 'user-1': [SPACE_A] } },
    )

    renderWithSpaces(<SpacesProbe />)
    await screen.findByText('atual:POC - Compartilhado')

    await user.click(
      screen.getByRole('button', { name: 'selecionar:inexistente' }),
    )

    expect(screen.getByText('atual:POC - Compartilhado')).toBeInTheDocument()
    expect(window.localStorage.getItem('mural-current-space:user-1')).toBeNull()
  })

  it('se o espaço selecionado é removido, seleciona outro disponível', async () => {
    const user = userEvent.setup()
    const { fakeFactory, renderWithSpaces } = createSpacesHarness(
      { initialSession: createMockSession() },
      { spacesByUser: { 'user-1': [SPACE_A, SPACE_B] } },
    )

    renderWithSpaces(<SpacesProbe />)
    await screen.findByText('atual:POC - Compartilhado')

    await user.click(screen.getByRole('button', { name: 'selecionar:POC - Privado A' }))
    await screen.findByText('atual:POC - Privado A')

    const database = fakeFactory.created[fakeFactory.created.length - 1]
    if (!database) {
      throw new Error('banco fake não criado')
    }
    act(() => {
      database.emitSpacesForUser('user-1', [SPACE_A])
    })

    expect(
      await screen.findByText('atual:POC - Compartilhado'),
    ).toBeInTheDocument()
  })

  it('isola espaços e seleção entre usuários', async () => {
    window.localStorage.setItem('mural-current-space:user-1', 'space-b')
    const spaceC = makeSpace('space-c', 'Espaço do B')
    const { supabaseMock, renderWithSpaces } = createSpacesHarness(
      { initialSession: createMockSession() },
      {
        spacesByUser: {
          'user-1': [SPACE_A, SPACE_B],
          'user-2': [spaceC],
        },
      },
    )

    renderWithSpaces(<SpacesProbe />)
    await screen.findByText('atual:POC - Privado A')

    act(() => {
      supabaseMock.emitAuthState(sessionForUser('user-2'))
    })

    expect(await screen.findByText('atual:Espaço do B')).toBeInTheDocument()
    expect(screen.queryByText('POC - Compartilhado')).not.toBeInTheDocument()
    expect(screen.queryByText('POC - Privado A')).not.toBeInTheDocument()
  })

  it('cancela o watcher ao desmontar', async () => {
    const { fakeFactory, renderWithSpaces } = createSpacesHarness(
      { initialSession: createMockSession() },
      { spacesByUser: { 'user-1': [SPACE_A] } },
    )

    const { unmount } = renderWithSpaces(<SpacesProbe />)
    await screen.findByText('atual:POC - Compartilhado')

    const databases = fakeFactory.created
    const database = databases[databases.length - 1]
    if (!database) {
      throw new Error('banco fake não criado')
    }
    const activeWatchers = [...database.watchers]
    expect(activeWatchers.length).toBeGreaterThan(0)
    const signals = activeWatchers.map((watcher) => watcher.signal)

    unmount()

    for (const signal of signals) {
      expect(signal?.aborted).toBe(true)
    }
    expect(database.watchers).toHaveLength(0)
  })
})
