import {
  AuthError,
  type Session,
  type SupabaseClient,
  type User,
} from '@supabase/supabase-js'
import { vi, type Mock } from 'vitest'

export function createMockUser(email = 'pessoa@exemplo.com'): User {
  return {
    id: 'user-1',
    aud: 'authenticated',
    role: 'authenticated',
    email,
    app_metadata: {},
    user_metadata: {},
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
  } as unknown as User
}

export function createMockSession(user: User = createMockUser()): Session {
  return {
    access_token: 'access-token',
    refresh_token: 'refresh-token',
    expires_in: 3600,
    expires_at: 1767225600,
    token_type: 'bearer',
    user,
  } as unknown as Session
}

type AuthStateListener = (event: string, session: Session | null) => void

export interface MockSupabaseClientOptions {
  initialSession?: Session | null
  getSession?: () => Promise<{
    data: { session: Session | null }
    error: AuthError | null
  }>
  signInError?: AuthError | null
  signUpError?: AuthError | null
  signUpRequiresEmailConfirmation?: boolean
  signOutError?: AuthError | null
}

export interface MockSupabaseClient {
  client: SupabaseClient
  emitAuthState: (session: Session | null) => void
  getSession: Mock
  onAuthStateChange: Mock
  signInWithPassword: Mock
  signUp: Mock
  signOut: Mock
  unsubscribe: Mock
  listeners: Set<AuthStateListener>
}

/**
 * Cliente Supabase falso para testes: nenhuma conexão real é feita.
 * Os métodos de autenticação emitem eventos como o SDK real, para exercitar
 * o caminho completo do provider.
 */
export function createMockSupabaseClient(
  options: MockSupabaseClientOptions = {},
): MockSupabaseClient {
  const user = createMockUser()
  const session = createMockSession(user)
  const listeners = new Set<AuthStateListener>()

  function emit(event: string, nextSession: Session | null) {
    for (const listener of listeners) {
      listener(event, nextSession)
    }
  }

  const unsubscribe = vi.fn((listener: AuthStateListener) => {
    listeners.delete(listener)
  })

  const getSession = vi.fn(
    options.getSession ??
      (async () => ({
        data: { session: options.initialSession ?? null },
        error: null,
      })),
  )

  const onAuthStateChange = vi.fn((callback: AuthStateListener) => {
    listeners.add(callback)
    return {
      data: {
        subscription: {
          unsubscribe: () => unsubscribe(callback),
        },
      },
    }
  })

  const signInWithPassword = vi.fn(
    async (_credentials: { email: string; password: string }) => {
      void _credentials
      if (options.signInError) {
        return {
          data: { user: null, session: null },
          error: options.signInError,
        }
      }
      emit('SIGNED_IN', session)
      return { data: { user, session }, error: null }
    },
  )

  const signUp = vi.fn(
    async (_credentials: { email: string; password: string }) => {
      void _credentials
      if (options.signUpError) {
        return {
          data: { user: null, session: null },
          error: options.signUpError,
        }
      }
      if (options.signUpRequiresEmailConfirmation) {
        return { data: { user, session: null }, error: null }
      }
      emit('SIGNED_IN', session)
      return { data: { user, session }, error: null }
    },
  )

  const signOut = vi.fn(async () => {
    if (!options.signOutError) {
      emit('SIGNED_OUT', null)
    }
    return { error: options.signOutError ?? null }
  })

  const client = {
    auth: {
      getSession,
      onAuthStateChange,
      signInWithPassword,
      signUp,
      signOut,
    },
  } as unknown as SupabaseClient

  return {
    client,
    emitAuthState: (nextSession) => emit('SIGNED_IN', nextSession),
    getSession,
    onAuthStateChange,
    signInWithPassword,
    signUp,
    signOut,
    unsubscribe,
    listeners,
  }
}
