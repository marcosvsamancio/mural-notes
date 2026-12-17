import type { Authenticator } from '@powersync/web'
import { describe, expect, it, vi } from 'vitest'
import {
  createFakeDatabaseFactory,
  type FakeDatabaseFactory,
} from '../test/fakePowerSyncDatabase'
import {
  PowerSyncService,
  mapSyncStatus,
  resolvePowerSyncEndpoint,
  type PowerSyncServiceDependencies,
  type SyncStatusLike,
} from './powerSyncService'

const ENDPOINT = 'https://example.invalid'

function createFakeAuthenticator(): Authenticator {
  return {
    resolveCredentials: vi.fn(async () => 'jwt-de-teste'),
    invalidateCredentials: vi.fn(),
  }
}

function makeService(
  fakeFactory: FakeDatabaseFactory,
  options?: {
    endpoint?: string | null
    isOnline?: () => boolean
    createUploader?: PowerSyncServiceDependencies['createUploader']
  },
) {
  const authenticator = createFakeAuthenticator()
  const service = new PowerSyncService({
    endpoint: options?.endpoint === undefined ? ENDPOINT : options.endpoint,
    createDatabase: fakeFactory.factory,
    createAuthenticator: () => authenticator,
    createUploader: options?.createUploader,
    isOnline: options?.isOnline,
  })
  return { service, authenticator }
}

const status = (partial: Partial<SyncStatusLike>): SyncStatusLike => ({
  connected: false,
  connecting: false,
  downloading: false,
  ...partial,
})

describe('mapSyncStatus', () => {
  it('mapeia conectado e sincronizado para synced', () => {
    expect(
      mapSyncStatus(status({ connected: true, hasSynced: true }), 'u1', true),
    ).toEqual({ kind: 'synced', userId: 'u1' })
  })

  it('mapeia downloading para syncing', () => {
    expect(
      mapSyncStatus(status({ connected: true, downloading: true }), 'u1', true),
    ).toEqual({ kind: 'syncing', userId: 'u1' })
  })

  it('mapeia ausência de conexão/sync para connecting', () => {
    expect(mapSyncStatus(status({}), 'u1', true)).toEqual({
      kind: 'connecting',
      userId: 'u1',
    })
  })

  it('mapeia erro de download online para error e offline para offline', () => {
    const withError = status({ downloadError: new Error('falha') })

    expect(mapSyncStatus(withError, 'u1', true).kind).toBe('error')
    expect(mapSyncStatus(withError, 'u1', false).kind).toBe('offline')
  })
})

describe('resolvePowerSyncEndpoint', () => {
  it('remove espaços e devolve null quando ausente/vazia', () => {
    expect(
      resolvePowerSyncEndpoint({ VITE_POWERSYNC_URL: ' https://x.invalid ' }),
    ).toBe('https://x.invalid')
    expect(resolvePowerSyncEndpoint({})).toBeNull()
    expect(resolvePowerSyncEndpoint({ VITE_POWERSYNC_URL: '  ' })).toBeNull()
  })
})

describe('PowerSyncService', () => {
  it('inicializa o banco do usuário e conecta com endpoint e authenticator', async () => {
    const fakeFactory = createFakeDatabaseFactory()
    const { service, authenticator } = makeService(fakeFactory)

    await service.connectForUser('user-a')

    expect(fakeFactory.created).toHaveLength(1)
    const database = fakeFactory.created[0]
    expect(database?.userId).toBe('user-a')
    expect(database?.init).toHaveBeenCalledTimes(1)
    expect(database?.connect).toHaveBeenCalledTimes(1)
    expect(database?.connect).toHaveBeenCalledWith({
      powerSyncEndpoint: ENDPOINT,
      authenticator,
    })
    expect(service.getState()).toEqual({ kind: 'synced', userId: 'user-a' })
    expect(service.getDatabase()).toBe(database)
  })

  it('conecta com o uploader quando createUploader é fornecido', async () => {
    const fakeFactory = createFakeDatabaseFactory()
    const upload = vi.fn(async () => undefined)
    const { service, authenticator } = makeService(fakeFactory, {
      createUploader: () => upload,
    })

    await service.connectForUser('user-a')

    expect(fakeFactory.created[0]?.connect).toHaveBeenCalledWith({
      powerSyncEndpoint: ENDPOINT,
      authenticator,
      upload,
    })
  })

  it('não cria banco quando o endpoint não está configurado', async () => {
    const fakeFactory = createFakeDatabaseFactory()
    const { service } = makeService(fakeFactory, { endpoint: null })

    await service.connectForUser('user-a')

    expect(fakeFactory.created).toHaveLength(0)
    expect(service.getState().kind).toBe('not-configured')
  })

  it('deduplica conexões concorrentes e repetidas para o mesmo usuário', async () => {
    const fakeFactory = createFakeDatabaseFactory()
    const { service } = makeService(fakeFactory)

    await Promise.all([
      service.connectForUser('user-a'),
      service.connectForUser('user-a'),
      service.connectForUser('user-a'),
    ])
    await service.connectForUser('user-a')

    expect(fakeFactory.created).toHaveLength(1)
    expect(fakeFactory.created[0]?.connect).toHaveBeenCalledTimes(1)
  })

  it('logout: desconecta com limpeza completa, fecha o banco e volta para idle', async () => {
    const fakeFactory = createFakeDatabaseFactory()
    const { service } = makeService(fakeFactory)

    await service.connectForUser('user-a')
    const database = fakeFactory.created[0]

    await service.disconnectAndClearCurrent()

    expect(database?.disconnectAndClear).toHaveBeenCalledWith({
      soft: false,
      clearLocal: false,
    })
    expect(database?.close).toHaveBeenCalledTimes(1)
    expect(database?.unregisterStatusListener).toHaveBeenCalled()
    expect(service.getState()).toEqual({ kind: 'idle' })
    expect(service.getDatabase()).toBeNull()
  })

  it('troca de usuário limpa o banco anterior antes de criar o do novo usuário', async () => {
    const fakeFactory = createFakeDatabaseFactory()
    const { service } = makeService(fakeFactory)

    await service.connectForUser('user-a')
    await service.connectForUser('user-b')

    expect(fakeFactory.created.map((db) => db.userId)).toEqual([
      'user-a',
      'user-b',
    ])
    expect(fakeFactory.events.indexOf('disconnectAndClear:user-a')).toBeLessThan(
      fakeFactory.events.indexOf('create:user-b'),
    )
    expect(fakeFactory.events.indexOf('close:user-a')).toBeLessThan(
      fakeFactory.events.indexOf('create:user-b'),
    )
    expect(service.getState()).toEqual({ kind: 'synced', userId: 'user-b' })
  })

  it('erro na limpeza do banco anterior não bloqueia a troca de usuário', async () => {
    const fakeFactory = createFakeDatabaseFactory({
      disconnectAndClearErrorForUserId: 'user-a',
    })
    const { service } = makeService(fakeFactory)

    await service.connectForUser('user-a')
    await service.disconnectAndClearCurrent()
    await service.connectForUser('user-b')

    const previous = fakeFactory.created[0]
    expect(previous?.disconnectAndClear).toHaveBeenCalled()
    expect(previous?.close).toHaveBeenCalled()
    expect(service.getState()).toEqual({ kind: 'synced', userId: 'user-b' })
    expect(service.getDatabase()).toBe(fakeFactory.created[1])
  })

  it('troca de usuário sem saída explícita não apaga a fila anterior', async () => {
    const fakeFactory = createFakeDatabaseFactory()
    const { service } = makeService(fakeFactory)

    await service.connectForUser('user-a')
    await service.syncUser(null)
    await service.connectForUser('user-b')

    expect(fakeFactory.created[0]?.disconnectAndClear).not.toHaveBeenCalled()
    expect(fakeFactory.created[0]?.close).toHaveBeenCalled()
  })

  it('erro de conexão entra em estado error seguro, descarta o banco e permite nova tentativa', async () => {
    const fakeFactory = createFakeDatabaseFactory({
      connectError: new Error('falha com token-super-secreto'),
    })
    const { service } = makeService(fakeFactory)

    await service.connectForUser('user-a')

    const failed = fakeFactory.created[0]
    expect(failed?.close).toHaveBeenCalled()
    expect(service.getDatabase()).toBeNull()
    expect(service.getState()).toEqual({
      kind: 'error',
      userId: 'user-a',
      message: 'Erro ao conectar à sincronização.',
    })

    fakeFactory.options.connectError = null
    await service.connectForUser('user-a')

    expect(fakeFactory.created).toHaveLength(2)
    expect(service.getState()).toEqual({ kind: 'synced', userId: 'user-a' })
  })

  it('reflete mudanças de status do SDK no estado (sincronizando, sem conexão, erro)', async () => {
    let online = true
    const fakeFactory = createFakeDatabaseFactory()
    const { service } = makeService(fakeFactory, {
      isOnline: () => online,
    })

    await service.connectForUser('user-a')
    const database = fakeFactory.created[0]
    if (!database) {
      throw new Error('banco fake não criado')
    }

    database.emitStatus(status({ connected: true, downloading: true }))
    expect(service.getState().kind).toBe('syncing')

    online = false
    database.emitStatus(
      status({ connected: false, downloadError: new Error('offline') }),
    )
    expect(service.getState().kind).toBe('offline')

    online = true
    database.emitStatus(
      status({ connected: false, downloadError: new Error('500') }),
    )
    expect(service.getState().kind).toBe('error')
  })

  it('login da mesma conta logo após logout reconecta em um novo banco', async () => {
    const fakeFactory = createFakeDatabaseFactory()
    const { service } = makeService(fakeFactory)

    await service.connectForUser('user-a')

    const logout = service.disconnectAndClearCurrent()
    const login = service.connectForUser('user-a')
    await Promise.all([logout, login])

    expect(fakeFactory.created).toHaveLength(2)
    expect(fakeFactory.created[0]?.close).toHaveBeenCalled()
    expect(service.getState()).toEqual({ kind: 'synced', userId: 'user-a' })
    expect(service.getDatabase()).toBe(fakeFactory.created[1])
  })

  it('syncUser(null) sem conexão apenas permanece idle, sem criar banco', async () => {
    const fakeFactory = createFakeDatabaseFactory()
    const { service } = makeService(fakeFactory)

    await service.syncUser(null)

    expect(fakeFactory.created).toHaveLength(0)
    expect(service.getState()).toEqual({ kind: 'idle' })
  })
})
