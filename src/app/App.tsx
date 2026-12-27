import type { SupabaseClient } from '@supabase/supabase-js'
import { Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider } from '../auth/AuthProvider'
import { InvitePage } from '../pages/InvitePage'
import { ProtectedRoute } from '../auth/ProtectedRoute'
import { PowerSyncProvider } from '../sync/PowerSyncProvider'
import type { PowerSyncService } from '../sync/powerSyncService'
import { SpacesProvider } from '../spaces/SpacesProvider'
import { AppShell } from '../components/layout/AppShell'
import { ArchivePage } from '../pages/ArchivePage'
import { AuthPage } from '../pages/AuthPage'
import { MuralPage } from '../pages/MuralPage'
import { PersistenceDiagnosticsPage } from '../persistence-poc/PersistenceDiagnosticsPage'
import { InboxPage } from '../pages/InboxPage'
import { SettingsPage } from '../pages/SettingsPage'

interface AppProps {
  /** Injetável para testes; em produção o provider usa o singleton do Supabase. */
  supabaseClient?: SupabaseClient
  /** Injetável para testes; em produção usa o serviço singleton do PowerSync. */
  powerSyncService?: PowerSyncService
}

export function App({ supabaseClient, powerSyncService }: AppProps) {
  return (
    <AuthProvider supabaseClient={supabaseClient}>
      <PowerSyncProvider service={powerSyncService}>
        <SpacesProvider>
          <Routes>
            <Route path="entrar" element={<AuthPage />} />
            <Route path="login" element={<AuthPage />} />
            <Route element={<ProtectedRoute />}>
              <Route element={<AppShell />}>
                <Route index element={<MuralPage />} />
                <Route path="prioridades" element={<Navigate to="/" replace />} />
                <Route path="entrada" element={<InboxPage />} />
                <Route path="arquivo" element={<ArchivePage />} />
                <Route path="ajustes" element={<SettingsPage />} />
                <Route path="convite/:token" element={<InvitePage />} />
                <Route
                  path="diagnostico-persistencia"
                  element={<PersistenceDiagnosticsPage />}
                />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Route>
            </Route>
          </Routes>
        </SpacesProvider>
      </PowerSyncProvider>
    </AuthProvider>
  )
}
