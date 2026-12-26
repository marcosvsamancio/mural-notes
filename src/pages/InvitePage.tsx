import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { spaceApi, type LinkPreview } from '../spaces/spaceApi'
import styles from './pages.module.css'

/** Destino do link de convite (/convite/:token). Exige login e internet. */
export function InvitePage() {
  const { token = '' } = useParams()
  const navigate = useNavigate()
  const [preview, setPreview] = useState<LinkPreview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    spaceApi.previewLink(token).then(
      (rows) => setPreview(rows[0] ?? null),
      (e: Error) => setError(e.message),
    )
  }, [token])

  function accept() {
    setBusy(true)
    setError(null)
    spaceApi.acceptLink(token).then(
      () => navigate('/', { replace: true }),
      (e: Error) => {
        setError(e.message)
        setBusy(false)
      },
    )
  }

  return (
    <section className={styles.page} aria-labelledby="convite-title">
      <header className={styles.header}>
        <h1 id="convite-title" className={styles.title}>
          Convite para um espaço
        </h1>
      </header>
      {preview && (
        <>
          <p className={styles.description}>
            {preview.invited_by_email ?? 'Alguém'} convidou você para o espaço “{preview.space_name}”.
          </p>
          <button type="button" className={styles.primaryButton} onClick={accept} disabled={busy}>
            Entrar no espaço
          </button>
        </>
      )}
      {!preview && !error && <p className={styles.description}>Verificando o convite…</p>}
      {error && <p className={styles.errorText} role="alert">{error}</p>}
      <button type="button" className={styles.secondaryButton} onClick={() => navigate('/')}>
        Ir para o Mural
      </button>
    </section>
  )
}
