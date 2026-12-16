import type { CrudEntry } from '@powersync/web'

/**
 * Classificação de uma transação da fila de upload em relação aos espaços.
 *
 * Regra central: nunca descartar automaticamente uma transação cujo espaço é
 * desconhecido ou que mistura espaços. O descarte só é permitido quando todas
 * as operações pertencem a um único espaço confirmadamente revogado.
 */
export type SpaceClassification =
  | { kind: 'single'; spaceId: string }
  | { kind: 'multiple'; spaceIds: string[] }
  | { kind: 'unknown'; reason: 'missing' | 'conflict' }
  | { kind: 'empty' }

export type EntrySpaceSource =
  | 'opData'
  | 'previousValues'
  | 'conflict'
  | 'missing'

export type TransactionDecision =
  | { action: 'discard'; spaceId: string }
  | { action: 'send'; spaceId: string }
  | { action: 'halt'; reason: 'mixed' | 'unknown' | 'empty'; spaceIds: string[] }

/**
 * Valores de `space_id` disponíveis na operação.
 *
 * Um PUT traz `space_id` em `opData`. Um PATCH pode trazer apenas as colunas
 * alteradas. Um DELETE não traz `opData`; por isso a tabela usa
 * `trackPrevious: { columns: ['space_id'] }`.
 */
function entrySpaceValues(entry: CrudEntry): string[] {
  const opData: Record<string, unknown> | undefined = entry.opData
  const previousValues: Record<string, unknown> | undefined =
    entry.previousValues

  const values: string[] = []
  const fromOpData = opData?.['space_id']
  const fromPrevious = previousValues?.['space_id']

  if (typeof fromOpData === 'string' && fromOpData.length > 0) {
    values.push(fromOpData)
  }

  if (typeof fromPrevious === 'string' && fromPrevious.length > 0) {
    values.push(fromPrevious)
  }

  return values
}

export function entrySpaceSource(entry: CrudEntry): EntrySpaceSource {
  const values = entrySpaceValues(entry)

  if (values.length === 0) {
    return 'missing'
  }

  if (new Set(values).size > 1) {
    return 'conflict'
  }

  const opData: Record<string, unknown> | undefined = entry.opData
  return typeof opData?.['space_id'] === 'string' ? 'opData' : 'previousValues'
}

export function classifyTransaction(
  crud: readonly CrudEntry[],
): SpaceClassification {
  if (crud.length === 0) {
    return { kind: 'empty' }
  }

  const spaces = new Set<string>()

  for (const entry of crud) {
    const values = entrySpaceValues(entry)

    if (values.length === 0) {
      return { kind: 'unknown', reason: 'missing' }
    }

    if (new Set(values).size > 1) {
      return { kind: 'unknown', reason: 'conflict' }
    }

    for (const value of values) {
      spaces.add(value)
    }
  }

  const spaceIds = [...spaces]

  if (spaceIds.length === 0) {
    return { kind: 'unknown', reason: 'missing' }
  }

  if (spaceIds.length > 1) {
    return { kind: 'multiple', spaceIds }
  }

  return { kind: 'single', spaceId: spaceIds[0]! }
}

export function decideForTransaction(
  crud: readonly CrudEntry[],
  revokedSpaceIds: ReadonlySet<string>,
): TransactionDecision {
  const classification = classifyTransaction(crud)

  switch (classification.kind) {
    case 'single':
      return revokedSpaceIds.has(classification.spaceId)
        ? { action: 'discard', spaceId: classification.spaceId }
        : { action: 'send', spaceId: classification.spaceId }
    case 'multiple':
      return {
        action: 'halt',
        reason: 'mixed',
        spaceIds: classification.spaceIds,
      }
    case 'unknown':
      return { action: 'halt', reason: 'unknown', spaceIds: [] }
    case 'empty':
      return { action: 'halt', reason: 'empty', spaceIds: [] }
  }
}
