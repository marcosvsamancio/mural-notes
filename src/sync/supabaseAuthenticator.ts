import type { Authenticator } from '@powersync/web'
import type { Session, SupabaseClient } from '@supabase/supabase-js'

/**
 * Fonte mínima da sessão Supabase usada pelo authenticator. É estruturalmente
 * compatível com `SupabaseClient`, mas permite testar sem rede.
 */
export interface SupabaseSessionSource {
  auth: {
    getSession: () => Promise<{
      data: { session: Session | null }
      error: unknown
    }>
    refreshSession: () => Promise<{
      data: { session: Session | null }
      error: unknown
    }>
  }
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw signal.reason
  }
}

/**
 * Authenticator do PowerSync integrado ao Supabase Auth.
 *
 * - `resolveCredentials()` lê sempre a sessão atual do SDK do Supabase
 *   (que renova o access token automaticamente) e devolve o `access_token`
 *   do usuário. Nunca usa anon/publishable key como JWT de usuário.
 * - `invalidateCredentials()` (chamado pelo SDK quando o token está para
 *   vencer, venceu ou foi rejeitado) pede a renovação imediata da sessão ao
 *   Supabase; o próximo `resolveCredentials()` aguarda essa renovação, então
 *   nenhum token vencido fica em cache.
 * - Sem sessão, ou com sessão de outro usuário, lança erro: o SDK trata como
 *   falha temporária e tenta novamente, sem encerrar a sessão do Supabase.
 * - Nenhum token é registrado em log.
 */
export class SupabaseAuthenticator implements Authenticator {
  readonly #sessionSource: SupabaseSessionSource
  readonly #expectedUserId: string | undefined
  #pendingRefresh: Promise<unknown> | null = null

  constructor(
    sessionSource: SupabaseSessionSource | SupabaseClient,
    expectedUserId?: string,
  ) {
    this.#sessionSource = sessionSource
    this.#expectedUserId = expectedUserId
  }

  async resolveCredentials(options?: {
    abort?: AbortSignal
  }): Promise<string> {
    throwIfAborted(options?.abort)

    if (this.#pendingRefresh) {
      const pending = this.#pendingRefresh
      this.#pendingRefresh = null
      try {
        await pending
      } catch {
        // A renovação falhou; seguimos para a leitura da sessão abaixo, que
        // lançará um erro claro se ainda assim não houver sessão válida.
      }
    }

    throwIfAborted(options?.abort)

    const { data, error } = await this.#sessionSource.auth.getSession()

    throwIfAborted(options?.abort)

    if (error) {
      throw new Error(
        'Não foi possível obter a sessão do Supabase para sincronizar.',
      )
    }

    const session = data.session
    if (!session) {
      throw new Error('Nenhuma sessão do Supabase disponível para sincronizar.')
    }

    if (
      this.#expectedUserId &&
      session.user?.id !== this.#expectedUserId
    ) {
      throw new Error(
        'A sessão do Supabase pertence a outro usuário; a sincronização foi recusada.',
      )
    }

    return session.access_token
  }

  invalidateCredentials(): void {
    // Pede a renovação imediata ao SDK do Supabase. O próximo
    // resolveCredentials() aguarda esta promise antes de ler a sessão.
    this.#pendingRefresh = this.#sessionSource.auth
      .refreshSession()
      .catch(() => null)
  }
}
