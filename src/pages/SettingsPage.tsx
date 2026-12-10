import { EmptyState } from '../components/ui/EmptyState'
import { SettingsIcon } from '../components/ui/icons'
import styles from './pages.module.css'

export function SettingsPage() {
  return (
    <section className={styles.page} aria-labelledby="ajustes-title">
      <header className={styles.header}>
        <h1 id="ajustes-title" className={styles.title}>
          Ajustes
        </h1>
        <p className={styles.description}>
          Preferências pessoais e configurações compartilhadas do espaço atual.
        </p>
      </header>

      <EmptyState
        icon={<SettingsIcon />}
        title="Configurações em preparação"
        description="Tema, densidade, etiquetas, participantes, retenção da Lixeira e integrações serão adicionados nas próximas etapas."
      />
    </section>
  )
}
