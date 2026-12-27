import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { useAuth } from '../auth/auth-context'
import { getSupabaseClient } from '../auth/supabaseClient'

// Nomes vêm do servidor e ficam guardados no aparelho para uso offline.
type State = { userId: string; names: Record<string, string>; loaded: boolean }
let state: State = { userId: '', names: {}, loaded: false }
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
function publish(next: State) {
  state = next
  try {
    localStorage.setItem(`mural.names.${next.userId}`, JSON.stringify(next.names))
  } catch {
    // Sem armazenamento: os nomes só não ficam disponíveis offline.
  }
  listeners.forEach((listener) => listener())
}
function cached(userId: string): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(`mural.names.${userId}`) ?? '{}') as Record<string, string>
  } catch {
    return {}
  }
}

async function load(userId: string) {
  try {
    const { data, error } = await getSupabaseClient().rpc('list_profiles')
    if (error || !data || state.userId !== userId) return
    const rows = data as { user_id: string; display_name: string }[]
    publish({ userId, loaded: true, names: Object.fromEntries(rows.map((r) => [r.user_id, r.display_name])) })
  } catch {
    // Offline ou sem configuração: mantém o que já havia.
  }
}

export function useProfiles() {
  const userId = useAuth().user?.id ?? ''
  const snapshot = useSyncExternalStore(subscribe, () => state)
  useEffect(() => {
    if (!userId) return
    if (state.userId !== userId) publish({ userId, names: cached(userId), loaded: false })
    void load(userId)
  }, [userId])
  const save = useCallback(
    async (name: string) => {
      try {
        const { error } = await getSupabaseClient().rpc('set_display_name', { p_name: name })
        if (error) return false
        await load(userId)
        return true
      } catch {
        return false
      }
    },
    [userId],
  )
  const mine = snapshot.userId === userId
  return { userId, names: mine ? snapshot.names : {}, loaded: mine && snapshot.loaded, save }
}
