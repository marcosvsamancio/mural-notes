import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from './auth-context'
import styles from './ProtectedRoute.module.css'

/**
 * Protege as rotas principais: enquanto a sessão é recuperada, exibe um estado
 * de carregamento; sem usuário autenticado, redireciona para a autenticação
 * preservando o destino pretendido.
 */
export function ProtectedRoute() {
  const { user, isLoading, configError } = useAuth()
  const location = useLocation()

  if (configError) {
    return (
      <main className={styles.screen} aria-labelledby="mural-config-title">
        <div className={styles.card} role="alert">
          <h1 id="mural-config-title" className={styles.title}>
            Configuração ausente
          </h1>
          <p className={styles.description}>{configError}</p>
          <p className={styles.description}>
            Copie as variáveis de <code>.env.example</code> para{' '}
            <code>.env.local</code> e reinicie o servidor de desenvolvimento.
          </p>
        </div>
      </main>
    )
  }

  if (isLoading) {
    return (
      <main className={styles.screen}>
        <p className={styles.loading} role="status">
          Carregando sua sessão…
        </p>
      </main>
    )
  }

  if (!user) {
    return <Navigate to="/entrar" replace state={{ from: location }} />
  }

  return <Outlet />
}
