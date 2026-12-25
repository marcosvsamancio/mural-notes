import { useEffect, useState } from 'react'
import { setPriority } from '../cards/cardState'
import type { CardDatabase } from '../cards/cardMutations'
import { watchCardsForSpace } from '../cards/cardsQuery'
import { EmptyState } from '../components/ui/EmptyState'
import { PrioritiesIcon } from '../components/ui/icons'
import { useSpaces } from '../spaces/spaces-context'
import type { CardRow } from '../sync/schema'
import { useSync } from '../sync/sync-context'
import styles from './pages.module.css'

export function PrioritiesPage() {
  const { service, syncState } = useSync()
  const { currentSpace } = useSpaces()
  const [loaded, setLoaded] = useState<{ spaceId: string; cards: CardRow[] }>()
  const database = service.getDatabase()
  const spaceId = currentSpace?.id ?? null

  useEffect(() => {
    if (!database || !spaceId) return
    return watchCardsForSpace(database, spaceId, {
      onCards: (cards) => setLoaded({ spaceId, cards }),
    })
  }, [database, spaceId, syncState.kind])

  const cards = (loaded && loaded.spaceId === spaceId ? loaded.cards : []).filter(
    (card) => (card.state ?? 'active') === 'active' && card.is_priority === 1,
  )

  return (
    <section className={styles.page} aria-labelledby="prioridades-title">
      <header className={styles.header}>
        <h1 id="prioridades-title" className={styles.title}>
          Prioridades
        </h1>
        <p className={styles.description}>
          Cartões marcados como prioridade. Eles continuam visíveis também no Mural.
        </p>
      </header>

      {cards.length === 0 ? (
        <EmptyState
          icon={<PrioritiesIcon />}
          title="Nenhum cartão prioritário"
          description="No Mural, toque em “Prioridade” num cartão para destacá-lo aqui."
        />
      ) : (
        <div className={styles.cardsGrid}>
          {cards.map((card) => (
            <article key={card.id} className={styles.cardItem}>
              <h3>{card.title}</h3>
              {card.body ? <p className={styles.cardBody}>{card.body}</p> : null}
              {card.url ? <p className={styles.cardBody}>{card.url}</p> : null}
              {card.items_text ? <p className={styles.cardBody}>{card.items_text}</p> : null}
              <div className={styles.cardActions}>
                <button
                  type="button"
                  className={styles.secondaryButton}
                  onClick={() =>
                    void setPriority(database as unknown as CardDatabase, card.id, false)
                  }
                >
                  Remover prioridade
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  )
}
