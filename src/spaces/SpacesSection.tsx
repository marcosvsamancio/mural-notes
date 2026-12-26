import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../auth/auth-context'
import styles from '../pages/pages.module.css'
import { useSpaces } from './spaces-context'
import { spaceApi, type Invite, type Member } from './spaceApi'

export function SpacesSection() {
  const { user } = useAuth()
  const { currentSpace } = useSpaces()
  const spaceId = currentSpace?.id ?? null
  const [members, setMembers] = useState<Member[]>([])
  const [invites, setInvites] = useState<Invite[]>([])
  const [email, setEmail] = useState('')
  const [newName, setNewName] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(() => {
    if (!spaceId) return
    spaceApi.members(spaceId).then(setMembers, () => setMembers([]))
    spaceApi.invites(spaceId).then(setInvites, () => setInvites([]))
  }, [spaceId])
  useEffect(load, [load])

  function run(action: Promise<unknown>, done: string) {
    setError(null)
    setMessage(null)
    action.then(
      () => {
        setMessage(done)
        load()
      },
      (e: Error) => setError(e.message),
    )
  }

  const isOwner = members.some((m) => m.user_id === user?.id && m.role === 'owner')

  return (
    <section className={styles.accountCard} aria-labelledby="espacos-title">
      <div className={styles.accountContent}>
        <h2 id="espacos-title" className={styles.accountTitle}>
          Espaço e participantes
        </h2>
        {currentSpace && (
          <>
            <p className={styles.accountDescription}>Espaço atual: {currentSpace.name}</p>
            <ul>
              {members.map((m) => (
                <li key={m.user_id}>
                  {m.email} {m.role === 'owner' ? '(criador)' : ''}{' '}
                  {isOwner && m.role !== 'owner' && (
                    <button
                      type="button"
                      className={styles.secondaryButton}
                      onClick={() => {
                        if (window.confirm(`Remover ${m.email} do espaço “${currentSpace.name}”?`)) {
                          run(spaceApi.removeMember(currentSpace.id, m.user_id), 'Participante removido.')
                        }
                      }}
                    >
                      Remover
                    </button>
                  )}
                </li>
              ))}
              {invites.map((i) => (
                <li key={i.id}>
                  {i.email} — {i.status === 'expired' ? 'convite expirado' : 'convite pendente'}{' '}
                  <button type="button" className={styles.secondaryButton} onClick={() => run(spaceApi.revoke(i.id), 'Convite cancelado.')}>
                    Cancelar
                  </button>
                </li>
              ))}
            </ul>
            <label className={styles.fieldLabel} htmlFor="invite-email">E-mail para convidar</label>
            <input id="invite-email" type="email" className={styles.fieldInput} value={email} onChange={(e) => setEmail(e.target.value)} />
            <button
              type="button"
              className={styles.secondaryButton}
              disabled={!email.trim()}
              onClick={() => {
                run(spaceApi.invite(currentSpace.id, email), 'Convite criado. Avise a pessoa para abrir o app com esse e-mail.')
                setEmail('')
              }}
            >
              Convidar
            </button>
            {!isOwner && members.length > 0 && (
              <button
                type="button"
                className={styles.secondaryButton}
                onClick={() => {
                  if (window.confirm(`Sair do espaço “${currentSpace.name}”? Os cartões deixam de aparecer para você.`)) {
                    run(spaceApi.leave(currentSpace.id), 'Você saiu do espaço.')
                  }
                }}
              >
                Sair do espaço
              </button>
            )}
          </>
        )}
        <label className={styles.fieldLabel} htmlFor="new-space">Novo espaço</label>
        <input id="new-space" className={styles.fieldInput} value={newName} maxLength={120} onChange={(e) => setNewName(e.target.value)} />
        <button
          type="button"
          className={styles.secondaryButton}
          disabled={!newName.trim()}
          onClick={() => {
            run(spaceApi.createSpace(newName), 'Espaço criado.')
            setNewName('')
          }}
        >
          Criar espaço
        </button>
        {message && <p role="status">{message}</p>}
        {error && <p className={styles.errorText} role="alert">{error}</p>}
      </div>
    </section>
  )
}
