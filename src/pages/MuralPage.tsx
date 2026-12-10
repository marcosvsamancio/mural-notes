import { EmptyState } from '../components/ui/EmptyState'
import { MuralIcon } from '../components/ui/icons'
import styles from './pages.module.css'

export function MuralPage() {
  return (
    <section className={styles.page} aria-labelledby="mural-title">
      <header className={styles.header}>
        <h1 id="mural-title" className={styles.title}>
          Mural
        </h1>
        <p className={styles.description}>
          Os cartões ativos do espaço atual aparecerão aqui, organizados por
          fixação e última atividade.
        </p>
      </header>

      <EmptyState
        icon={<MuralIcon />}
        title="Nenhum cartão no mural"
        description="A criação, a edição e os comentários dos cartões serão implementados nas próximas etapas."
      />
    </section>
  )
}
