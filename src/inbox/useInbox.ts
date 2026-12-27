import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { useAuth } from '../auth/auth-context'
import { getSupabaseClient } from '../auth/supabaseClient'
import { useSpaces } from '../spaces/spaces-context'
import type { PowerSyncDatabaseLike } from '../sync/powerSyncDatabase'
import { useSync } from '../sync/sync-context'
import { eventTime, type SpaceEvent } from './events'

// "Visto até" (horário do servidor): vale para a conta; cópia local para offline.
const seen = new Map<string, number>()
const listeners = new Set<() => void>()
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => void listeners.delete(l)
}
function remember(key: string, value: number) {
  if ((seen.get(key) ?? -1) >= value) return
  seen.set(key, value)
  try {
    localStorage.setItem(`mural.seen.${key}`, String(value))
  } catch {
    // Sem armazenamento: vale só até fechar o app.
  }
  listeners.forEach((l) => l())
}

export function useInbox() {
  const userId = useAuth().user?.id ?? ''
  const spaceId = useSpaces().currentSpace?.id ?? ''
  const database = useSync().service.getDatabase()
  const key = `${userId}.${spaceId}`
  const [data, setData] = useState<{ spaceId: string; events: SpaceEvent[] }>({ spaceId: '', events: [] })
  const seenAt = useSyncExternalStore(subscribe, () => seen.get(key))

  useEffect(() => {
    if (!database || !spaceId) return
    const controller = new AbortController()
    ;(database as PowerSyncDatabaseLike).watchWithCallback(
      'SELECT id, actor_id, kind, card_id, title, created_at FROM space_events WHERE space_id = ?',
      [spaceId],
      { onResult: (r) => setData({ spaceId, events: (r.array ?? []) as SpaceEvent[] }) },
      { signal: controller.signal },
    )
    return () => controller.abort()
  }, [database, spaceId])

  useEffect(() => {
    if (!userId || !spaceId) return
    const load = async () => {
      let value = 0
      try {
        value = Number(localStorage.getItem(`mural.seen.${key}`)) || 0
        const { data: server } = await getSupabaseClient().rpc('inbox_seen_at', { p_space: spaceId })
        if (server) value = Math.max(value, eventTime(server as string))
      } catch {
        // Offline: usa a cópia local.
      }
      remember(key, value)
    }
    void load()
  }, [userId, spaceId, key])

  const markSeen = useCallback(
    (until: number) => {
      remember(key, until)
      try {
        void getSupabaseClient()
          .rpc('mark_inbox_seen', { p_space: spaceId, p_until: new Date(until).toISOString() })
          .then(() => {}, () => {})
      } catch {
        // Sem conexão: fica na cópia local.
      }
    },
    [key, spaceId],
  )

  const events = data.spaceId === spaceId ? data.events : []
  const unread =
    seenAt === undefined
      ? 0
      : events.filter((e) => e.actor_id !== userId && eventTime(e.created_at) > seenAt).length
  return { userId, events, seenAt, unread, markSeen }
}

export type InboxMode = { onlyNew: boolean; days: number }
export function readInboxMode(): InboxMode {
  try {
    const saved = JSON.parse(localStorage.getItem('mural.inboxMode') ?? '') as InboxMode
    return { onlyNew: !!saved.onlyNew, days: [1, 7, 30].includes(saved.days) ? saved.days : 7 }
  } catch {
    return { onlyNew: false, days: 7 }
  }
}
