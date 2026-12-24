import type { Session } from '@supabase/supabase-js'

/** Falha de rede ao validar/renovar a sessão (não é sessão inválida). */
export function isNetworkAuthError(error: unknown): boolean {
  const e = error as { name?: string; message?: string } | null
  return (
    e?.name === 'AuthRetryableFetchError' ||
    /failed to fetch|networkerror|load failed/i.test(e?.message ?? '')
  )
}

/**
 * Lê a sessão que o Supabase guardou no aparelho, sem falar com o servidor.
 * Serve só para abrir o app em modo local quando não há rede; nenhum envio
 * acontece sem um login que o servidor aceite.
 */
export function readStoredSession(storage: Pick<Storage, 'length' | 'key' | 'getItem'>): Session | null {
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i)
    if (!key || !/^sb-.+-auth-token$/.test(key)) continue
    try {
      const parsed = JSON.parse(storage.getItem(key) ?? 'null') as Partial<Session> | null
      if (parsed?.user?.id && parsed.refresh_token) return parsed as Session
    } catch {
      // Valor ilegível: ignora.
    }
  }
  return null
}
