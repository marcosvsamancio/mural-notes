import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { createMockSession } from '../test/mockSupabaseClient'
import { createSpacesHarness, makeSpace } from '../test/spacesTestHarness'
import { UploadProblemsSection } from './UploadProblemsSection'

describe('UploadProblemsSection', () => {
  it('mostra contador zerado quando não há problemas registrados', async () => {
    const { renderWithSpaces } = createSpacesHarness(
      { initialSession: createMockSession() },
      {
        spacesByUser: {
          'user-1': [makeSpace('space-a', 'POC - Compartilhado')],
        },
      },
    )

    renderWithSpaces(<UploadProblemsSection />)

    expect(
      await screen.findByText('Problemas de sincronização'),
    ).toBeInTheDocument()
    expect(screen.getByText('0 aguardando revisão')).toBeInTheDocument()
    expect(
      await screen.findByText('Nenhum problema aguardando revisão.'),
    ).toBeInTheDocument()
  })
})
