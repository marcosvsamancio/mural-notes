import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { spaceApi } from '../spaces/spaceApi'
import { InvitePage } from './InvitePage'

vi.mock('../spaces/spaceApi', async (original) => {
  const real = await original<typeof import('../spaces/spaceApi')>()
  return { ...real, spaceApi: { previewLink: vi.fn(), acceptLink: vi.fn() } }
})

function renderPage() {
  render(
    <MemoryRouter initialEntries={['/convite/abc']}>
      <Routes>
        <Route path="/convite/:token" element={<InvitePage />} />
        <Route path="/" element={<p>mural</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('InvitePage', () => {
  beforeEach(() => vi.clearAllMocks())

  it('mostra o espaço e entra ao confirmar', async () => {
    vi.mocked(spaceApi.previewLink).mockResolvedValue([{ space_name: 'Casa', invited_by_email: 'ana@ex.com' }])
    vi.mocked(spaceApi.acceptLink).mockResolvedValue('s1')
    renderPage()
    await userEvent.click(await screen.findByRole('button', { name: 'Entrar no espaço' }))
    await waitFor(() => expect(screen.getByText('mural')).toBeTruthy())
    expect(spaceApi.acceptLink).toHaveBeenCalledWith('abc')
  })

  it('link inválido mostra o erro e não oferece entrar', async () => {
    vi.mocked(spaceApi.previewLink).mockRejectedValue(new Error('Este link de convite é inválido.'))
    renderPage()
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Entrar no espaço' })).toBeNull()
  })
})
