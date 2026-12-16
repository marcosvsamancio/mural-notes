import { useEffect, useState } from 'react'
import { useAuth } from '../auth/auth-context'
import { SPACE_COUNTS_SQL, fetchSpacesForUser } from '../spaces/spacesQuery'
import type { SpaceRow } from './schema'
import { useSync } from './sync-context'
import styles from './SyncDiagnosticsSection.module.css'

interface SyncDiagnosticsData {
  spacesCount: number
  spaceMembersCount: number
  cardsCount: number
  spaces: Array<Pick<SpaceRow, 'id' | 'name'>>
}

/**
 * Diagnóstico mínimo do banco PowerSync local (somente desenvolvimento):
 * contagens reais do SQLite do usuário autenticado, espaços locais e estado
 * bruto da sincronização. Nenhum segredo (JWT, tokens ou chaves) é exibido.
 */
interface LoadedDiagnostics {
  userId: string
  data: SyncDiagnosticsData
}

export function SyncDiagnosticsSection() {
  const { user } = useAuth()
  const { service, syncState } = useSync()
  const [loaded, setLoaded] = useState<LoadedDiagnostics | null>(null)
  const [errorForUserId, setErrorForUserId] = useState<string | null>(null)

  const userId = user?.id ?? null
  const data =
    userId !== null && loaded?.userId === userId ? loaded.data : null
  const errorMessage = userId !== null && errorForUserId === userId
    ? 'Não foi possível ler as contagens do banco local.'
    : null

  useEffect(() => {
    if (!userId) {
      return
    }

    const database = service.getDatabase()
    if (!database) {
      return
    }

    const currentUserId = userId
    const currentDatabase = database
    let cancelled = false

    async function load() {
      try {
        const [spacesCountRows, membersCountRows, cardsCountRows, spaces] =
          await Promise.all([
            currentDatabase.getAll<{ n: number }>(SPACE_COUNTS_SQL.spaces),
            currentDatabase.getAll<{ n: number }>(SPACE_COUNTS_SQL.spaceMembers),
            currentDatabase.getAll<{ n: number }>(SPACE_COUNTS_SQL.cards),
            fetchSpacesForUser(currentDatabase, currentUserId),
          ])

        if (cancelled) {
          return
        }

        setErrorForUserId(null)
        setLoaded({
          userId: currentUserId,
          data: {
            spacesCount: spacesCountRows[0]?.n ?? 0,
            spaceMembersCount: membersCountRows[0]?.n ?? 0,
            cardsCount: cardsCountRows[0]?.n ?? 0,
            spaces: spaces.map((space) => ({
              id: space.id,
              name: space.name,
            })),
          },
        })
      } catch {
        if (!cancelled) {
          setErrorForUserId(currentUserId)
        }
      }
    }

    void load()

    return () => {
      cancelled = true
    }
    // Recarrega quando o banco/usuário muda e nas transições de sincronização (syncState).
  }, [service, userId, syncState])

  const database = service.getDatabase()
  const status = database?.currentStatus
  const progress = status?.downloadProgress

  return (
    <section
      className={styles.section}
      aria-labelledby="sync-diagnostics-title"
    >
      <div className={styles.heading}>
        <h2 id="sync-diagnostics-title" className={styles.title}>
          Banco local sincronizado (diagnóstico)
        </h2>
        <span className={styles.badge}>somente desenvolvimento</span>
      </div>

      <p className={styles.description}>
        Contagens reais do SQLite OPFS do usuário autenticado. Nenhum segredo é
        exibido.
      </p>

      {errorMessage && (
        <p className={styles.error} role="alert">
          {errorMessage}
        </p>
      )}

      <dl className={styles.grid}>
        <div className={styles.item}>
          <dt>Usuário autenticado</dt>
          <dd>
            <code>{userId ?? '—'}</code>
          </dd>
        </div>
        <div className={styles.item}>
          <dt>Estado de sincronização</dt>
          <dd>{syncState.kind}</dd>
        </div>
        <div className={styles.item}>
          <dt>hasSynced</dt>
          <dd>{status ? String(status.hasSynced ?? '—') : '—'}</dd>
        </div>
        <div className={styles.item}>
          <dt>Última sincronização</dt>
          <dd>
            {status?.lastSyncedAt
              ? status.lastSyncedAt.toLocaleString('pt-BR')
              : '—'}
          </dd>
        </div>
        <div className={styles.item}>
          <dt>Progresso de download</dt>
          <dd>
            {progress
              ? `${progress.downloadedOperations}/${progress.totalOperations} operações`
              : '—'}
          </dd>
        </div>
        <div className={styles.item}>
          <dt>spaces</dt>
          <dd>{data ? data.spacesCount : '…'}</dd>
        </div>
        <div className={styles.item}>
          <dt>space_members</dt>
          <dd>{data ? data.spaceMembersCount : '…'}</dd>
        </div>
        <div className={styles.item}>
          <dt>cards</dt>
          <dd>{data ? data.cardsCount : '…'}</dd>
        </div>
      </dl>

      {data && data.spaces.length > 0 ? (
        <ul className={styles.spaceList}>
          {data.spaces.map((space) => (
            <li key={space.id} className={styles.spaceItem}>
              <span>{space.name}</span>
              <code>{space.id}</code>
            </li>
          ))}
        </ul>
      ) : (
        data && <p className={styles.description}>Nenhum espaço local.</p>
      )}
    </section>
  )
}
