import { useEffect, useState, type FormEvent } from 'react'
import { useAuth } from '../auth/auth-context'
import styles from '../pages/pages.module.css'
import { useProfiles } from './profiles'

export function NameForm({ onlyWhenMissing = false }: { onlyWhenMissing?: boolean }) {
  const { userId, names, loaded, save } = useProfiles()
  const signUpName = useAuth().user?.user_metadata?.display_name as string | undefined
  const current = names[userId]
  const [draft, setDraft] = useState<string | null>(null)
  const [message, setMessage] = useState('')

  // Conta nova: grava o nome informado no cadastro.
  useEffect(() => {
    if (loaded && !current && signUpName) void save(signUpName)
  }, [loaded, current, signUpName, save])

  if (onlyWhenMissing && (!loaded || current || signUpName)) return null

  async function submit(event: FormEvent) {
    event.preventDefault()
    const name = (draft ?? current ?? '').trim()
    if (!name) return setMessage('Informe um nome.')
    const ok = await save(name)
    setMessage(ok ? 'Nome salvo.' : 'Não foi possível salvar. Verifique a conexão.')
  }

  return (
    <form className={styles.cardForm} onSubmit={(e) => void submit(e)}>
      <label className={styles.formTitle} htmlFor="display-name">
        {onlyWhenMissing ? 'Como você quer ser chamado?' : 'Seu nome'}
      </label>
      <input id="display-name" className={styles.fieldInput} maxLength={40} autoComplete="nickname"
        value={draft ?? current ?? ''} onChange={(e) => setDraft(e.target.value)} />
      <div className={styles.formActions}>
        <button type="submit" className={styles.primaryButton}>Salvar nome</button>
      </div>
      {message && <p role="status" className={styles.description}>{message}</p>}
    </form>
  )
}
