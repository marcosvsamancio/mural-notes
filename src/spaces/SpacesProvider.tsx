import type { ReactNode } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from '../auth/auth-context'
import { useSync } from '../sync/sync-context'
import type { PowerSyncDatabaseLike } from '../sync/powerSyncDatabase'
import type { SpaceRow } from '../sync/schema'
import {
  SpacesContext,
  type SpacesContextValue,
  type SpacesStatus,
} from './spaces-context'
import { fetchSpacesForUser, watchSpacesForUser } from './spacesQuery'

const SPACES_ERROR_MESSAGE =
  'Não foi possível carregar os espaços do banco local.'

function selectionStorageKey(userId: string): string {
  return `mural-current-space:${userId}`
}

function readPersistedSpaceId(userId: string): string | null {
  try {
    return window.localStorage.getItem(selectionStorageKey(userId))
  } catch {
    return null
  }
}

function persistSpaceId(userId: string, spaceId: string): void {
  try {
    window.localStorage.setItem(selectionStorageKey(userId), spaceId)
  } catch {
    // Armazenamento indisponível (ex.: modo privado): a seleção vale só em memória.
  }
}

interface SpacesInternalState {
  /** Usuário ao qual `spaces`/`status` pertencem; igual a null = nenhum dado ainda. */
  userId: string | null
  status: SpacesStatus
  errorMessage: string | null
  spaces: SpaceRow[]
  selected: { userId: string; spaceId: string } | null
}

const INITIAL_STATE: SpacesInternalState = {
  userId: null,
  status: 'loading',
  errorMessage: null,
  spaces: [],
  selected: null,
}

/**
 * Lê os espaços do usuário autenticado a partir do banco PowerSync já
 * gerenciado pelo PowerSyncService (nenhuma instância nova é criada) e
 * mantém a seleção do espaço atual compartilhada entre as páginas.
 *
 * A seleção é individual: vale apenas para a sessão local, é persistida por
 * UUID de usuário em localStorage e nunca altera dados compartilhados.
 * Dados de outro usuário nunca são expostos: o estado visível é derivado do
 * par (usuário atual, estado), e um estado de outro usuário aparece como
 * carregamento até os dados dele chegarem.
 */
export function SpacesProvider({ children }: { children: ReactNode }) {
  const { user, isLoading: isAuthLoading } = useAuth()
  const { service, syncState } = useSync()
  const userId = user?.id ?? null

  const [state, setState] = useState<SpacesInternalState>(INITIAL_STATE)
  const spacesRef = useRef<SpaceRow[]>([])
  const appliedRef = useRef<{
    userId: string
    database: PowerSyncDatabaseLike
  } | null>(null)

  const applySpaces = useCallback((forUserId: string, spaces: SpaceRow[]) => {
    spacesRef.current = spaces
    setState((previous) => ({
      ...previous,
      userId: forUserId,
      status: 'ready',
      errorMessage: null,
      spaces,
    }))
  }, [])

  const applyError = useCallback((forUserId: string) => {
    setState((previous) => ({
      status: 'error',
      errorMessage: SPACES_ERROR_MESSAGE,
      spaces: previous.userId === forUserId ? previous.spaces : [],
      selected: previous.selected,
      userId: forUserId,
    }))
  }, [])

  useEffect(() => {
    if (isAuthLoading || userId === null) {
      return
    }

    const database = service.getDatabase()
    if (!database) {
      // O serviço ainda vai criar o banco deste usuário; o efeito roda de
      // novo quando o estado de sincronização mudar.
      return
    }

    const isSameContext =
      appliedRef.current?.userId === userId &&
      appliedRef.current?.database === database
    if (!isSameContext) {
      appliedRef.current = { userId, database }
      spacesRef.current = []
    }

    let cancelled = false

    const stopWatching = watchSpacesForUser(database, userId, {
      onSpaces: (spaces) => {
        if (!cancelled) {
          applySpaces(userId, spaces)
        }
      },
      onError: () => {
        if (!cancelled) {
          applyError(userId)
        }
      },
    })

    fetchSpacesForUser(database, userId)
      .then((spaces) => {
        if (!cancelled) {
          applySpaces(userId, spaces)
        }
      })
      .catch(() => {
        if (!cancelled) {
          applyError(userId)
        }
      })

    return () => {
      cancelled = true
      stopWatching()
    }
    // syncState entra como gatilho: quando o banco do usuário passa a existir
    // (connecting → conectado), o efeito roda de novo e encontra a instância.
  }, [isAuthLoading, userId, service, syncState, applySpaces, applyError])

  const selectSpace = useCallback(
    (spaceId: string) => {
      if (!userId) {
        return
      }
      // Nunca seleciona um ID fora da lista local autorizada deste usuário.
      if (!spacesRef.current.some((space) => space.id === spaceId)) {
        return
      }
      persistSpaceId(userId, spaceId)
      setState((previous) => ({
        ...previous,
        selected: { userId, spaceId },
      }))
    },
    [userId],
  )

  const isCurrentUserState = userId !== null && state.userId === userId
  const visibleSpaces = isCurrentUserState ? state.spaces : []
  const visibleStatus: SpacesStatus = isCurrentUserState
    ? state.status
    : 'loading'

  const selectedSpaceId =
    userId !== null && state.selected?.userId === userId
      ? state.selected.spaceId
      : userId !== null
        ? readPersistedSpaceId(userId)
        : null

  const currentSpace =
    visibleSpaces.find((space) => space.id === selectedSpaceId) ??
    visibleSpaces[0] ??
    null

  const value: SpacesContextValue = {
    status: visibleStatus,
    errorMessage: isCurrentUserState ? state.errorMessage : null,
    spaces: visibleSpaces,
    currentSpace,
    selectSpace,
  }

  return (
    <SpacesContext.Provider value={value}>{children}</SpacesContext.Provider>
  )
}
