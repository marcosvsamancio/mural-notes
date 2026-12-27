import { NavLink, Outlet } from 'react-router-dom'
import { SyncStatusIndicator } from '../sync/SyncStatusIndicator'
import { useInbox } from '../../inbox/useInbox'
import { NameForm } from '../../profiles/NameForm'
import { SpaceSwitcher } from '../spaces/SpaceSwitcher'
import {
  ArchiveIcon,
  MuralIcon,
  SettingsIcon,
  PrioritiesIcon,
} from '../ui/icons'
import styles from './AppShell.module.css'

const navigationItems = [
  { to: '/', label: 'Mural', icon: MuralIcon, end: true },
  { to: '/entrada', label: 'Entrada', icon: PrioritiesIcon, end: false },
  { to: '/arquivo', label: 'Arquivo', icon: ArchiveIcon, end: false },
  { to: '/ajustes', label: 'Ajustes', icon: SettingsIcon, end: false },
] as const

export function AppShell() {
  const { unread } = useInbox()
  return (
    <div className={styles.shell}>
      <a className={styles.skipLink} href="#conteudo">
        Pular para o conteúdo
      </a>

      <header className={styles.header}>
        <div className={styles.headerInner}>
          <NavLink
            to="/"
            className={styles.brand ?? ''}
            aria-label="Mural Compartilhado — ir para o Mural"
          >
            <span className={styles.brandMark} aria-hidden="true">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.8}
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <rect x="4" y="3" width="10" height="13" rx="2" />
                <rect x="10" y="8" width="10" height="13" rx="2" />
                <path d="M13 12h4M13 15h4M13 18h2" />
              </svg>
            </span>
            <span className={styles.brandText}>
              Mural <span className={styles.brandSuffix}>Compartilhado</span>
            </span>
          </NavLink>

          <div className={styles.headerActions}>
            <SyncStatusIndicator />
            <SpaceSwitcher />
          </div>
        </div>
      </header>

      <main id="conteudo" className={styles.main} tabIndex={-1}>
        <NameForm onlyWhenMissing />
        <Outlet />
      </main>

      <nav className={styles.bottomNav} aria-label="Navegação principal">
        <div className={styles.navInner}>
          {navigationItems.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                [styles.navLink, isActive ? styles.navLinkActive : '']
                  .filter(Boolean)
                  .join(' ')
              }
            >
              <Icon className={styles.navIcon} />
              <span>
                {label}
                {to === '/entrada' && unread > 0 && (
                  <strong aria-label={`, ${unread} avisos novos`}> ({unread > 99 ? '99+' : unread})</strong>
                )}
              </span>
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  )
}
