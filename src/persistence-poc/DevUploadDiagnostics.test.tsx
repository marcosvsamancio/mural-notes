import { fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMockSession } from '../test/mockSupabaseClient'
import { createSpacesHarness, makeSpace } from '../test/spacesTestHarness'
import { DevUploadDiagnostics } from './DevUploadDiagnostics'
import {
  DEV_TITLE_PREFIX,
  validateDevCardInput,
  withDevTitlePrefix,
} from './devUploadDiagnosticsUtils'

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('DevUploadDiagnostics — isolamento DEV', () => {
  it('não renderiza nada quando import.meta.env.DEV é falso', async () => {
    const { renderWithSpaces } = createSpacesHarness(
      { initialSession: createMockSession() },
      { spacesByUser: { 'user-1': [makeSpace('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Espaço A')] } },
    )
    const env = import.meta.env as Record<string, unknown>
    const original = env.DEV
    env.DEV = false
    try {
      const { container } = renderWithSpaces(<DevUploadDiagnostics />)
      expect(
        await screen
          .findByText('Diagnóstico DEV — uploader (temporário)', {}, { timeout: 50 })
          .catch(() => null),
      ).toBeNull()
      expect(container.textContent).not.toContain('Diagnóstico DEV')
    } finally {
      env.DEV = original
    }
  })
})

describe('DevUploadDiagnostics — validação e escrita local', () => {
  it('valida título e espaço antes de qualquer escrita', () => {
    expect(validateDevCardInput({ title: '  ', spaceId: 'x' })).toContain('título')
    expect(
      validateDevCardInput({ title: 'ok', spaceId: 'não-uuid' }),
    ).toContain('espaço')
    expect(
      validateDevCardInput({
        title: 'ok',
        spaceId: '11111111-1111-1111-1111-111111111111',
      }),
    ).toBeNull()
    expect(withDevTitlePrefix('abc')).toBe(`${DEV_TITLE_PREFIX}abc`)
    expect(withDevTitlePrefix(`${DEV_TITLE_PREFIX}abc`)).toBe(
      `${DEV_TITLE_PREFIX}abc`,
    )
  })

  it('criar usa execute do banco do serviço com prefixo, sem fetch e sem tocar a fila', async () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const { renderWithSpaces, fakeFactory } = createSpacesHarness(
      { initialSession: createMockSession() },
      { spacesByUser: { 'user-1': [makeSpace('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Espaço A')] } },
    )
    renderWithSpaces(<DevUploadDiagnostics />)

    await screen.findByRole('option', { name: 'Espaço A' })
    const titleInput = await screen.findByLabelText('Título do cartão de teste')
    fireEvent.change(titleInput, { target: { value: 'meu cartão' } })
    fireEvent.change(
      screen.getByLabelText(/Ou UUID de espaço/),
      { target: { value: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' } },
    )
    const form = titleInput.closest('form')
    if (!form) throw new Error('formulário de criação não encontrado')
    fireEvent.submit(form)

    const database = fakeFactory.created[0]
    await waitFor(() => {
      expect(database?.execute).toHaveBeenCalled()
    })
    const [sql, params] = (database?.execute.mock.calls.at(-1) ?? []) as [
      string,
      unknown[],
    ]
    expect(sql).toContain('INSERT INTO cards')
    expect(params).toContain(`${DEV_TITLE_PREFIX}meu cartão`)
    // Sem chamada direta ao endpoint e sem manipulação manual da fila:
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(database?.getNextCrudTransaction).not.toHaveBeenCalled()
  })

  it('exibe a contagem da fila via getUploadQueueStats quando disponível', async () => {
    const { renderWithSpaces, fakeFactory } = createSpacesHarness(
      { initialSession: createMockSession() },
      { spacesByUser: { 'user-1': [makeSpace('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Espaço A')] } },
    )
    renderWithSpaces(<DevUploadDiagnostics />)
    await screen.findByText('Diagnóstico DEV — uploader (temporário)')
    await screen.findByRole('option', { name: 'Espaço A' })

    const database = fakeFactory.created[0]
    if (!database) throw new Error('banco fake não criado')
    Object.assign(database, {
      getUploadQueueStats: vi.fn(async () => ({ count: 7, size: null })),
    })
    fireEvent.click(screen.getByRole('button', { name: 'Atualizar estado' }))

    expect(await screen.findByText('7')).toBeInTheDocument()
  })
})
