import { EmptyState } from '../components/ui/EmptyState'
import { ArchiveIcon } from '../components/ui/icons'
import styles from './pages.module.css'

export function ArchivePage() {
  return (
    <section className={styles.page} aria-labelledby="arquivo-title">
      <header className={styles.header}>
        <h1 id="arquivo-title" className={styles.title}>
          Arquivo
        </h1>
        <p className={styles.description}>
          Os cartões arquivados aparecerão nesta tela, com a Lixeira em uma
          seção separada.
        </p>
      </header>

      <EmptyState
        icon={<ArchiveIcon />}
        title="Nada arquivado ainda"
        description="Quando houver cartões arquivados ou na Lixeira, eles poderão ser consultados e restaurados aqui."
      />
    </section>
  )
}
