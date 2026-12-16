import { createClient, type SupabaseClient } from '@supabase/supabase-js'

export interface SupabaseConfig {
  url: string
  anonKey: string
}

/** Variáveis de ambiente aceitas na resolução da configuração (sem importar valores reais). */
export type SupabaseEnv = Readonly<Record<string, string | undefined>>

export class SupabaseConfigError extends Error {
  readonly missingVariables: readonly string[]

  constructor(missingVariables: readonly string[]) {
    super(
      `Configuração do Supabase ausente: defina ${missingVariables.join(', ')} ` +
        'no arquivo .env.local (consulte .env.example).',
    )
    this.name = 'SupabaseConfigError'
    this.missingVariables = missingVariables
  }
}

function clean(value: string | undefined): string | undefined {
  const trimmed = value?.trim()
  return trimmed ? trimmed : undefined
}

/**
 * Resolve URL e chave pública a partir das variáveis de ambiente.
 * Nunca inclui os valores na mensagem de erro — apenas os nomes ausentes.
 *
 * A chave primária é `VITE_SUPABASE_ANON_KEY`. Projetos novos do Supabase usam
 * a chave publicável (`VITE_SUPABASE_PUBLISHABLE_KEY`) como substituta direta
 * da anon key, por isso ela é aceita como alternativa quando a primeira não
 * está definida.
 */
export function resolveSupabaseConfig(env: SupabaseEnv): SupabaseConfig {
  const url = clean(env.VITE_SUPABASE_URL)
  const anonKey =
    clean(env.VITE_SUPABASE_ANON_KEY) ??
    clean(env.VITE_SUPABASE_PUBLISHABLE_KEY)

  const missingVariables: string[] = []
  if (!url) {
    missingVariables.push('VITE_SUPABASE_URL')
  }
  if (!anonKey) {
    missingVariables.push('VITE_SUPABASE_ANON_KEY')
  }

  if (!url || !anonKey) {
    throw new SupabaseConfigError(missingVariables)
  }

  return { url, anonKey }
}

let cachedClient: SupabaseClient | null = null

/**
 * Cliente Supabase singleton. Criado uma única vez, sob demanda; componentes
 * React nunca devem chamar `createClient` diretamente.
 */
export function getSupabaseClient(): SupabaseClient {
  if (cachedClient) {
    return cachedClient
  }

  const { url, anonKey } = resolveSupabaseConfig(import.meta.env)

  cachedClient = createClient(url, anonKey, {
    auth: {
      // A persistência e o armazenamento da sessão são responsabilidade do SDK.
      persistSession: true,
      autoRefreshToken: true,
    },
  })

  return cachedClient
}

export interface SupabaseClientResolution {
  client: SupabaseClient | null
  configError: string | null
}

/** Como `getSupabaseClient`, mas devolve a mensagem de erro em vez de lançar. */
export function tryGetSupabaseClient(): SupabaseClientResolution {
  try {
    return { client: getSupabaseClient(), configError: null }
  } catch (error) {
    if (error instanceof SupabaseConfigError) {
      return { client: null, configError: error.message }
    }
    return {
      client: null,
      configError:
        'Não foi possível inicializar o Supabase. Verifique a configuração local.',
    }
  }
}

/** Apenas para testes: limpa o singleton entre cenários. */
export function resetSupabaseClientForTests(): void {
  cachedClient = null
}
