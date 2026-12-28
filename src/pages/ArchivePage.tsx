import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { EventDetails } from '../events/EventDetails'
import { Comments } from '../comments/Comments'
import { CardLabels, LabelName, useLabels } from '../labels/labels'
import { deleteCard, type CardDatabase } from '../cards/cardMutations'
import { restoreCard, trashCard, trashDaysLeft, unarchiveCard } from '../cards/cardState'
import { watchCardsForSpace } from '../cards/cardsQuery'
import { EmptyState } from '../components/ui/EmptyState'
import { ArchiveIcon } from '../components/ui/icons'
import { useTrashRetention } from '../spaces/useTrashRetention'
import { useSpaces } from '../spaces/spaces-context'
import type { CardRow } from '../sync/schema'
import { useSync } from '../sync/sync-context'
import styles from './pages.module.css'

export function ArchivePage() {
  const { service, syncState } = useSync()
  const { currentSpace } = useSpaces()
  const [loaded, setLoaded] = useState<{ spaceId: string; cards: CardRow[] }>()
  const [failed, setFailed] = useState(false)
  const database = service.getDatabase()
  const spaceId = currentSpace?.id ?? null

  const retention = useTrashRetention(spaceId)
  const { labels, links } = useLabels(spaceId)
  const { hash } = useLocation()

  // Vindo da Entrada: rola até o cartão tocado.
  useEffect(() => {
    if (loaded && hash) document.getElementById(hash.slice(1))?.scrollIntoView?.({ block: 'center' })
  }, [loaded, hash])

  useEffect(() => {
    if (!database || !spaceId) return
    return watchCardsForSpace(database, spaceId, {
      onCards: (cards) =>
        setLoaded({ spaceId, cards }),
    })
  }, [database, spaceId, syncState.kind])

  // Nunca mostra cartões de outro espaço enquanto o novo carrega.
  const cards = loaded && loaded.spaceId === spaceId ? loaded.cards : []
  const sections = [
    { title: 'Arquivados', cards: cards.filter((c) => c.state === 'archived') },
    { title: 'Lixeira', cards: cards.filter((c) => c.state === 'trash') },
  ].filter((section) => section.cards.length > 0)

  function run(action: (db: CardDatabase) => Promise<void>) {
    if (!database) return
    setFailed(false)
    action(database as unknown as CardDatabase).catch(() => setFailed(true))
  }

  function button(label: string, action: () => void) {
    return (
      <button type="button" className={styles.secondaryButton} onClick={action}>
        {label}
      </button>
    )
  }

  return (
    <section className={styles.page} aria-labelledby="arquivo-title">
      <header className={styles.header}>
        <h1 id="arquivo-title" className={styles.title}>
          Arquivo
        </h1>
      </header>
      {failed && (
        <p className={styles.errorText} role="alert">
          Não foi possível salvar neste dispositivo.
        </p>
      )}
      {sections.length === 0 && (
        <EmptyState
          icon={<ArchiveIcon />}
          title="Nada arquivado ainda"
          description="Cartões arquivados ou excluídos aparecem aqui."
        />
      )}
      {sections.map((section) => (
        <div key={section.title}>
          <h2>{section.title}</h2>
          {section.title === 'Lixeira' && button('Esvaziar Lixeira', () => {
            if (window.confirm(`Excluir para sempre ${section.cards.length} cartão(ões)? Não dá para desfazer.`)) {
              run(async (db) => {
                for (const card of section.cards) await deleteCard(db, card.id)
              })
            }
          })}
          <div className={styles.cardsGrid}>
            {section.cards.map((card) => (
              <article key={card.id} id={`cartao-${card.id}`} className={styles.cardItem}>
                <h3>{card.title}</h3>
                {card.body && <p className={styles.cardBody}>{card.body}</p>}
                <EventDetails card={card} timeZone={currentSpace?.timezone ?? 'America/Sao_Paulo'} />
                {card.state === 'archived' ? (
                  <CardLabels cardId={card.id} spaceId={card.space_id} labels={labels} links={links} />
                ) : (
                  <p>
                    {labels
                      .filter((l) => links.some((k) => k.card_id === card.id && k.label_id === l.id))
                      .map((l) => <span key={l.id}><LabelName label={l} /> </span>)}
                  </p>
                )}
                <Comments cardId={card.id} spaceId={card.space_id} readOnly={card.state === 'trash'} />
                {card.state === 'trash' && (
                  <p className={styles.cardBody}>
                    {(() => {
                      const left = trashDaysLeft(card.trashed_at, new Date(), retention)
                      if (left === null) return null
                      return left <= 1
                        ? 'Será excluído em breve.'
                        : `Será excluído automaticamente em ${left} dias.`
                    })()}
                  </p>
                )}
                <div className={styles.cardActions}>
                  {card.state === 'archived' ? (
                    <>
                      {button('Desarquivar', () => run((db) => unarchiveCard(db, card.id)))}
                      {button('Excluir', () => run((db) => trashCard(db, card.id)))}
                    </>
                  ) : (
                    <>
                      {button('Restaurar', () => run((db) => restoreCard(db, card.id)))}
                      {button('Excluir de vez', () => {
                        if (window.confirm(`Excluir “${card.title}” para sempre?`)) {
                          run((db) => deleteCard(db, card.id))
                        }
                      })}
                    </>
                  )}
                </div>
              </article>
            ))}
          </div>
        </div>
      ))}
    </section>
  )
}
