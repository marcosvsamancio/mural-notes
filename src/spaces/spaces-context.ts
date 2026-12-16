import { createContext, useContext } from 'react'
import type { SpaceRow } from '../sync/schema'

export type SpacesStatus = 'loading' | 'ready' | 'error'

export interface SpacesContextValue {
  status: SpacesStatus
  /** Mensagem segura quando status='error'; nunca inclui credenciais. */
  errorMessage: string | null
  spaces: SpaceRow[]
  currentSpace: SpaceRow | null
  selectSpace: (spaceId: string) => void
}

export const SpacesContext = createContext<SpacesContextValue | null>(null)

export function useSpaces(): SpacesContextValue {
  const context = useContext(SpacesContext)
  if (!context) {
    throw new Error('useSpaces deve ser usado dentro de <SpacesProvider>.')
  }
  return context
}
