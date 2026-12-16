import { UpdateType } from '@powersync/web'
import type { CrudEntry } from '@powersync/web'
import { describe, expect, it } from 'vitest'
import {
  classifyTransaction,
  decideForTransaction,
  entrySpaceSource,
} from './classification'

type EntryInput = {
  id?: string
  op?: UpdateType
  opData?: Record<string, unknown>
  previousValues?: Record<string, unknown>
}

function entry(input: EntryInput = {}): CrudEntry {
  return {
    clientId: 1,
    id: input.id ?? 'card-1',
    op: input.op ?? UpdateType.PUT,
    table: 'cards',
    ...(input.opData ? { opData: input.opData } : {}),
    ...(input.previousValues
      ? { previousValues: input.previousValues }
      : {}),
    toJSON: () => ({}),
    equals: () => false,
    toComparisonArray: () => [],
  }
}

describe('classifyTransaction', () => {
  it('identifica um PUT pelo opData', () => {
    expect(
      classifyTransaction([entry({ opData: { space_id: 'espaco-a' } })]),
    ).toEqual({ kind: 'single', spaceId: 'espaco-a' })
  })

  it('identifica um PATCH sem space_id no opData por previousValues', () => {
    expect(
      classifyTransaction([
        entry({
          op: UpdateType.PATCH,
          opData: { title: 'novo título' },
          previousValues: { space_id: 'espaco-a' },
        }),
      ]),
    ).toEqual({ kind: 'single', spaceId: 'espaco-a' })
  })

  it('identifica um DELETE, que não possui opData, por previousValues', () => {
    expect(
      classifyTransaction([
        entry({
          op: UpdateType.DELETE,
          previousValues: { space_id: 'espaco-b' },
        }),
      ]),
    ).toEqual({ kind: 'single', spaceId: 'espaco-b' })
  })

  it('classifica operações de espaços diferentes como múltiplas', () => {
    const result = classifyTransaction([
      entry({ id: 'a', opData: { space_id: 'espaco-a' } }),
      entry({ id: 'b', opData: { space_id: 'espaco-b' } }),
    ])

    expect(result.kind).toBe('multiple')
    if (result.kind === 'multiple') {
      expect(result.spaceIds.sort()).toEqual(['espaco-a', 'espaco-b'])
    }
  })

  it('trata space_id ausente como desconhecido', () => {
    expect(
      classifyTransaction([
        entry({ op: UpdateType.PATCH, opData: { title: 'sem espaço' } }),
      ]),
    ).toEqual({ kind: 'unknown', reason: 'missing' })
  })

  it('trata conflito entre opData e previousValues como desconhecido', () => {
    expect(
      classifyTransaction([
        entry({
          op: UpdateType.PATCH,
          opData: { space_id: 'espaco-a' },
          previousValues: { space_id: 'espaco-b' },
        }),
      ]),
    ).toEqual({ kind: 'unknown', reason: 'conflict' })
  })

  it('trata transação vazia como vazia', () => {
    expect(classifyTransaction([])).toEqual({ kind: 'empty' })
  })
})

describe('decideForTransaction', () => {
  const revoked = new Set(['espaco-a'])

  it('descarta uma transação de espaço revogado', () => {
    expect(
      decideForTransaction(
        [entry({ opData: { space_id: 'espaco-a' } })],
        revoked,
      ),
    ).toEqual({ action: 'discard', spaceId: 'espaco-a' })
  })

  it('envia uma transação de espaço autorizado', () => {
    expect(
      decideForTransaction(
        [entry({ opData: { space_id: 'espaco-b' } })],
        revoked,
      ),
    ).toEqual({ action: 'send', spaceId: 'espaco-b' })
  })

  it('interrompe transação mista mesmo com um dos espaços revogado', () => {
    const decision = decideForTransaction(
      [
        entry({ id: 'a', opData: { space_id: 'espaco-a' } }),
        entry({ id: 'b', opData: { space_id: 'espaco-b' } }),
      ],
      revoked,
    )

    expect(decision.action).toBe('halt')
    if (decision.action === 'halt') {
      expect(decision.reason).toBe('mixed')
    }
  })

  it('interrompe transação com espaço desconhecido', () => {
    const decision = decideForTransaction(
      [entry({ op: UpdateType.PATCH, opData: { title: 'sem espaço' } })],
      revoked,
    )

    expect(decision.action).toBe('halt')
    if (decision.action === 'halt') {
      expect(decision.reason).toBe('unknown')
    }
  })
})

describe('entrySpaceSource', () => {
  it('indica previousValues quando o PATCH não traz space_id', () => {
    expect(
      entrySpaceSource(
        entry({
          op: UpdateType.PATCH,
          opData: { title: 'título' },
          previousValues: { space_id: 'espaco-a' },
        }),
      ),
    ).toBe('previousValues')
  })

  it('indica opData quando o PUT traz space_id', () => {
    expect(
      entrySpaceSource(entry({ opData: { space_id: 'espaco-a' } })),
    ).toBe('opData')
  })
})
