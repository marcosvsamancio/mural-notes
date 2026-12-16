import { UpdateType } from '@powersync/web'
import type { CrudEntry } from '@powersync/web'

/**
 * Backend em memória usado SOMENTE para simular o envio de operações.
 *
 * Ele não fala o protocolo do PowerSync Service, não usa Supabase e não valida
 * RLS de verdade. Serve para observar idempotência, tombstones e a diferença
 * entre erro transitório e rejeição permanente sem conectar a POC a nenhum
 * serviço externo.
 */
export type MockRejectionCode =
  | 'permission_denied'
  | 'tombstoned'
  | 'invalid_space'

export type MockApplyResult =
  | { status: 'applied'; applied: number }
  | { status: 'rejected'; code: MockRejectionCode; message: string }

export type MockRow = {
  id: string
  space_id: string
  title: string
}

/**
 * Erro que NÃO deve ser tratado como rejeição: a transação precisa continuar
 * na fila e ser tentada de novo. A POC o lança para provar que o chamador não
 * chama complete() antes de uma confirmação.
 */
export class SimulatedTransientError extends Error {
  constructor(message = 'Falha transitória simulada de rede.') {
    super(message)
    this.name = 'SimulatedTransientError'
  }
}

function rejected(
  code: MockRejectionCode,
  message: string,
): MockApplyResult {
  return { status: 'rejected', code, message }
}

function stringValue(
  data: Record<string, unknown> | undefined,
  key: string,
): string | null {
  const value = data?.[key]
  return typeof value === 'string' ? value : null
}

export class SimulatedUploadBackend {
  readonly #rows = new Map<string, MockRow>()
  readonly #tombstones = new Set<string>()
  readonly #initialRevokedSpaces: ReadonlySet<string>
  #revokedSpaces: Set<string>
  #applyCount = 0
  #transientFailuresRemaining = 0

  constructor(options: { revokedSpaces?: ReadonlySet<string> } = {}) {
    this.#initialRevokedSpaces = new Set(options.revokedSpaces ?? [])
    this.#revokedSpaces = new Set(this.#initialRevokedSpaces)
  }

  get applyCount(): number {
    return this.#applyCount
  }

  get size(): number {
    return this.#rows.size
  }

  /**
   * Simula o servidor revogando um espaço sem que o cliente ainda saiba.
   * É diferente de `#revokedSpaces` do runner, que representa o que o cliente
   * já confirmou.
   */
  revokeSpace(spaceId: string): void {
    this.#revokedSpaces.add(spaceId)
  }

  /** Faz a próxima chamada lançar um erro transitório. */
  failNextApply(times = 1): void {
    this.#transientFailuresRemaining = times
  }

  #spaceOf(entry: CrudEntry): string | null {
    const opData: Record<string, unknown> | undefined = entry.opData
    const previousValues: Record<string, unknown> | undefined =
      entry.previousValues

    return (
      stringValue(opData, 'space_id') ??
      stringValue(previousValues, 'space_id') ??
      this.#rows.get(entry.id)?.space_id ??
      null
    )
  }

  /**
   * Valida a transação inteira antes de aplicar qualquer operação, imitando a
   * atomicidade esperada do endpoint de upload real.
   */
  apply(entries: readonly CrudEntry[]): MockApplyResult {
    this.#applyCount += 1

    if (this.#transientFailuresRemaining > 0) {
      this.#transientFailuresRemaining -= 1
      throw new SimulatedTransientError()
    }

    for (const entry of entries) {
      const spaceId = this.#spaceOf(entry)

      if (spaceId === null) {
        return rejected(
          'invalid_space',
          `Operação ${entry.op} sem space_id identificável para o cartão ${entry.id}.`,
        )
      }

      if (this.#revokedSpaces.has(spaceId)) {
        return rejected(
          'permission_denied',
          `Usuário sem acesso ao espaço ${spaceId}.`,
        )
      }

      if (
        this.#tombstones.has(entry.id) &&
        entry.op !== UpdateType.DELETE
      ) {
        return rejected(
          'tombstoned',
          `O cartão ${entry.id} foi excluído definitivamente; PUT/PATCH não pode ressuscitá-lo.`,
        )
      }
    }

    for (const entry of entries) {
      const opData: Record<string, unknown> | undefined = entry.opData

      switch (entry.op) {
        case UpdateType.PUT: {
          const spaceId = this.#spaceOf(entry)

          if (spaceId === null) {
            return rejected(
              'invalid_space',
              `PUT sem space_id identificável para o cartão ${entry.id}.`,
            )
          }

          this.#rows.set(entry.id, {
            id: entry.id,
            space_id: spaceId,
            title: stringValue(opData, 'title') ?? '',
          })
          break
        }
        case UpdateType.PATCH: {
          const row = this.#rows.get(entry.id)

          if (row) {
            const title = stringValue(opData, 'title')
            if (title !== null) {
              row.title = title
            }
          }
          break
        }
        case UpdateType.DELETE:
          this.#rows.delete(entry.id)
          break
      }
    }

    return { status: 'applied', applied: entries.length }
  }

  /**
   * Simula a exclusão definitiva no servidor. Em um backend real, esse registro
   * precisaria ser persistente (tombstone) e transacional.
   */
  deletePermanently(id: string): void {
    this.#rows.delete(id)
    this.#tombstones.add(id)
  }

  get(id: string): MockRow | null {
    const row = this.#rows.get(id)
    return row ? { ...row } : null
  }

  listRows(): MockRow[] {
    return [...this.#rows.values()]
      .map((row) => ({ ...row }))
      .sort((left, right) => left.id.localeCompare(right.id))
  }

  clear(): void {
    this.#rows.clear()
    this.#tombstones.clear()
    this.#revokedSpaces = new Set(this.#initialRevokedSpaces)
    this.#applyCount = 0
    this.#transientFailuresRemaining = 0
  }
}
