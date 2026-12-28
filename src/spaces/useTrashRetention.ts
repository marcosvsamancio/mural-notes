import { useEffect, useState } from 'react'
import { getSupabaseClient } from '../auth/supabaseClient'

/** Prazo da Lixeira do espaço; offline usa a última cópia (ou 30 dias). */
export function useTrashRetention(spaceId: string | null) {
  const [loaded, setLoaded] = useState<{ spaceId: string; days: number }>()
  useEffect(() => {
    if (!spaceId) return
    const load = async () => {
      const key = `mural.retention.${spaceId}`
      let days = 30
      try {
        days = Number(localStorage.getItem(key)) || days
        const { data } = await getSupabaseClient().rpc('get_trash_retention', { p_space: spaceId })
        if (typeof data === 'number') {
          days = data
          localStorage.setItem(key, String(data))
        }
      } catch {
        // Offline ou sem armazenamento.
      }
      setLoaded({ spaceId, days })
    }
    void load()
  }, [spaceId])
  return loaded && loaded.spaceId === spaceId ? loaded.days : 30
}
