import { useSync } from '../../sync/sync-context'
import type { PowerSyncSyncState } from '../../sync/powerSyncService'
import styles from './SyncStatusIndicator.module.css'

function labelFor(state: PowerSyncSyncState): string {
  switch (state.kind) {
    case 'idle':
      return 'Sincronização parada'
    case 'not-configured':
      return 'Sincronização não configurada'
    case 'connecting':
      return 'Conectando'
    case 'syncing':
      return 'Sincronizando'
    case 'synced':
      return 'Sincronizado'
    case 'offline':
      return 'Sem conexão'
    case 'error':
      return 'Erro de sincronização'
  }
}

export function SyncStatusIndicator() {
  const { syncState } = useSync()
  const label = labelFor(syncState)
  const detail = 'message' in syncState ? syncState.message : undefined

  return (
    <span
      className={`${styles.indicator} ${styles[syncState.kind] ?? ''}`}
      role="status"
      aria-label={`Sincronização: ${label}`}
      title={detail ?? label}
    >
      <span className={styles.dot} aria-hidden="true" />
      <span className={styles.label}>{label}</span>
    </span>
  )
}
