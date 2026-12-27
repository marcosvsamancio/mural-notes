import { useState, type FormEvent } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/auth-context'
import styles from './AuthPage.module.css'

type AuthMode = 'login' | 'signup'

interface LocationState {
  from?: { pathname?: unknown }
}

function resolvePostAuthPath(state: unknown): string {
  if (state !== null && typeof state === 'object') {
    const from = (state as LocationState).from
    const pathname = from?.pathname
    if (
      typeof pathname === 'string' &&
      pathname.startsWith('/') &&
      !pathname.startsWith('//') &&
      pathname !== '/entrar' &&
      pathname !== '/login'
    ) {
      return pathname
    }
  }
  return '/'
}

export function AuthPage() {
  const { user, isLoading, configError, signIn, signUp } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()

  const [mode, setMode] = useState<AuthMode>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [name, setName] = useState('')
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [infoMessage, setInfoMessage] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  if (configError) {
    return (
      <main className={styles.page} aria-labelledby="entrar-title">
        <div className={styles.card} role="alert">
          <h1 id="entrar-title" className={styles.title}>
            Configuração ausente
          </h1>
          <p className={styles.description}>{configError}</p>
        </div>
      </main>
    )
  }

  if (isLoading) {
    return (
      <main className={styles.page}>
        <p className={styles.status} role="status">
          Carregando sua sessão…
        </p>
      </main>
    )
  }

  if (user) {
    return <Navigate to={resolvePostAuthPath(location.state)} replace />
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setErrorMessage(null)
    setInfoMessage(null)
    setIsSubmitting(true)

    try {
      if (mode === 'login') {
        const { error } = await signIn(email, password)
        if (error) {
          setErrorMessage(error.message)
          return
        }
        navigate(resolvePostAuthPath(location.state), { replace: true })
      } else {
        const { error, needsEmailConfirmation } = await signUp(email, password, name)
        if (error) {
          setErrorMessage(error.message)
          return
        }
        if (needsEmailConfirmation) {
          setInfoMessage(
            'Cadastro criado. Verifique seu e-mail e confirme o link enviado para acessar o Mural.',
          )
          setPassword('')
          return
        }
        navigate(resolvePostAuthPath(location.state), { replace: true })
      }
    } catch {
      setErrorMessage(
        'Não foi possível concluir a operação. Tente novamente.',
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  const isLogin = mode === 'login'

  return (
    <main className={styles.page} aria-labelledby="entrar-title">
      <div className={styles.card}>
        <header className={styles.header}>
          <p className={styles.eyebrow}>Mural Compartilhado</p>
          <h1 id="entrar-title" className={styles.title}>
            {isLogin ? 'Entrar' : 'Criar conta'}
          </h1>
          <p className={styles.description}>
            {isLogin
              ? 'Entre com seu e-mail para acessar seus espaços.'
              : 'Crie uma conta para participar de espaços compartilhados.'}
          </p>
        </header>

        <div className={styles.modeSwitch} role="tablist" aria-label="Modo de autenticação">
          <button
            type="button"
            role="tab"
            aria-selected={isLogin}
            className={isLogin ? styles.modeActive : styles.modeButton}
            onClick={() => {
              setMode('login')
              setErrorMessage(null)
              setInfoMessage(null)
            }}
          >
            Entrar
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={!isLogin}
            className={!isLogin ? styles.modeActive : styles.modeButton}
            onClick={() => {
              setMode('signup')
              setErrorMessage(null)
              setInfoMessage(null)
            }}
          >
            Criar conta
          </button>
        </div>

        <form className={styles.form} onSubmit={handleSubmit}>
          {!isLogin && (
            <div className={styles.field}>
              <label className={styles.label} htmlFor="auth-name">Nome</label>
              <input id="auth-name" className={styles.input} autoComplete="nickname" required maxLength={40}
                value={name} onChange={(e) => setName(e.target.value)} />
            </div>
          )}
          <div className={styles.field}>
            <label className={styles.label} htmlFor="auth-email">
              E-mail
            </label>
            <input
              id="auth-email"
              className={styles.input}
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </div>

          <div className={styles.field}>
            <label className={styles.label} htmlFor="auth-password">
              Senha
            </label>
            <input
              id="auth-password"
              className={styles.input}
              type="password"
              autoComplete={isLogin ? 'current-password' : 'new-password'}
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </div>

          {errorMessage ? (
            <p className={styles.error} role="alert">
              {errorMessage}
            </p>
          ) : null}
          {infoMessage ? (
            <p className={styles.info} role="status">
              {infoMessage}
            </p>
          ) : null}

          <button
            type="submit"
            className={styles.submit}
            disabled={isSubmitting}
          >
            {isSubmitting
              ? 'Aguarde…'
              : isLogin
                ? 'Entrar'
                : 'Criar conta'}
          </button>
        </form>
      </div>
    </main>
  )
}
