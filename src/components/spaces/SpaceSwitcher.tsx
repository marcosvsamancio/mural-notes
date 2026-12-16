import { useId, useRef, useState, type KeyboardEvent } from 'react'
import { useSpaces } from '../../spaces/spaces-context'
import { ChevronDownIcon } from '../ui/icons'
import styles from './SpaceSwitcher.module.css'

/**
 * Seletor funcional do espaço atual, alimentado pelos espaços sincronizados
 * no banco local do usuário autenticado (ver SpacesProvider).
 */
export function SpaceSwitcher() {
  const { status, spaces, currentSpace, errorMessage, selectSpace } =
    useSpaces()
  const [isOpen, setIsOpen] = useState(false)
  const menuId = useId()
  const menuRef = useRef<HTMLUListElement | null>(null)

  function closeMenu() {
    setIsOpen(false)
  }

  function focusMenuItem(index: number) {
    const items = menuRef.current?.querySelectorAll<HTMLElement>(
      '[data-space-option]',
    )
    const target = items?.[index]
    target?.focus()
  }

  function handleMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>(
        '[data-space-option]',
      ) ?? [],
    )
    const currentIndex = items.indexOf(document.activeElement as HTMLElement)

    if (event.key === 'Escape') {
      event.preventDefault()
      closeMenu()
    } else if (event.key === 'ArrowDown') {
      event.preventDefault()
      focusMenuItem(Math.min(currentIndex + 1, items.length - 1))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      focusMenuItem(Math.max(currentIndex - 1, 0))
    }
  }

  if (status === 'loading') {
    return (
      <div className={styles.switcher}>
        <span className={styles.label}>Espaço</span>
        <span
          className={`${styles.button} ${styles.disabledButton}`}
          role="status"
        >
          <span className={styles.name}>Carregando espaços…</span>
        </span>
      </div>
    )
  }

  if (status === 'error') {
    return (
      <div className={styles.switcher}>
        <span className={styles.label}>Espaço</span>
        <span
          className={`${styles.button} ${styles.disabledButton}`}
          role="alert"
          title={errorMessage ?? undefined}
          aria-label={`Erro ao carregar espaços. ${errorMessage ?? ''}`}
        >
          <span className={styles.name}>Erro ao carregar espaços</span>
        </span>
      </div>
    )
  }

  if (spaces.length === 0 || currentSpace === null) {
    return (
      <div className={styles.switcher}>
        <span className={styles.label}>Espaço</span>
        <span
          className={`${styles.button} ${styles.disabledButton}`}
          aria-disabled="true"
        >
          <span className={styles.name}>Nenhum espaço disponível</span>
        </span>
      </div>
    )
  }

  return (
    <div
      className={styles.switcher}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node)) {
          closeMenu()
        }
      }}
      onKeyDown={handleMenuKeyDown}
    >
      <span className={styles.label}>Espaço</span>
      <div className={styles.menuWrap}>
        <button
          type="button"
          className={styles.button}
          aria-haspopup="menu"
          aria-expanded={isOpen}
          aria-controls={isOpen ? menuId : undefined}
          aria-label={`Espaço atual: ${currentSpace.name}. Alterar espaço`}
          onClick={() => setIsOpen((open) => !open)}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown' && !isOpen) {
              event.preventDefault()
              setIsOpen(true)
            }
          }}
        >
          <span className={styles.name}>{currentSpace.name}</span>
          <ChevronDownIcon className={styles.chevron} />
        </button>

        {isOpen && (
          <ul
            ref={menuRef}
            id={menuId}
            className={styles.menu}
            role="menu"
            aria-label="Espaços disponíveis"
          >
            {spaces.map((space) => {
              const isCurrent = space.id === currentSpace.id
              return (
                <li key={space.id} role="none">
                  <button
                    type="button"
                    role="menuitemradio"
                    aria-checked={isCurrent}
                    data-space-option=""
                    className={
                      isCurrent
                        ? `${styles.menuItem} ${styles.menuItemCurrent}`
                        : styles.menuItem
                    }
                    onClick={() => {
                      selectSpace(space.id)
                      closeMenu()
                    }}
                  >
                    <span className={styles.menuItemName}>{space.name}</span>
                    {isCurrent && (
                      <span className={styles.menuItemMark} aria-hidden="true">
                        ✓
                      </span>
                    )}
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )
}
