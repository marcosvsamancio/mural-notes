import { createContext, useContext } from 'react'
import type { PowerSyncService, PowerSyncSyncState } from './powerSyncService'

export interface SyncContextValue {
  syncState: PowerSyncSyncState
  service: PowerSyncService
}

export const SyncContext = createContext<SyncContextValue | null>(null)

export function useSync(): SyncContextValue {
  const context = useContext(SyncContext)
  if (!context) {
    throw new Error('useSync deve ser usado dentro de <PowerSyncProvider>.')
  }
  return context
}
