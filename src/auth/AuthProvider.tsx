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
import { isNetworkAuthError, readStoredSession } from './storedSession'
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

    const {
      data: { subscription },
    } = client.auth.onAuthStateChange((_event, nextSession) => {
      if (!isMounted) {
        return
      }
      setSession(nextSession)
      setIsLoading(false)
    })

    // Sem rede e com o token vencido, o Supabase demora ~25 s para desistir e
    // depois espera ~60 s antes de renovar de novo. Por isso: sem rede, abrimos
    // já em modo local com a sessão guardada no aparelho; com rede lenta,
    // esperamos 3 s; e seguimos tentando renovar enquanto estiver em modo local.
    let usingStored = false
    let retryTimer: ReturnType<typeof setTimeout> | undefined
    let fallbackTimer: ReturnType<typeof setTimeout> | undefined

    function openWithStoredSession(): boolean {
      const stored = readStoredSession(window.localStorage)
      if (!stored) return false
      usingStored = true
      setSession((current) => current ?? stored)
      setIsLoading(false)
      return true
    }

    function loadSession() {
      clearTimeout(retryTimer)
      clearTimeout(fallbackTimer)
      if (!navigator.onLine && openWithStoredSession()) return
      fallbackTimer = setTimeout(() => {
        if (isMounted) openWithStoredSession()
      }, 3000)
      client!.auth
        .getSession()
        .then(({ data, error }) => {
          if (!isMounted) return
          clearTimeout(fallbackTimer)
          if (!error) {
            usingStored = false
            setSession(data.session)
            setIsLoading(false)
          } else if (isNetworkAuthError(error)) {
            if (!openWithStoredSession()) setIsLoading(false)
            retryTimer = setTimeout(loadSession, 20000)
          } else {
            setIsLoading(false)
          }
        })
        .catch(() => {
          if (isMounted) setIsLoading(false)
        })
    }

    loadSession()
    const onOnline = () => {
      if (usingStored) loadSession()
    }
    window.addEventListener('online', onOnline)

    return () => {
      isMounted = false
      clearTimeout(retryTimer)
      clearTimeout(fallbackTimer)
      window.removeEventListener('online', onOnline)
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
    async (email: string, password: string, name?: string): Promise<SignUpResult> => {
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
      } = await client.auth.signUp({
        email,
        password,
        ...(name ? { options: { data: { display_name: name.trim() } } } : {}),
      })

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
