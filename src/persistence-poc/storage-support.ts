export type StorageCapabilities = {
  secureContext: boolean
  opfsSupported: boolean
  opfsAccessible: boolean
  workerSupported: boolean
  persistenceApiSupported: boolean
  persisted: boolean | null
  usage: number | null
  quota: number | null
}

export type PersistenceRequestResult = 'granted' | 'denied' | 'unsupported'

export async function probeOpfsAccess(): Promise<boolean> {
  if (
    typeof navigator === 'undefined' ||
    typeof navigator.storage?.getDirectory !== 'function'
  ) {
    return false
  }

  try {
    await navigator.storage.getDirectory()
    return true
  } catch {
    return false
  }
}

export async function detectStorageCapabilities(): Promise<StorageCapabilities> {
  const opfsSupported =
    typeof navigator !== 'undefined' &&
    typeof navigator.storage?.getDirectory === 'function'
  const opfsAccessible = opfsSupported ? await probeOpfsAccess() : false
  const persistenceApiSupported =
    typeof navigator !== 'undefined' &&
    typeof navigator.storage?.persist === 'function'

  let persisted: boolean | null = null
  if (typeof navigator?.storage?.persisted === 'function') {
    try {
      persisted = await navigator.storage.persisted()
    } catch {
      persisted = null
    }
  }

  let usage: number | null = null
  let quota: number | null = null
  if (typeof navigator?.storage?.estimate === 'function') {
    try {
      const estimate = await navigator.storage.estimate()
      usage = estimate.usage ?? null
      quota = estimate.quota ?? null
    } catch {
      // A estimativa é apenas informativa; não altera a decisão de persistência.
    }
  }

  return {
    secureContext: Boolean(window.isSecureContext),
    opfsSupported,
    opfsAccessible,
    workerSupported: typeof Worker !== 'undefined',
    persistenceApiSupported,
    persisted,
    usage,
    quota,
  }
}

export async function requestPersistentStorage(): Promise<PersistenceRequestResult> {
  if (typeof navigator?.storage?.persist !== 'function') {
    return 'unsupported'
  }

  try {
    const granted = await navigator.storage.persist()
    return granted ? 'granted' : 'denied'
  } catch {
    return 'denied'
  }
}

export function formatBytes(value: number | null): string {
  if (value === null) {
    return 'não informado'
  }

  if (value < 1024) {
    return `${value} B`
  }

  const units = ['KB', 'MB', 'GB', 'TB']
  let size = value / 1024
  let unitIndex = 0

  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024
    unitIndex += 1
  }

  return `${size.toFixed(size >= 10 ? 0 : 1)} ${units[unitIndex]}`
}
