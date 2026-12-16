import type { ReactNode } from 'react'
import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { useAuth } from '../auth/auth-context'
import { SyncContext, type SyncContextValue } from './sync-context'
import {
  getDefaultPowerSyncService,
  type PowerSyncService,
} from './powerSyncService'

interface PowerSyncProviderProps {
  children: ReactNode
  /** Injetável para testes; em produção usa o serviço singleton do aplicativo. */
  service?: PowerSyncService | undefined
}

/**
 * Liga o ciclo de vida do PowerSync ao ciclo de vida da sessão Supabase:
 * conecta (download-only) somente depois que a sessão foi recuperada e há
 * usuário; no logout ou na troca de conta, o serviço desconecta, limpa e
 * fecha o banco da conta anterior antes de abrir o da seguinte.
 *
 * Os efeitos apenas delegam ao serviço, que deduplica conexões repetidas
 * (StrictMode) e serializa conectar/limpar — por isso não há limpeza aqui
 * em cleanup de efeito, que desmontaria/remontaria a conexão a cada mount.
 */
export function PowerSyncProvider({ children, service }: PowerSyncProviderProps) {
  const { user, isLoading } = useAuth()
  const resolvedService = useMemo(
    () => service ?? getDefaultPowerSyncService(),
    [service],
  )

  const userId = user?.id ?? null

  useEffect(() => {
    if (isLoading) {
      return
    }
    void resolvedService.syncUser(userId).catch(() => {
      // O serviço registra o erro no estado de sincronização; a sessão do
      // Supabase não é encerrada por falhas de conexão do PowerSync.
    })
  }, [resolvedService, userId, isLoading])

  const syncState = useSyncExternalStore(
    resolvedService.subscribe,
    resolvedService.getState,
    resolvedService.getState,
  )

  const value = useMemo<SyncContextValue>(
    () => ({ syncState, service: resolvedService }),
    [resolvedService, syncState],
  )

  return <SyncContext.Provider value={value}>{children}</SyncContext.Provider>
}
