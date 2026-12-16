import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { createMockSession } from '../test/mockSupabaseClient'
import {
  createSpacesHarness,
  makeSpace,
} from '../test/spacesTestHarness'
import { SyncDiagnosticsSection } from './SyncDiagnosticsSection'

describe('SyncDiagnosticsSection', () => {
  it('exibe contagens reais mockadas, espaços locais, usuário e hasSynced', async () => {
    const { renderWithSpaces } = createSpacesHarness(
      { initialSession: createMockSession() },
      {
        spacesByUser: {
          'user-1': [
            makeSpace('space-a', 'POC - Compartilhado'),
            makeSpace('space-b', 'POC - Privado A'),
          ],
        },
        spaceMembersCount: 3,
        cardsCount: 5,
      },
    )

    const { container } = renderWithSpaces(<SyncDiagnosticsSection />)
    const section = container.querySelector('section')
    if (!section) {
      throw new Error('seção de diagnóstico não renderizada')
    }

    expect(
      await screen.findByText('POC - Compartilhado'),
    ).toBeInTheDocument()
    expect(screen.getByText('POC - Privado A')).toBeInTheDocument()
    expect(screen.getByText('space-a')).toBeInTheDocument()
    expect(screen.getByText('user-1')).toBeInTheDocument()

    expect(within(section).getByText('spaces').parentElement?.textContent).toContain('2')
    expect(
      within(section).getByText('space_members').parentElement?.textContent,
    ).toContain('3')
    expect(within(section).getByText('cards').parentElement?.textContent).toContain('5')
    expect(
      within(section).getByText('hasSynced').parentElement?.textContent,
    ).toContain('true')

    expect(section.textContent).not.toMatch(/access_token|refresh_token|jwt/i)
  })
})
