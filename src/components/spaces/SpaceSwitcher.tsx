import { ChevronDownIcon } from '../ui/icons'
import styles from './SpaceSwitcher.module.css'

/**
 * Placeholder visual do seletor de espaço.
 *
 * Ainda não existe gestão de espaços nem dados locais. Por isso o controle
 * permanece indisponível e não inventa nomes ou espaços fictícios.
 */
export function SpaceSwitcher() {
  return (
    <div className={styles.switcher}>
      <span className={styles.label}>Espaço</span>
      <button
        type="button"
        className={styles.button}
        aria-disabled="true"
        aria-describedby="space-switcher-nota"
        title="A alternância entre espaços será implementada em uma próxima etapa."
      >
        <span className={styles.name}>Nenhum espaço selecionado</span>
        <ChevronDownIcon className={styles.chevron} />
      </button>
      <span id="space-switcher-nota" className="visually-hidden">
        O aplicativo ainda não gerencia espaços. A seleção e a alternância entre
        espaços serão implementadas em uma próxima etapa.
      </span>
    </div>
  )
}
