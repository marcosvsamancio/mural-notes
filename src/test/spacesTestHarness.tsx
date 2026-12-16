import type { User } from '@supabase/supabase-js'
import { render } from '@testing-library/react'
import type { ReactElement } from 'react'
import { vi } from 'vitest'
import { AuthProvider } from '../auth/AuthProvider'
import { PowerSyncProvider } from '../sync/PowerSyncProvider'
import { PowerSyncService } from '../sync/powerSyncService'
import type { SpaceRow } from '../sync/schema'
import { SpacesProvider } from '../spaces/SpacesProvider'
import {
  createFakeDatabaseFactory,
  type FakeDatabaseFactory,
  type FakePowerSyncDatabaseOptions,
} from './fakePowerSyncDatabase'
import {
  createMockSession,
  createMockSupabaseClient,
  createMockUser,
  type MockSupabaseClientOptions,
} from './mockSupabaseClient'

export function makeSpace(id: string, name: string): SpaceRow {
  return {
    id,
    name,
    created_by: 'user-1',
    created_at: '2026-01-01T00:00:00.000Z',
    timezone: 'America/Sao_Paulo',
  }
}

export function sessionForUser(userId: string) {
  const user = { ...createMockUser(), id: userId } as User
  return createMockSession(user)
}

export interface SpacesHarness {
  fakeFactory: FakeDatabaseFactory
  service: PowerSyncService
  supabaseMock: ReturnType<typeof createMockSupabaseClient>
  renderWithSpaces: (element: ReactElement) => ReturnType<typeof render>
}

export function createSpacesHarness(
  supabaseOptions: MockSupabaseClientOptions,
  fakeOptions: FakePowerSyncDatabaseOptions = {},
): SpacesHarness {
  const fakeFactory = createFakeDatabaseFactory(fakeOptions)
  const supabaseMock = createMockSupabaseClient(supabaseOptions)
  const service = new PowerSyncService({
    endpoint: 'https://example.invalid',
    createDatabase: fakeFactory.factory,
    createAuthenticator: () => ({
      resolveCredentials: vi.fn(async () => 'jwt-de-teste'),
    }),
  })

  function renderWithSpaces(element: ReactElement) {
    return render(
      <AuthProvider supabaseClient={supabaseMock.client}>
        <PowerSyncProvider service={service}>
          <SpacesProvider>{element}</SpacesProvider>
        </PowerSyncProvider>
      </AuthProvider>,
    )
  }

  return { fakeFactory, service, supabaseMock, renderWithSpaces }
}
