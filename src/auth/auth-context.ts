import type {
  AuthError,
  Session,
  SupabaseClient,
  User,
} from '@supabase/supabase-js'
import { createContext, useContext } from 'react'

export interface SignInResult {
  error: AuthError | null
}

export interface SignUpResult {
  error: AuthError | null
  /** `true` quando o cadastro foi aceito mas não há sessão (confirmação de e-mail pendente). */
  needsEmailConfirmation: boolean
  user: User | null
}

export interface SignOutResult {
  error: AuthError | null
}

export interface AuthContextValue {
  user: User | null
  session: Session | null
  isLoading: boolean
  /** Mensagem clara quando as variáveis de ambiente do Supabase estão ausentes. */
  configError: string | null
  signIn: (email: string, password: string) => Promise<SignInResult>
  signUp: (email: string, password: string, name?: string) => Promise<SignUpResult>
  signOut: () => Promise<SignOutResult>
}

export interface AuthProviderProps {
  children: React.ReactNode
  /** Injetável para testes; em produção usa o singleton de `supabaseClient`. */
  supabaseClient?: SupabaseClient | undefined
}

export const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth deve ser usado dentro de <AuthProvider>.')
  }
  return context
}
