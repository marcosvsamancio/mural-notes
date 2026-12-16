import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useAuth } from '../auth/auth-context'
import { useSpaces } from '../spaces/spaces-context'
import { useSync } from '../sync/sync-context'
import {
  listQuarantine,
  listRejections,
  type UploadProblemDb,
} from '../sync/uploadProblems'
import styles from './DevUploadDiagnostics.module.css'

/**
 * Tarefa 7.10 (Etapa 2) — mecanismo temporário de diagnóstico DEV.
 *
 * Existe apenas para exercitar a escrita real de cartões no SQLite local
 * do aplicativo (mesma API pública do PowerSync que uma futura UI usará)
 * e observar o uploader já integrado. Não chama a Edge Function, não
 * manipula a fila do SDK e não chama `complete()`: quem envia é o loop
 * do serviço de sincronização. Renderizado somente sob
 * `import.meta.env.DEV` (página de diagnóstico temporária) e protegido
 * novamente aqui dentro; some junto com a POC de persistência.
 */

import {
  DEV_TITLE_PREFIX,
  validateDevCardInput,
  withDevTitlePrefix,
} from './devUploadDiagnosticsUtils'

interface DevDb extends UploadProblemDb {
  execute: (sql: string, parameters?: unknown[]) => Promise<unknown>
  getUploadQueueStats?: () => Promise<{ count: number; size?: number | null }>
  writeTransaction?: (
    callback: (tx: { execute: (sql: string, params?: unknown[]) => Promise<unknown> }) => Promise<void>,
  ) => Promise<void>
}

interface DevCardRow {
  id: string
  space_id: string
  title: string
  body: string | null
}

interface OperationLogEntry {
  at: string
  action: string
  cardId: string
  spaceId: string
  queueAfter: number | null
  note: string
}

function asDevDb(db: unknown): DevDb | null {
  if (db === null || typeof db !== 'object') return null
  const candidate = db as Partial<DevDb>
  if (typeof candidate.execute !== 'function' || typeof candidate.getAll !== 'function') {
    return null
  }
  return candidate as DevDb
}

export function DevUploadDiagnostics() {
  const { user } = useAuth()
  const { service, syncState } = useSync()
  const { spaces, currentSpace } = useSpaces()
  const [cards, setCards] = useState<DevCardRow[]>([])
  const [queueCount, setQueueCount] = useState<number | null>(null)
  const [problemCount, setProblemCount] = useState(0)
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [spaceId, setSpaceId] = useState('')
  const [customSpaceId, setCustomSpaceId] = useState('')
  const [selectedCardId, setSelectedCardId] = useState('')
  const [editTitle, setEditTitle] = useState('')
  const [log, setLog] = useState<OperationLogEntry[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const database = asDevDb(service.getDatabase())
  const effectiveSpaceId = (customSpaceId.trim() || spaceId).trim()
  const selectedCard = cards.find((card) => card.id === selectedCardId) ?? null

  const refresh = useCallback(async () => {
    if (!database) return
    const [cardRows, queue, quarantine, rejections] = await Promise.all([
      database.getAll<DevCardRow>(
        `SELECT id, space_id, title, body FROM cards
          WHERE title LIKE ? ORDER BY created_at`,
        [`${DEV_TITLE_PREFIX}%`],
      ),
      typeof database.getUploadQueueStats === 'function'
        ? database.getUploadQueueStats().catch(() => null)
        : Promise.resolve(null),
      listQuarantine(database).catch(() => []),
      listRejections(database).catch(() => []),
    ])
    setCards(
      cardRows.filter(
        (row) => typeof row.title === 'string' && row.title.startsWith(DEV_TITLE_PREFIX),
      ),
    )
    setQueueCount(queue?.count ?? null)
    setProblemCount(quarantine.length + rejections.length)
  }, [database])

  useEffect(() => {
    if (!database) return
    let cancelled = false
    const currentDatabase = database
    void (async () => {
      try {
        const [cardRows, queue, quarantine, rejections] = await Promise.all([
          currentDatabase.getAll<DevCardRow>(
            `SELECT id, space_id, title, body FROM cards
              WHERE title LIKE ? ORDER BY created_at`,
            [`${DEV_TITLE_PREFIX}%`],
          ),
          typeof currentDatabase.getUploadQueueStats === 'function'
            ? currentDatabase.getUploadQueueStats().catch(() => null)
            : Promise.resolve(null),
          listQuarantine(currentDatabase).catch(() => []),
          listRejections(currentDatabase).catch(() => []),
        ])
        if (!cancelled) {
          setCards(
            cardRows.filter(
              (row) =>
                typeof row.title === 'string' &&
                row.title.startsWith(DEV_TITLE_PREFIX),
            ),
          )
          setQueueCount(queue?.count ?? null)
          setProblemCount(quarantine.length + rejections.length)
        }
      } catch {
        // Sem leitura disponível: o estado permanece como está.
      }
    })()
    return () => {
      cancelled = true
    }
  }, [database, spaceId])

  if (!import.meta.env.DEV) {
    return null
  }

  function recordLog(entry: Omit<OperationLogEntry, 'at'>): void {
    setLog((previous) =>
      [{ ...entry, at: new Date().toLocaleTimeString('pt-BR') }, ...previous].slice(0, 20),
    )
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!database || !user) return
    const validationError = validateDevCardInput({ title, spaceId: effectiveSpaceId })
    if (validationError) {
      setError(validationError)
      return
    }
    setBusy(true)
    setError(null)
    const cardId = crypto.randomUUID()
    const now = new Date().toISOString()
    try {
      await database.execute(
        `INSERT INTO cards (id, space_id, type, title, body, created_by, created_at, updated_at)
         VALUES (?, ?, 'text', ?, ?, ?, ?, ?)`,
        [cardId, effectiveSpaceId, withDevTitlePrefix(title), body, user.id, now, now],
      )
      await refresh()
      const queue = queueCount
      recordLog({
        action: 'Criar cartão',
        cardId,
        spaceId: effectiveSpaceId,
        queueAfter: queue,
        note: 'Escrita local concluída — upload ainda não confirmado (visível na fila).',
      })
      setTitle('')
      setBody('')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Falha ao criar o cartão de teste.')
    } finally {
      setBusy(false)
    }
  }

  async function handleEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!database || !selectedCard) return
    const validationError = validateDevCardInput({
      title: editTitle,
      spaceId: selectedCard.space_id,
    })
    if (validationError) {
      setError(validationError)
      return
    }
    setBusy(true)
    setError(null)
    try {
      await database.execute(
        'UPDATE cards SET title = ?, updated_at = ? WHERE id = ?',
        [withDevTitlePrefix(editTitle), new Date().toISOString(), selectedCard.id],
      )
      await refresh()
      recordLog({
        action: 'Editar cartão',
        cardId: selectedCard.id,
        spaceId: selectedCard.space_id,
        queueAfter: queueCount,
        note: 'Escrita local concluída — upload ainda não confirmado (visível na fila).',
      })
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Falha ao editar o cartão de teste.')
    } finally {
      setBusy(false)
    }
  }

  async function handleDelete(card: DevCardRow) {
    if (!database) return
    if (!window.confirm(`Excluir o cartão de teste "${card.title}"? Esta exclusão entra na fila de upload.`)) {
      return
    }
    setBusy(true)
    setError(null)
    try {
      await database.execute('DELETE FROM cards WHERE id = ?', [card.id])
      await refresh()
      recordLog({
        action: 'Excluir cartão',
        cardId: card.id,
        spaceId: card.space_id,
        queueAfter: queueCount,
        note: 'Exclusão local concluída — upload ainda não confirmado (visível na fila).',
      })
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Falha ao excluir o cartão de teste.')
    } finally {
      setBusy(false)
    }
  }

  async function handleMultiSpace() {
    if (!database || typeof database.writeTransaction !== 'function' || !user) {
      setError('writeTransaction indisponível neste banco.')
      return
    }
    const secondSpace = spaces.find((s) => s.id !== effectiveSpaceId)?.id ?? customSpaceId.trim()
    if (!effectiveSpaceId || !secondSpace || secondSpace === effectiveSpaceId) {
      setError('Selecione dois espaços distintos para o teste multi-espaço.')
      return
    }
    if (!window.confirm('Criar dois cartões de teste em dois espaços numa única transação local? Eles devem entrar em quarentena no uploader.')) {
      return
    }
    setBusy(true)
    setError(null)
    const now = new Date().toISOString()
    const ids = [crypto.randomUUID(), crypto.randomUUID()]
    try {
      await database.writeTransaction(async (tx) => {
        await tx.execute(
          `INSERT INTO cards (id, space_id, type, title, body, created_by, created_at, updated_at)
           VALUES (?, ?, 'text', ?, '', ?, ?, ?)`,
          [ids[0], effectiveSpaceId, `${DEV_TITLE_PREFIX}multi-espaço A`, user.id, now, now],
        )
        await tx.execute(
          `INSERT INTO cards (id, space_id, type, title, body, created_by, created_at, updated_at)
           VALUES (?, ?, 'text', ?, '', ?, ?, ?)`,
          [ids[1], secondSpace, `${DEV_TITLE_PREFIX}multi-espaço B`, user.id, now, now],
        )
      })
      await refresh()
      recordLog({
        action: 'Criar par multi-espaço',
        cardId: ids.join(', '),
        spaceId: `${effectiveSpaceId} + ${secondSpace}`,
        queueAfter: queueCount,
        note: 'Escrita local concluída — upload ainda não confirmado; o esperado é quarentena.',
      })
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Falha no teste multi-espaço.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className={styles.section} aria-labelledby="dev-upload-title">
      <h2 id="dev-upload-title" className={styles.title}>
        Diagnóstico DEV — uploader (temporário)
      </h2>
      <p className={styles.description}>
        Escreve somente no SQLite local via API pública do PowerSync. Quem envia
        é o uploader já integrado — esta seção nunca chama o endpoint diretamente
        nem manipula a fila. Cartões criados aqui têm título prefixado e são os
        únicos excluíveis por esta tela.
      </p>

      <dl className={styles.grid}>
        <div className={styles.item}>
          <dt>Usuário (id)</dt>
          <dd>{user?.id ?? '—'}</dd>
        </div>
        <div className={styles.item}>
          <dt>Estado de sincronização</dt>
          <dd>{syncState.kind}</dd>
        </div>
        <div className={styles.item}>
          <dt>Espaços disponíveis</dt>
          <dd>{spaces.map((s) => s.name).join(', ') || '—'}</dd>
        </div>
        <div className={styles.item}>
          <dt>Fila de upload (pendentes)</dt>
          <dd>{queueCount === null ? 'indisponível' : queueCount}</dd>
        </div>
        <div className={styles.item}>
          <dt>Problemas (quarentena+rejeições)</dt>
          <dd>{problemCount}</dd>
        </div>
        <div className={styles.item}>
          <dt>Espaço atual</dt>
          <dd>{currentSpace?.name ?? '—'}</dd>
        </div>
      </dl>

      <button type="button" onClick={() => void refresh()} disabled={busy || !database}>
        Atualizar estado
      </button>

      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      {!database && <p className={styles.description}>Banco local ainda não disponível.</p>}

      <form className={styles.form} onSubmit={(event) => void handleCreate(event)}>
        <label htmlFor="dev-card-title">Título do cartão de teste</label>
        <input
          id="dev-card-title"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          maxLength={190}
          disabled={busy || !database}
        />
        <label htmlFor="dev-card-body">Conteúdo textual</label>
        <textarea
          id="dev-card-body"
          value={body}
          onChange={(event) => setBody(event.target.value)}
          disabled={busy || !database}
        />
        <label htmlFor="dev-card-space">Espaço de destino</label>
        <select
          id="dev-card-space"
          value={spaceId}
          onChange={(event) => setSpaceId(event.target.value)}
          disabled={busy || !database}
        >
          <option value="">Selecione…</option>
          {spaces.map((space) => (
            <option key={space.id} value={space.id}>
              {space.name}
            </option>
          ))}
        </select>
        <label htmlFor="dev-card-custom-space">
          Ou UUID de espaço (teste de não-membro; não contorna nenhuma proteção local)
        </label>
        <input
          id="dev-card-custom-space"
          value={customSpaceId}
          onChange={(event) => setCustomSpaceId(event.target.value)}
          placeholder="xxxxxxxx-xxxx-…"
          disabled={busy || !database}
        />
        <button type="submit" disabled={busy || !database}>
          Criar cartão de teste
        </button>
      </form>

      <form className={styles.form} onSubmit={(event) => void handleEdit(event)}>
        <label htmlFor="dev-edit-select">Cartão de teste para editar</label>
        <select
          id="dev-edit-select"
          value={selectedCardId}
          onChange={(event) => {
            setSelectedCardId(event.target.value)
            const card = cards.find((c) => c.id === event.target.value)
            if (card) setEditTitle(card.title.replace(DEV_TITLE_PREFIX, ''))
          }}
          disabled={busy || !database || cards.length === 0}
        >
          <option value="">Selecione…</option>
          {cards.map((card) => (
            <option key={card.id} value={card.id}>
              {card.title}
            </option>
          ))}
        </select>
        <label htmlFor="dev-edit-title">Novo título</label>
        <input
          id="dev-edit-title"
          value={editTitle}
          onChange={(event) => setEditTitle(event.target.value)}
          maxLength={190}
          disabled={busy || !database || !selectedCard}
        />
        <button type="submit" disabled={busy || !database || !selectedCard}>
          Salvar edição
        </button>
      </form>

      <div className={styles.form}>
        <button type="button" onClick={() => void handleMultiSpace()} disabled={busy || !database}>
          Criar par multi-espaço (esperado: quarentena)
        </button>
      </div>

      <h3>Cartões de teste criados por este mecanismo</h3>
      {cards.length === 0 ? (
        <p className={styles.description}>Nenhum cartão `T7.10 DEV` no banco local.</p>
      ) : (
        <ul className={styles.list}>
          {cards.map((card) => (
            <li key={card.id} className={styles.listItem}>
              <span>
                {card.title} · espaço {card.space_id}
              </span>
              <button type="button" disabled={busy} onClick={() => void handleDelete(card)}>
                Excluir…
              </button>
            </li>
          ))}
        </ul>
      )}

      <h3>Registro de operações desta sessão</h3>
      {log.length === 0 ? (
        <p className={styles.description}>Nenhuma operação iniciada nesta sessão.</p>
      ) : (
        <ul className={styles.list}>
          {log.map((entry, index) => (
            <li key={`${entry.at}-${index}`} className={styles.listItem}>
              <span>
                {entry.at} — {entry.action} · cartão {entry.cardId} · espaço{' '}
                {entry.spaceId} · fila após escrita:{' '}
                {entry.queueAfter === null ? 'indisponível' : entry.queueAfter}
                <br />
                {entry.note}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
