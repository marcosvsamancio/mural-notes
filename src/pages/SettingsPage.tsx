import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/auth-context'
import { EmptyState } from '../components/ui/EmptyState'
import { SettingsIcon } from '../components/ui/icons'
import { LabelsSection } from '../labels/labels'
import { InboxModeSetting } from '../inbox/InboxModeSetting'
import { NameForm } from '../profiles/NameForm'
import { SpaceSettings } from '../spaces/SpaceSettings'
import { SpacesSection } from '../spaces/SpacesSection'
import { useSync } from '../sync/sync-context'
import { UploadProblemsSection } from '../sync/UploadProblemsSection'
import styles from './pages.module.css'

export function SettingsPage() {
  const { user, signOut } = useAuth()
  const { service } = useSync()
  const [isSigningOut, setIsSigningOut] = useState(false)
  const [signOutError, setSignOutError] = useState<string | null>(null)

  async function handleSignOut() {
    setSignOutError(null)
    setIsSigningOut(true)
    try {
      const pending = await service.pendingUploads()
      if (
        pending > 0 &&
        !window.confirm(
          `Há ${pending} alteração(ões) ainda não enviada(s). Sair apaga essas alterações deste aparelho. Sair mesmo assim?`,
        )
      ) {
        return
      }
      await service.disconnectAndClearCurrent()
      const { error } = await signOut()
      if (error) {
        setSignOutError(error.message)
        if (user) await service.connectForUser(user.id)
      }
      // Em caso de sucesso, a alteração de sessão redireciona para /entrar.
    } catch {
      setSignOutError('Não foi possível sair. Tente novamente.')
    } finally {
      setIsSigningOut(false)
    }
  }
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
        description="Tema, densidade, participantes, retenção da Lixeira e integrações serão adicionados nas próximas etapas."
      />

      <NameForm />

      <InboxModeSetting />

      <SpacesSection />

      <SpaceSettings />

      <LabelsSection />

      <section
        className={styles.accountCard}
        aria-labelledby="conta-title"
      >
        <div className={styles.accountContent}>
          <h2 id="conta-title" className={styles.accountTitle}>
            Conta
          </h2>
          <p className={styles.accountDescription}>
            {user?.email
              ? `Sessão iniciada como ${user.email}.`
              : 'Sessão iniciada.'}
          </p>
          {signOutError ? (
            <p className={styles.accountError} role="alert">
              {signOutError}
            </p>
          ) : null}
        </div>
        <button
          type="button"
          className={styles.signOutButton}
          onClick={handleSignOut}
          disabled={isSigningOut}
        >
          {isSigningOut ? 'Saindo…' : 'Sair'}
        </button>
      </section>

      <UploadProblemsSection />

      <section
        className={styles.diagnosticCard}
        aria-labelledby="diagnostico-title"
      >
        <div className={styles.diagnosticContent}>
          <p className={styles.diagnosticEyebrow}>
            Etapa 2 — prova de conceito
          </p>
          <h2 id="diagnostico-title" className={styles.diagnosticTitle}>
            Persistência local
          </h2>
          <p className={styles.diagnosticDescription}>
            Tela técnica para verificar se o PowerSync grava SQLite no OPFS sem
            Supabase, servidor remoto ou autenticação. Não faz parte do produto
            final.
          </p>
        </div>
        <Link
          className={styles.diagnosticLink}
          to="/diagnostico-persistencia"
        >
          Abrir diagnóstico de persistência
        </Link>
      </section>
    </section>
  )
}
