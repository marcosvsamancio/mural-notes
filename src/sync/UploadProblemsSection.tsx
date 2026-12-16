import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../auth/auth-context'
import { useSync } from './sync-context'
import {
  deleteQuarantine,
  listQuarantine,
  listRejections,
  setQuarantineStatus,
  setRejectionStatus,
  type QuarantineRow,
  type RejectionRow,
} from './uploadProblems'
import {
  reprocessQuarantine,
  reprocessRejection,
  tryCreateDefaultUploadHandler,
  type ReprocessOutcome,
  type UploaderDatabase,
} from './uploader'
import styles from './UploadProblemsSection.module.css'

function asUploaderDb(db: unknown): UploaderDatabase | null {
  if (db === null || typeof db !== 'object') return null
  const candidate = db as Partial<UploaderDatabase>
  if (
    typeof candidate.execute !== 'function' ||
    typeof candidate.getAll !== 'function' ||
    typeof candidate.getNextCrudTransaction !== 'function' ||
    typeof candidate.getClientId !== 'function'
  ) {
    return null
  }
  return candidate as UploaderDatabase
}

function formatDate(value: string | null | undefined): string {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('pt-BR')
}

function outcomeMessage(outcome: ReprocessOutcome): string {
  if (outcome.status === 'accepted') return 'Operação reprocessada e aceita.'
  if (outcome.status === 'permanent-rejection') {
    return 'Reprocessada, mas o servidor rejeitou novamente (registrado).'
  }
  return 'Ainda não pode ser reprocessada: o problema estrutural continua.'
}

/**
 * Tarefa 7.9.8 — problemas de sincronização aguardando revisão: operações
 * em quarentena local e rejeições permanentes registradas, com
 * reprocessamento e descarte explícitos (confirmação). Nada é removido
 * automaticamente; o indicador mostra a quantidade de itens ativos.
 */
export function UploadProblemsSection() {
  const { user } = useAuth()
  const { service } = useSync()
  const [quarantine, setQuarantine] = useState<QuarantineRow[]>([])
  const [rejections, setRejections] = useState<RejectionRow[]>([])
  const [notice, setNotice] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  const database = asUploaderDb(service.getDatabase())
  const userId = user?.id ?? null

  const refresh = useCallback(async () => {
    if (!database) return
    const [q, r] = await Promise.all([
      listQuarantine(database),
      listRejections(database),
    ])
    setQuarantine(q)
    setRejections(r)
  }, [database])

  useEffect(() => {
    if (!database) return
    let cancelled = false
    const currentDatabase = database
    void (async () => {
      try {
        const [q, r] = await Promise.all([
          listQuarantine(currentDatabase),
          listRejections(currentDatabase),
        ])
        if (!cancelled) {
          setQuarantine(q)
          setRejections(r)
        }
      } catch {
        // Sem leitura disponível: contadores permanecem zerados.
      }
    })()
    return () => {
      cancelled = true
    }
  }, [database, userId])

  const activeQuarantine = quarantine.filter(
    (row) => row.status === 'quarantined' || row.status === 'blocked-unpreservable',
  )
  const activeRejections = rejections.filter((row) => row.status === 'recorded')
  const blockedCount = activeQuarantine.filter(
    (row) => row.status === 'blocked-unpreservable',
  ).length
  const totalActive = activeQuarantine.length + activeRejections.length
  const quarantinedEntityIds = new Set(
    activeQuarantine.map((row) => row.entity_id).filter(Boolean),
  )

  async function handleReprocessQuarantine(row: QuarantineRow) {
    if (!database || !userId) return
    const handler = tryCreateDefaultUploadHandler()
    if (!handler) {
      setNotice('Upload não configurado neste ambiente.')
      return
    }
    setBusyId(row.id)
    try {
      const outcome = await reprocessQuarantine(database, row.id, handler, userId)
      setNotice(outcomeMessage(outcome))
      await refresh()
    } catch {
      setNotice('Falha ao reprocessar. A operação continua preservada.')
    } finally {
      setBusyId(null)
    }
  }

  async function handleDiscardQuarantine(row: QuarantineRow) {
    if (!database) return
    const isBlocked = row.status === 'blocked-unpreservable'
    const confirmed = window.confirm(
      isBlocked
        ? 'Dispensar apenas o diagnóstico? A operação continua pendente na fila e bloqueada.'
        : 'Descartar esta operação em quarentena? O conteúdo preservado será removido.',
    )
    if (!confirmed) return
    setBusyId(row.id)
    try {
      if (isBlocked) {
        await setQuarantineStatus(database, row.id, 'discarded')
        setNotice('Diagnóstico dispensado. A operação continua na fila.')
      } else {
        await setQuarantineStatus(database, row.id, 'discarded')
        await deleteQuarantine(database, row.id)
        setNotice('Operação descartada pelo usuário.')
      }
      await refresh()
    } catch {
      setNotice('Não foi possível descartar agora.')
    } finally {
      setBusyId(null)
    }
  }

  async function handleReprocessRejection(row: RejectionRow) {
    if (!database || !userId) return
    const handler = tryCreateDefaultUploadHandler()
    if (!handler) {
      setNotice('Upload não configurado neste ambiente.')
      return
    }
    setBusyId(row.id)
    try {
      const outcome = await reprocessRejection(database, row.id, handler, userId)
      setNotice(outcomeMessage(outcome))
      await refresh()
    } catch {
      setNotice('Falha ao reprocessar. O registro continua preservado.')
    } finally {
      setBusyId(null)
    }
  }

  async function handleDiscardRejection(row: RejectionRow) {
    if (!database) return
    if (!window.confirm('Descartar este registro de rejeição?')) return
    setBusyId(row.id)
    try {
      await setRejectionStatus(database, row.id, 'discarded')
      setNotice('Registro descartado pelo usuário.')
      await refresh()
    } catch {
      setNotice('Não foi possível descartar agora.')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <section className={styles.section} aria-labelledby="upload-problems-title">
      <div className={styles.heading}>
        <h2 id="upload-problems-title" className={styles.title}>
          Problemas de sincronização
        </h2>
        <span className={styles.badge} aria-label={`${totalActive} itens aguardando revisão`}>
          {totalActive} aguardando revisão
        </span>
        {blockedCount > 0 && (
          <span className={styles.badgeDanger}>
            {blockedCount} bloqueada(s) não preserváveis
          </span>
        )}
      </div>

      <p className={styles.description}>
        Operações que não puderam ser enviadas ou foram rejeitadas pelo servidor,
        preservadas neste dispositivo para revisão. Nada é descartado
        automaticamente.
      </p>

      {notice && (
        <p className={styles.notice} role="status">
          {notice}
        </p>
      )}

      {!database && (
        <p className={styles.description}>Banco local ainda não disponível.</p>
      )}

      {database && totalActive === 0 && (
        <p className={styles.description}>Nenhum problema aguardando revisão.</p>
      )}

      {activeQuarantine.map((row) => {
        const blocked = row.status === 'blocked-unpreservable'
        return (
          <article key={row.id} className={styles.item}>
            <div className={styles.itemHead}>
              <strong>
                {blocked ? 'Operação bloqueada (não preservável)' : 'Em quarentena'}
              </strong>
              <span>{formatDate(row.created_at)}</span>
            </div>
            <p className={styles.description}>
              Motivo: {row.reason}
              {row.entity_id ? ` · Entidade: ${row.entity_id}` : ''}
              {row.space_id ? ` · Espaço: ${row.space_id}` : ''}
            </p>
            {blocked && (
              <p className={styles.description}>
                A operação continua pendente na fila; dispensar aqui remove
                apenas este diagnóstico.
              </p>
            )}
            {row.detail && <p className={styles.description}>{row.detail}</p>}
            {row.entries_json && (
              <details>
                <summary>Conteúdo preservado</summary>
                <pre className={styles.pre}>{row.entries_json.slice(0, 2000)}</pre>
              </details>
            )}
            <div className={styles.actions}>
              {!blocked && (
                <button
                  type="button"
                  disabled={busyId === row.id}
                  onClick={() => void handleReprocessQuarantine(row)}
                >
                  Reprocessar
                </button>
              )}
              <button
                type="button"
                disabled={busyId === row.id}
                onClick={() => void handleDiscardQuarantine(row)}
              >
                {blocked ? 'Dispensar diagnóstico' : 'Descartar'}
              </button>
            </div>
          </article>
        )
      })}

      {activeRejections.map((row) => {
        const dependsOnQuarantine =
          row.entity_id !== null && quarantinedEntityIds.has(row.entity_id)
        return (
          <article key={row.id} className={styles.item}>
            <div className={styles.itemHead}>
              <strong>Rejeitada pelo servidor</strong>
              <span>{formatDate(row.created_at)}</span>
            </div>
            <p className={styles.description}>
              Motivo: {row.code}
              {row.entity_id ? ` · Entidade: ${row.entity_id}` : ''}
              {row.space_id ? ` · Espaço: ${row.space_id}` : ''}
            </p>
            {dependsOnQuarantine && (
              <p className={styles.description}>
                Dependente de outra operação em quarentena — reprocesse-a antes.
              </p>
            )}
            {row.entries_json && (
              <details>
                <summary>Conteúdo preservado</summary>
                <pre className={styles.pre}>{row.entries_json.slice(0, 2000)}</pre>
              </details>
            )}
            <div className={styles.actions}>
              <button
                type="button"
                disabled={busyId === row.id}
                onClick={() => void handleReprocessRejection(row)}
              >
                Reprocessar
              </button>
              <button
                type="button"
                disabled={busyId === row.id}
                onClick={() => void handleDiscardRejection(row)}
              >
                Descartar
              </button>
            </div>
          </article>
        )
      })}
    </section>
  )
}
