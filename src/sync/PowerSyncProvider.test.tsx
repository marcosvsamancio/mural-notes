import { act, render, screen } from '@testing-library/react'
import { StrictMode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { AuthProvider } from '../auth/AuthProvider'
import { SyncStatusIndicator } from '../components/sync/SyncStatusIndicator'
import {
  createMockSession,
  createMockSupabaseClient,
  type MockSupabaseClientOptions,
} from '../test/mockSupabaseClient'
import {
  createFakeDatabaseFactory,
  type FakeDatabaseFactory,
} from '../test/fakePowerSyncDatabase'
import { PowerSyncProvider } from './PowerSyncProvider'
import { PowerSyncService } from './powerSyncService'

function makeService(fakeFactory: FakeDatabaseFactory) {
  return new PowerSyncService({
    endpoint: 'https://example.invalid',
    createDatabase: fakeFactory.factory,
    createAuthenticator: () => ({
      resolveCredentials: vi.fn(async () => 'jwt-de-teste'),
    }),
  })
}

function renderWithSync(
  mockOptions: MockSupabaseClientOptions,
  fakeFactory: FakeDatabaseFactory,
  strict = false,
) {
  const supabaseMock = createMockSupabaseClient(mockOptions)
  const service = makeService(fakeFactory)

  const tree = (
    <AuthProvider supabaseClient={supabaseMock.client}>
      <PowerSyncProvider service={service}>
        <SyncStatusIndicator />
      </PowerSyncProvider>
    </AuthProvider>
  )

  const view = render(strict ? <StrictMode>{tree}</StrictMode> : tree)

  return { supabaseMock, service, ...view }
}

describe('PowerSyncProvider', () => {
  it('não inicializa o PowerSync enquanto a sessão está sendo recuperada', async () => {
    const fakeFactory = createFakeDatabaseFactory()

    renderWithSync(
      { getSession: () => new Promise(() => {}) },
      fakeFactory,
    )

    expect(
      await screen.findByLabelText('Sincronização: Sincronização parada'),
    ).toBeInTheDocument()
    expect(fakeFactory.created).toHaveLength(0)
  })

  it('não inicializa para usuário não autenticado', async () => {
    const fakeFactory = createFakeDatabaseFactory()

    renderWithSync({ initialSession: null }, fakeFactory)

    expect(
      await screen.findByLabelText('Sincronização: Sincronização parada'),
    ).toBeInTheDocument()
    expect(fakeFactory.created).toHaveLength(0)
  })

  it('inicializa e conecta após a recuperação da sessão', async () => {
    const fakeFactory = createFakeDatabaseFactory()

    renderWithSync({ initialSession: createMockSession() }, fakeFactory)

    expect(
      await screen.findByLabelText('Sincronização: Sincronizado'),
    ).toBeInTheDocument()
    expect(fakeFactory.created).toHaveLength(1)
    expect(fakeFactory.created[0]?.userId).toBe('user-1')
    expect(fakeFactory.created[0]?.connect).toHaveBeenCalledTimes(1)
  })

  it('sob StrictMode não cria conexões duplicadas', async () => {
    const fakeFactory = createFakeDatabaseFactory()

    renderWithSync({ initialSession: createMockSession() }, fakeFactory, true)

    expect(
      await screen.findByLabelText('Sincronização: Sincronizado'),
    ).toBeInTheDocument()
    expect(fakeFactory.created).toHaveLength(1)
    expect(fakeFactory.created[0]?.connect).toHaveBeenCalledTimes(1)
  })

  it('ao perder a sessão, fecha o banco sem apagar e volta para o estado parado', async () => {
    const fakeFactory = createFakeDatabaseFactory()
    const { supabaseMock } = renderWithSync(
      { initialSession: createMockSession() },
      fakeFactory,
    )

    await screen.findByLabelText('Sincronização: Sincronizado')
    const database = fakeFactory.created[0]

    act(() => {
      supabaseMock.emitAuthState(null)
    })

    expect(
      await screen.findByLabelText('Sincronização: Sincronização parada'),
    ).toBeInTheDocument()
    expect(database?.disconnectAndClear).not.toHaveBeenCalled()
    expect(database?.disconnect).toHaveBeenCalled()
    expect(database?.close).toHaveBeenCalled()
  })

  it('erro de conexão é exibido no indicador sem encerrar a sessão', async () => {
    const fakeFactory = createFakeDatabaseFactory({
      connectError: new Error('falha de conexão'),
    })

    renderWithSync({ initialSession: createMockSession() }, fakeFactory)

    expect(
      await screen.findByLabelText('Sincronização: Erro de sincronização'),
    ).toBeInTheDocument()
    expect(screen.getByText('Erro de sincronização')).toBeInTheDocument()
  })
})
