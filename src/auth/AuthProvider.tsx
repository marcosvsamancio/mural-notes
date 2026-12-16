import {
  AuthError,
  type Session,
  type SupabaseClient,
} from '@supabase/supabase-js'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AuthContext,
  type AuthContextValue,
  type AuthProviderProps,
  type SignInResult,
  type SignOutResult,
  type SignUpResult,
} from './auth-context'
import { tryGetSupabaseClient } from './supabaseClient'

function missingClientError(): AuthError {
  return new AuthError(
    'O Supabase não está configurado. Verifique as variáveis de ambiente.',
    500,
  )
}

export function AuthProvider({ children, supabaseClient }: AuthProviderProps) {
  const resolution = useMemo(
    () =>
      supabaseClient
        ? { client: supabaseClient, configError: null }
        : tryGetSupabaseClient(),
    [supabaseClient],
  )
  const client: SupabaseClient | null = resolution.client

  const [session, setSession] = useState<Session | null>(null)
  const [isLoading, setIsLoading] = useState<boolean>(() => client !== null)

  useEffect(() => {
    if (!client) {
      return
    }

    let isMounted = true
    let receivedAuthEvent = false

    const {
      data: { subscription },
    } = client.auth.onAuthStateChange((_event, nextSession) => {
      receivedAuthEvent = true
      if (!isMounted) {
        return
      }
      setSession(nextSession)
      setIsLoading(false)
    })

    client.auth
      .getSession()
      .then(({ data, error }) => {
        // Se um evento de autenticação já chegou, ele é a fonte mais recente
        // e o resultado do getSession (possivelmente anterior) é ignorado.
        if (!isMounted || receivedAuthEvent) {
          return
        }
        if (!error) {
          setSession(data.session)
        }
        setIsLoading(false)
      })
      .catch(() => {
        if (isMounted && !receivedAuthEvent) {
          setIsLoading(false)
        }
      })

    return () => {
      isMounted = false
      subscription.unsubscribe()
    }
  }, [client])

  const signIn = useCallback(
    async (email: string, password: string): Promise<SignInResult> => {
      if (!client) {
        return { error: missingClientError() }
      }
      const { error } = await client.auth.signInWithPassword({ email, password })
      return { error }
    },
    [client],
  )

  const signUp = useCallback(
    async (email: string, password: string): Promise<SignUpResult> => {
      if (!client) {
        return {
          error: missingClientError(),
          needsEmailConfirmation: false,
          user: null,
        }
      }
      const {
        data: { user, session: newSession },
        error,
      } = await client.auth.signUp({ email, password })

      if (error) {
        return { error, needsEmailConfirmation: false, user: null }
      }

      // Sem sessão com usuário presente, o Supabase exige confirmação de
      // e-mail: o cadastro não concede acesso ainda.
      return {
        error: null,
        needsEmailConfirmation: user !== null && newSession === null,
        user,
      }
    },
    [client],
  )

  const signOut = useCallback(async (): Promise<SignOutResult> => {
    if (!client) {
      return { error: missingClientError() }
    }
    const { error } = await client.auth.signOut()
    return { error }
  }, [client])

  const value = useMemo<AuthContextValue>(
    () => ({
      user: session?.user ?? null,
      session,
      isLoading,
      configError: resolution.configError,
      signIn,
      signUp,
      signOut,
    }),
    [session, isLoading, resolution.configError, signIn, signUp, signOut],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
