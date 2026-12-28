import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../auth/auth-context'
import styles from '../pages/pages.module.css'
import { useProfiles } from '../profiles/profiles'
import { useSpaces } from './spaces-context'
import { spaceApi, type Invite, type LinkInvite, type Member } from './spaceApi'

export function SpacesSection() {
  const { user } = useAuth()
  const { currentSpace } = useSpaces()
  const { names } = useProfiles()
  const spaceId = currentSpace?.id ?? null
  const [members, setMembers] = useState<Member[]>([])
  const [invites, setInvites] = useState<Invite[]>([])
  const [links, setLinks] = useState<LinkInvite[]>([])
  const [newLink, setNewLink] = useState<string | null>(null)
  const [email, setEmail] = useState('')
  const [newName, setNewName] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(() => {
    if (!spaceId) return
    spaceApi.members(spaceId).then(setMembers, () => setMembers([]))
    spaceApi.invites(spaceId).then(setInvites, () => setInvites([]))
    spaceApi.links(spaceId).then(setLinks, () => setLinks([]))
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
                  {names[m.user_id] ? `${names[m.user_id]} · ${m.email}` : m.email} {m.role === 'owner' ? '(criador)' : ''}{' '}
                  {isOwner && m.role !== 'owner' && (
                    <button
                      type="button"
                      className={styles.secondaryButton}
                      onClick={() => {
                        if (window.confirm(`Remover ${names[m.user_id] ?? m.email} do espaço “${currentSpace.name}”?`)) {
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
            <p className={styles.accountDescription}>Ou convide por link (uso único, vale 7 dias):</p>
            <button
              type="button"
              className={styles.secondaryButton}
              onClick={() => {
                setError(null)
                setMessage(null)
                spaceApi.createLink(currentSpace.id).then(
                  (token) => {
                    setNewLink(`${window.location.origin}/convite/${token}`)
                    load()
                  },
                  (e: Error) => setError(e.message),
                )
              }}
            >
              Gerar link de convite
            </button>
            {newLink && (
              <div>
                <input readOnly aria-label="Link de convite" className={styles.fieldInput} value={newLink} onFocus={(e) => e.currentTarget.select()} />
                <button
                  type="button"
                  className={styles.secondaryButton}
                  onClick={() => navigator.clipboard?.writeText(newLink).then(() => setMessage('Link copiado.'), () => setMessage('Copie o link manualmente.'))}
                >
                  Copiar
                </button>
                <p className={styles.accountDescription}>
                  Este link aparece só agora. Quem tiver o link e uma conta com e-mail confirmado entra no espaço: compartilhe apenas com quem você quer convidar.
                </p>
              </div>
            )}
            {links.length > 0 && (
              <ul>
                {links.map((l) => (
                  <li key={l.id}>
                    Link ativo até {new Date(l.expires_at).toLocaleDateString('pt-BR')}{' '}
                    <button type="button" className={styles.secondaryButton} onClick={() => { setNewLink(null); run(spaceApi.revokeLink(l.id), 'Link cancelado.') }}>
                      Cancelar
                    </button>
                  </li>
                ))}
              </ul>
            )}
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
