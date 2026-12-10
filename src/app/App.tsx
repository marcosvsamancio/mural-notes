import { Navigate, Route, Routes } from 'react-router-dom'
import { AppShell } from '../components/layout/AppShell'
import { ArchivePage } from '../pages/ArchivePage'
import { MuralPage } from '../pages/MuralPage'
import { PrioritiesPage } from '../pages/PrioritiesPage'
import { SettingsPage } from '../pages/SettingsPage'

export function App() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<MuralPage />} />
        <Route path="prioridades" element={<PrioritiesPage />} />
        <Route path="arquivo" element={<ArchivePage />} />
        <Route path="ajustes" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}
