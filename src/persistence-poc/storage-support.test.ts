import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  detectStorageCapabilities,
  formatBytes,
  requestPersistentStorage,
} from './storage-support'

const originalStorageDescriptor = Object.getOwnPropertyDescriptor(
  window.navigator,
  'storage',
)

function setStorage(storage: Partial<StorageManager> | undefined) {
  Object.defineProperty(window.navigator, 'storage', {
    configurable: true,
    value: storage,
  })
}

afterEach(() => {
  if (originalStorageDescriptor) {
    Object.defineProperty(window.navigator, 'storage', originalStorageDescriptor)
  } else {
    Reflect.deleteProperty(window.navigator, 'storage')
  }
})

describe('formatBytes', () => {
  it('formata valores ausentes, bytes, kilobytes e gigabytes', () => {
    expect(formatBytes(null)).toBe('não informado')
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(2048)).toBe('2.0 KB')
    expect(formatBytes(4 * 1024 * 1024 * 1024)).toBe('4.0 GB')
  })
})

describe('detectStorageCapabilities', () => {
  it('não trata armazenamento ausente como OPFS disponível', async () => {
    setStorage(undefined)

    const capabilities = await detectStorageCapabilities()

    expect(capabilities.opfsSupported).toBe(false)
    expect(capabilities.opfsAccessible).toBe(false)
    expect(capabilities.persistenceApiSupported).toBe(false)
    expect(capabilities.persisted).toBeNull()
  })

  it('reporta OPFS acessível e persistência concedida', async () => {
    setStorage({
      getDirectory: vi.fn().mockResolvedValue({}),
      persist: vi.fn().mockResolvedValue(true),
      persisted: vi.fn().mockResolvedValue(true),
      estimate: vi.fn().mockResolvedValue({ usage: 2048, quota: 4096 }),
    })

    const capabilities = await detectStorageCapabilities()

    expect(capabilities.opfsSupported).toBe(true)
    expect(capabilities.opfsAccessible).toBe(true)
    expect(capabilities.persistenceApiSupported).toBe(true)
    expect(capabilities.persisted).toBe(true)
    expect(capabilities.usage).toBe(2048)
    expect(capabilities.quota).toBe(4096)
  })

  it('marca OPFS como inacessível quando o navegador nega o diretório', async () => {
    setStorage({
      getDirectory: vi.fn().mockRejectedValue(new Error('SecurityError')),
    })

    const capabilities = await detectStorageCapabilities()

    expect(capabilities.opfsSupported).toBe(true)
    expect(capabilities.opfsAccessible).toBe(false)
  })
})

describe('requestPersistentStorage', () => {
  it('informa quando a API não existe', async () => {
    setStorage(undefined)

    await expect(requestPersistentStorage()).resolves.toBe('unsupported')
  })

  it('informa concessão e negação', async () => {
    setStorage({ persist: vi.fn().mockResolvedValue(true) })
    await expect(requestPersistentStorage()).resolves.toBe('granted')

    setStorage({ persist: vi.fn().mockResolvedValue(false) })
    await expect(requestPersistentStorage()).resolves.toBe('denied')

    setStorage({ persist: vi.fn().mockRejectedValue(new Error('falha')) })
    await expect(requestPersistentStorage()).resolves.toBe('denied')
  })
})
