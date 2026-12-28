import { fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { createMockSession } from '../test/mockSupabaseClient'
import { createSpacesHarness, makeSpace } from '../test/spacesTestHarness'
import type { CardRow } from '../sync/schema'
import { MemoryRouter } from 'react-router-dom'
import { MuralPage } from './MuralPage'

const SPACE_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'

function makeCard(overrides: Partial<CardRow> = {}): CardRow {
  return {
    id: 'card-1',
    space_id: SPACE_ID,
    type: 'text',
    title: 'Cartão existente',
    body: 'corpo existente',
    created_by: 'user-1',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    state: 'active',
    previous_state: null,
    is_priority: 0,
    is_pinned: 0,
    archived_at: null,
    trashed_at: null,
    last_activity_at: '2026-01-01T00:00:00.000Z',
    url: null,
    link_description: null,
    starts_at: null,
    ends_at: null,
    start_date: null,
    end_date: null,
    location: null,
    notes: null,
    ...overrides,
  }
}

describe('MuralPage', () => {
  it('exibe os cartões do espaço atual e o estado vazio quando não há cartões', async () => {
    const { renderWithSpaces, fakeFactory } = createSpacesHarness(
      { initialSession: createMockSession() },
      {
        spacesByUser: { 'user-1': [makeSpace(SPACE_ID, 'Espaço A')] },
        cardsBySpace: {
          [SPACE_ID]: [makeCard()],
          'espaco-b': [
            makeCard({ id: 'card-b', title: 'Cartão de outro espaço', space_id: 'espaco-b' }),
          ],
        },
      },
    )
    void fakeFactory
    renderWithSpaces(<MemoryRouter><MuralPage /></MemoryRouter>)

    expect(await screen.findByText('Cartão existente')).toBeInTheDocument()
    expect(screen.getAllByText('corpo existente').length).toBeGreaterThan(0)
    expect(screen.queryByText('Cartão de outro espaço')).toBeNull()
  })

  it('criar cartão grava pela API local com o espaço atual e avisa a persistência', async () => {
    const { renderWithSpaces, fakeFactory } = createSpacesHarness(
      { initialSession: createMockSession() },
      { spacesByUser: { 'user-1': [makeSpace(SPACE_ID, 'Espaço A')] } },
    )
    renderWithSpaces(<MemoryRouter><MuralPage /></MemoryRouter>)

    fireEvent.click(await screen.findByRole('button', { name: 'Novo cartão' }))
    fireEvent.change(screen.getByLabelText('Título'), {
      target: { value: 'Cartão novo' },
    })
    fireEvent.change(screen.getByLabelText('Conteúdo'), {
      target: { value: 'texto novo' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Criar cartão' }))

    await waitFor(() => {
      expect(fakeFactory.created[0]?.execute).toHaveBeenCalled()
    })
    const inserts = (fakeFactory.created[0]?.execute.mock.calls ?? []).filter(
      ([sql]) => String(sql).includes('INSERT INTO cards'),
    )
    expect(inserts).toHaveLength(1)
    expect(inserts[0]?.[1]).toContain(SPACE_ID)
    expect(inserts[0]?.[1]).toContain('Cartão novo')
    expect(
      await screen.findByText('Cartão salvo neste dispositivo.'),
    ).toBeInTheDocument()
  })

  it('validação impede criar sem título e não chama a escrita', async () => {
    const { renderWithSpaces, fakeFactory } = createSpacesHarness(
      { initialSession: createMockSession() },
      { spacesByUser: { 'user-1': [makeSpace(SPACE_ID, 'Espaço A')] } },
    )
    renderWithSpaces(<MemoryRouter><MuralPage /></MemoryRouter>)

    fireEvent.click(await screen.findByRole('button', { name: 'Novo cartão' }))
    fireEvent.click(screen.getByRole('button', { name: 'Criar cartão' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('título')
    const inserts = (fakeFactory.created[0]?.execute.mock.calls ?? []).filter(
      ([sql]) => String(sql).includes('INSERT INTO cards'),
    )
    expect(inserts).toHaveLength(0)
  })

  it('editar e mover cartão para a Lixeira', async () => {
    const confirmSpy = vi.fn(() => true)
    vi.stubGlobal('confirm', confirmSpy)
    const { renderWithSpaces, fakeFactory } = createSpacesHarness(
      { initialSession: createMockSession() },
      {
        spacesByUser: { 'user-1': [makeSpace(SPACE_ID, 'Espaço A')] },
        cardsBySpace: { [SPACE_ID]: [makeCard()] },
      },
    )
    renderWithSpaces(<MemoryRouter><MuralPage /></MemoryRouter>)
    expect(await screen.findByText('Cartão existente')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Editar' }))
    fireEvent.change(screen.getByLabelText('Título'), {
      target: { value: 'Cartão editado' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Salvar edição' }))
    await waitFor(() => {
      const updates = (fakeFactory.created[0]?.execute.mock.calls ?? []).filter(
        ([sql]) => String(sql).includes('UPDATE cards'),
      )
      expect(updates).toHaveLength(1)
      expect(updates[0]?.[1]).toContain('Cartão editado')
    })

    fireEvent.click(screen.getByRole('button', { name: 'Excluir' }))
    // Excluir não apaga: move para a Lixeira, sem confirmação.
    await waitFor(() => {
      const calls = fakeFactory.created[0]?.execute.mock.calls ?? []
      expect(calls.some(([sql]) => String(sql).includes("state = 'trash'"))).toBe(true)
      expect(calls.some(([sql]) => String(sql).includes('DELETE FROM cards'))).toBe(false)
    })
    expect(confirmSpy).not.toHaveBeenCalled()
  })
})
