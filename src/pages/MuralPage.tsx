import { EventDetails } from '../events/EventDetails'
import { EventForm } from '../events/EventForm'
import { useLocation } from 'react-router-dom'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useAuth } from '../auth/auth-context'
import { MyInvites } from '../spaces/MyInvites'
import { ListItems } from '../cards/ListItems'
import { createLink, normalizeUrl, updateLink } from '../cards/linkMutations'
import {
  createList,
  renameList,
  CARD_BODY_MAX_LENGTH,
  createCard,
  updateCard,
  validateCardDraft,
  type CardDatabase,
  type CardEditInput,
} from '../cards/cardMutations'
import { archiveCard, setPriority, trashCard } from '../cards/cardState'
import { CardLabels, LabelName, useLabels } from '../labels/labels'
import { Comments } from '../comments/Comments'
import { filterCards } from '../cards/cardSearch'
import { fetchCardsForSpace, watchCardsForSpace } from '../cards/cardsQuery'
import { EmptyState } from '../components/ui/EmptyState'
import { MuralIcon } from '../components/ui/icons'
import type { CardRow } from '../sync/schema'
import { useSpaces } from '../spaces/spaces-context'
import { useSync } from '../sync/sync-context'
import styles from './pages.module.css'

/**
 * Mural do espaço atual: cartões sincronizados do banco local, criação,
 * edição e exclusão pela API pública do PowerSync (a fila e o uploader já
 * integrados cuidam do envio — nenhuma escrita vai direto ao Supabase).
 * Somente cartões de texto nesta fatia: os demais tipos dependem de
 * tabelas filhas ainda não implementadas.
 */
export function MuralPage() {
  const { user } = useAuth()
  const { service, syncState } = useSync()
  const { status: spacesStatus, currentSpace } = useSpaces()
  const [cards, setCards] = useState<CardRow[]>([])
  const [cardsStatus, setCardsStatus] = useState<'loading' | 'ready' | 'error'>(
    'loading',
  )
  const location = useLocation()
  const createKind = (location.state as { create?: 'text' | 'list' | 'link' | 'event' } | null)?.create
  const [formOpen, setFormOpen] = useState(!!createKind)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [queueCount, setQueueCount] = useState<number | null>(null)

  const [kind, setKind] = useState<'text' | 'list' | 'link' | 'event'>(createKind ?? 'text')
  const [url, setUrl] = useState('')
  const [search, setSearch] = useState('')
  const [labelFilter, setLabelFilter] = useState<string | null>(null)
  const [onlyPriority, setOnlyPriority] = useState(false)
  const [useFilterLabel, setUseFilterLabel] = useState(true)
  const database = service.getDatabase()
  const spaceId = currentSpace?.id ?? null

  const [previousSpaceId, setPreviousSpaceId] = useState<string | null>(spaceId)
  if (spaceId !== previousSpaceId) {
    setPreviousSpaceId(spaceId)
    setCards([])
    setSearch('')
    setLabelFilter(null)
    setOnlyPriority(false)
    setFormOpen(false)
    setEditingId(null)
    setCardsStatus(spacesStatus === 'error' ? 'error' : 'loading')
  }

  useEffect(() => {
    if (!database || !spaceId) {
      return
    }
    let cancelled = false
    const stopWatching = watchCardsForSpace(database, spaceId, {
      onCards: (rows) => {
        if (!cancelled) {
          setCards(rows.filter((row) => typeof row.title === 'string'))
          setCardsStatus('ready')
        }
      },
      onError: () => {
        if (!cancelled) setCardsStatus('error')
      },
    })
    fetchCardsForSpace(database, spaceId)
      .then((rows) => {
        if (!cancelled) {
          setCards(rows.filter((row) => typeof row.title === 'string'))
          setCardsStatus('ready')
        }
      })
      .catch(() => {
        if (!cancelled) setCardsStatus('error')
      })
    return () => {
      cancelled = true
      stopWatching()
    }
  }, [database, spaceId, spacesStatus])

  const refreshQueueCount = useCallback(async (): Promise<void> => {
    const stats = (database as unknown as {
      getUploadQueueStats?: () => Promise<{ count: number }>
    } | null)?.getUploadQueueStats
    if (typeof stats !== 'function') {
      setQueueCount(null)
      return
    }
    try {
      const result = await stats.call(database)
      setQueueCount(result.count)
    } catch {
      setQueueCount(null)
    }
  }, [database])

  useEffect(() => {
    let cancelled = false
    const currentDatabase = database
    void (async () => {
      const stats = (currentDatabase as unknown as {
        getUploadQueueStats?: () => Promise<{ count: number }>
      } | null)?.getUploadQueueStats
      if (typeof stats !== 'function') {
        if (!cancelled) setQueueCount(null)
        return
      }
      try {
        const result = await stats.call(currentDatabase)
        if (!cancelled) setQueueCount(result.count)
      } catch {
        if (!cancelled) setQueueCount(null)
      }
    })()
    return () => {
      cancelled = true
    }
    // Reavalia também quando o estado de sincronização muda.
  }, [database, syncState.kind])

  function startCreate(next: 'text' | 'list' | 'link' | 'event' = 'text') {
    setKind(next)
    setUrl('')
    setEditingId(null)
    setTitle('')
    setBody('')
    setFormError(null)
    setNotice(null)
    setFormOpen(true)
  }

  function startEdit(card: CardRow) {
    setEditingId(card.id)
    setKind(card.type === 'list' || card.type === 'link' || card.type === 'event' ? card.type : 'text')
    setUrl(card.url ?? '')
    setTitle(card.title)
    setBody((card.type === 'link' ? card.link_description : card.body) ?? '')
    setFormError(null)
    setNotice(null)
    setFormOpen(true)
  }

  function cancelForm() {
    setFormOpen(false)
    setEditingId(null)
    setFormError(null)
  }

  // Cartão novo com filtro ativo: marca com a etiqueta filtrada, se a opção estiver ligada.
  async function tagNewCard(cardId: string) {
    if (!database || !spaceId || !activeFilter || !useFilterLabel) return
    await (database as unknown as CardDatabase).execute(
      'INSERT INTO card_labels (id, card_id, label_id, space_id, created_at) VALUES (?, ?, ?, ?, ?)',
      [crypto.randomUUID(), cardId, activeFilter, spaceId, new Date().toISOString()],
    )
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!database || !user || !spaceId) return
    const input: CardEditInput = { title, body }
    const validationError = validateCardDraft({ title, body, spaceId })
    if (kind === 'link' && !normalizeUrl(url)) {
      setFormError('Informe um endereço válido (http ou https).')
      return
    }
    if (validationError) {
      setFormError(validationError)
      return
    }
    setBusy(true)
    setFormError(null)
    setNotice(null)
    try {
      if (kind === 'link') {
        const db = database as unknown as CardDatabase
        const link = { title, url, description: body }
        if (editingId) await updateLink(db, editingId, link)
        else await tagNewCard(await createLink(db, { ...link, spaceId, userId: user.id }))
      } else if (kind === 'list') {
        const db = database as unknown as CardDatabase
        if (editingId) await renameList(db, editingId, title)
        else await tagNewCard(await createList(db, { title, spaceId, userId: user.id }))
      } else if (editingId) {
        await updateCard(database as unknown as CardDatabase, editingId, input)
      } else {
        await tagNewCard(
          await createCard(database as unknown as CardDatabase, { spaceId, title, body, userId: user.id }),
        )
      }
      setFormOpen(false)
      setEditingId(null)
      setTitle('')
      setBody('')
      setNotice('Cartão salvo neste dispositivo.')
      await refreshQueueCount()
    } catch {
      setFormError('Não foi possível salvar o cartão neste dispositivo.')
    } finally {
      setBusy(false)
    }
  }

  async function handleState(
    card: CardRow,
    action: (db: CardDatabase) => Promise<void>,
    done: string,
  ) {
    if (!database) return
    setBusy(true)
    setFormError(null)
    setNotice(null)
    try {
      await action(database as unknown as CardDatabase)
      if (editingId === card.id) cancelForm()
      setNotice(done)
      await refreshQueueCount()
    } catch {
      setFormError('Não foi possível salvar neste dispositivo.')
    } finally {
      setBusy(false)
    }
  }

  const syncLabel = (() => {
    switch (syncState.kind) {
      case 'synced':
        return 'sincronizado'
      case 'offline':
        return 'sem conexão — alterações ficam salvas neste dispositivo'
      case 'error':
        return 'erro de sincronização'
      case 'not-configured':
        return 'sincronização não configurada'
      default:
        return 'sincronizando…'
    }
  })()

  const activeCards = cards.filter((c) => (c.state ?? 'active') === 'active')
  const { labels, links } = useLabels(spaceId)
  const activeFilter = labels.some((l) => l.id === labelFilter) ? labelFilter : null
  // Vindo da Entrada: rola até o cartão tocado.
  useEffect(() => {
    if (cardsStatus === 'ready' && location.hash) {
      document.getElementById(location.hash.slice(1))?.scrollIntoView?.({ block: 'center' })
    }
  }, [cardsStatus, location.hash])
  const hasPriority = activeCards.some((c) => c.is_priority)
  const priorityFilter = onlyPriority && hasPriority
  const visibleCards = filterCards(activeCards, search).filter((c) => !priorityFilter || c.is_priority).filter(
    (c) => !activeFilter || links.some((l) => l.card_id === c.id && l.label_id === activeFilter),
  )

  return (
    <section className={styles.page} aria-labelledby="mural-title">
      <header className={styles.header}>
        <h1 id="mural-title" className={styles.title}>
          Mural
        </h1>
        <p className={styles.description}>
          {currentSpace
            ? `Espaço atual: ${currentSpace.name}.`
            : spacesStatus === 'loading'
              ? 'Carregando os espaços sincronizados…'
              : 'Nenhum espaço selecionado. Assim que um espaço estiver disponível, seus cartões aparecerão aqui.'}
        </p>
        <p className={styles.syncStatus}>
          Sincronização: {syncLabel}
          {queueCount !== null && queueCount > 0
            ? ` · ${queueCount} operação(ões) pendente(s) de envio`
            : ''}
        </p>
      </header>
      <MyInvites />

      {currentSpace && (
        <div className={styles.toolbar}>
          <button
            type="button"
            className={styles.primaryButton}
            onClick={() => startCreate()}
            disabled={busy}
          >
            Novo cartão
          </button>
          <button
            type="button"
            className={styles.secondaryButton}
            onClick={() => startCreate('list')}
            disabled={busy}
          >
            Nova lista
          </button>
          <button
            type="button"
            className={styles.secondaryButton}
            onClick={() => startCreate('link')}
            disabled={busy}
          >
            Novo link
          </button>
          <button type="button" className={styles.secondaryButton} onClick={() => startCreate('event')} disabled={busy}>
            Novo evento
          </button>
          {notice && (
            <p className={styles.noticeText} role="status">
              {notice}
            </p>
          )}
        </div>
      )}

      {formOpen && !editingId && activeFilter && (
        <label>
          <input type="checkbox" checked={useFilterLabel} onChange={(e) => setUseFilterLabel(e.target.checked)} />{' '}
          Marcar com a etiqueta “{labels.find((l) => l.id === activeFilter)?.name}”
        </label>
      )}

      {formOpen && currentSpace && kind === 'event' && user && (
        <EventForm key={editingId ?? 'new'} card={activeCards.find((c) => c.id === editingId)}
          spaceId={currentSpace.id} userId={user.id} timeZone={currentSpace.timezone ?? 'America/Sao_Paulo'} onDone={cancelForm}
          onCreated={tagNewCard} />
      )}

      {formOpen && currentSpace && kind !== 'event' && (
        <form className={styles.cardForm} onSubmit={(event) => void handleSubmit(event)}>
          <h2 className={styles.formTitle}>
            {editingId ? 'Editar' : { text: 'Novo cartão', list: 'Nova lista', link: 'Novo link', event: '' }[kind]}
          </h2>
          <label className={styles.fieldLabel} htmlFor="card-title">
            Título
          </label>
          <input
            id="card-title"
            className={styles.fieldInput}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            maxLength={200}
            disabled={busy}
          />
          {kind === 'link' && (
            <>
              <label className={styles.fieldLabel} htmlFor="card-url">
                Endereço
              </label>
              <input
                id="card-url"
                className={styles.fieldInput}
                inputMode="url"
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                maxLength={2000}
                disabled={busy}
              />
            </>
          )}
          {kind !== 'list' && (
            <>
          <label className={styles.fieldLabel} htmlFor="card-body">
            {kind === 'link' ? 'Observação (opcional)' : 'Conteúdo'}
          </label>
          <textarea
            id="card-body"
            className={styles.fieldInput}
            value={body}
            onChange={(event) => setBody(event.target.value)}
            rows={4}
            maxLength={kind === 'link' ? 2000 : CARD_BODY_MAX_LENGTH}
            disabled={busy}
          />
            </>
          )}
          {formError && (
            <p className={styles.errorText} role="alert">
              {formError}
            </p>
          )}
          <div className={styles.formActions}>
            <button type="submit" className={styles.primaryButton} disabled={busy}>
              {editingId ? 'Salvar edição' : 'Criar cartão'}
            </button>
            <button
              type="button"
              className={styles.secondaryButton}
              onClick={cancelForm}
              disabled={busy}
            >
              Cancelar
            </button>
          </div>
        </form>
      )}

      {cardsStatus === 'loading' && currentSpace && (
        <p className={styles.description}>Carregando cartões…</p>
      )}
      {cardsStatus === 'error' && (
        <p className={styles.errorText} role="alert">
          Não foi possível ler os cartões deste espaço.
        </p>
      )}
      {cardsStatus === 'ready' && activeCards.length === 0 && (
        <EmptyState
          icon={<MuralIcon />}
          title={`Nenhum cartão no mural de ${currentSpace?.name ?? ''}`}
          description="Toque em Novo cartão para criar o primeiro cartão de texto deste espaço."
        />
      )}
      {cardsStatus === 'ready' && activeCards.length > 0 && (
        <div className={styles.searchRow}>
          <input
            type="search"
            className={styles.fieldInput}
            aria-label="Buscar neste espaço"
            placeholder="Buscar neste espaço"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
      )}
      {cardsStatus === 'ready' && hasPriority && (
        <div className={styles.formActions}>
          <button type="button" className={styles.secondaryButton} aria-pressed={priorityFilter}
            onClick={() => setOnlyPriority(!priorityFilter)}>
            {priorityFilter ? '✓ ' : ''}★ Só prioridades
          </button>
        </div>
      )}
      {cardsStatus === 'ready' && activeCards.length > 0 && labels.length > 0 && (
        <div className={styles.formActions} role="group" aria-label="Filtrar por etiqueta">
          {labels.map((label) => (
            <button key={label.id} type="button" className={styles.secondaryButton}
              aria-pressed={activeFilter === label.id}
              onClick={() => setLabelFilter(activeFilter === label.id ? null : label.id)}>
              {activeFilter === label.id ? '✓ ' : ''}<LabelName label={label} />
            </button>
          ))}
        </div>
      )}
      {cardsStatus === 'ready' && activeFilter && !search.trim() && visibleCards.length === 0 && (
        <p className={styles.description}>Nenhum cartão com essa etiqueta.</p>
      )}
      {cardsStatus === 'ready' && activeCards.length > 0 && search.trim() && visibleCards.length === 0 && (
        <p className={styles.description}>Nenhum cartão encontrado para “{search.trim()}”.</p>
      )}
      {cardsStatus === 'ready' && visibleCards.length > 0 && (
        <div className={styles.cardsGrid}>
          {visibleCards.map((card) => (
            <article key={card.id} id={`cartao-${card.id}`} className={styles.cardItem}
              style={card.is_priority ? { borderColor: '#d98e04', borderWidth: 3 } : undefined}>
              <h2 className={styles.cardTitle}>{card.title}</h2>
              {card.body ? <p className={styles.cardBody}>{card.body}</p> : null}
              <EventDetails card={card} timeZone={currentSpace?.timezone ?? 'America/Sao_Paulo'} />
              {card.type === 'link' && normalizeUrl(card.url ?? '') && (
                <a
                  className={styles.cardLink}
                  href={normalizeUrl(card.url ?? '') ?? undefined}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {card.url}
                </a>
              )}
              {card.link_description ? (
                <p className={styles.cardBody}>{card.link_description}</p>
              ) : null}
              {card.type === 'list' && database && (
                <ListItems database={database} cardId={card.id} spaceId={card.space_id ?? ''} />
              )}
              <CardLabels cardId={card.id} spaceId={card.space_id} labels={labels} links={links} />
              <Comments cardId={card.id} spaceId={card.space_id} />
              <div className={styles.cardActions}>
                <button
                  type="button"
                  className={styles.secondaryButton}
                  onClick={() => startEdit(card)}
                  disabled={busy}
                >
                  Editar
                </button>
                <button
                  type="button"
                  className={styles.secondaryButton}
                  onClick={() =>
                    void handleState(
                      card,
                      (db) => setPriority(db, card.id, !card.is_priority),
                      card.is_priority ? 'Prioridade removida.' : 'Marcado como prioridade.',
                    )
                  }
                  disabled={busy}
                >
                  {card.is_priority ? '★ Prioridade' : '☆ Prioridade'}
                </button>
                <button
                  type="button"
                  className={styles.secondaryButton}
                  onClick={() => void handleState(card, (db) => archiveCard(db, card.id), 'Cartão arquivado.')}
                  disabled={busy}
                >
                  Arquivar
                </button>
                <button
                  type="button"
                  className={styles.secondaryButton}
                  onClick={() => void handleState(card, (db) => trashCard(db, card.id), 'Cartão movido para a Lixeira.')}
                  disabled={busy}
                >
                  Excluir
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  )
}
