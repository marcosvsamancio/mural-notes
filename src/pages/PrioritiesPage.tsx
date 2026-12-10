import { EmptyState } from '../components/ui/EmptyState'
import { PrioritiesIcon } from '../components/ui/icons'
import styles from './pages.module.css'

export function PrioritiesPage() {
  return (
    <section className={styles.page} aria-labelledby="prioridades-title">
      <header className={styles.header}>
        <h1 id="prioridades-title" className={styles.title}>
          Prioridades
        </h1>
        <p className={styles.description}>
          Cartões ativos marcados como prioritários aparecerão nesta tela. Eles
          continuam visíveis também no Mural.
        </p>
      </header>

      <EmptyState
        icon={<PrioritiesIcon />}
        title="Nenhum cartão prioritário"
        description="A prioridade será uma propriedade opcional do cartão e não representa necessariamente urgência."
      />
    </section>
  )
}
