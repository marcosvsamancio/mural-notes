import { useCallback, useEffect, useState } from 'react'
import styles from '../pages/pages.module.css'
import { spaceApi, type MyInvite } from './spaceApi'

/** Convites recebidos por esta conta. Silencioso sem rede ou sem convites. */
export function MyInvites() {
  const [invites, setInvites] = useState<MyInvite[]>([])
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(() => {
    spaceApi.myInvites().then(setInvites, () => setInvites([]))
  }, [])
  useEffect(() => {
    load()
    window.addEventListener('online', load)
    return () => window.removeEventListener('online', load)
  }, [load])

  if (invites.length === 0 && !error) return null
  return (
    <div role="region" aria-label="Convites recebidos" className={styles.accountCard}>
      {invites.map((invite) => (
        <div key={invite.id} className={styles.accountContent}>
          <p className={styles.accountDescription}>
            {invite.invited_by_email ?? 'Alguém'} convidou você para o espaço “{invite.space_name}”.
          </p>
          <button
            type="button"
            className={styles.secondaryButton}
            onClick={() => {
              setError(null)
              spaceApi.accept(invite.id).then(load, (e: Error) => setError(e.message))
            }}
          >
            Aceitar convite
          </button>
        </div>
      ))}
      {error && <p className={styles.errorText} role="alert">{error}</p>}
    </div>
  )
}
