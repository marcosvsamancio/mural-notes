import { UpdateType } from '@powersync/web'
import type { CrudEntry } from '@powersync/web'
import { describe, expect, it } from 'vitest'
import { SimulatedTransientError, SimulatedUploadBackend } from './mock-backend'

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

describe('SimulatedUploadBackend', () => {
  it('aplica PUT duas vezes sem duplicar a linha', () => {
    const backend = new SimulatedUploadBackend()
    const put = entry({ opData: { space_id: 'espaco-b', title: 'B1' } })

    expect(backend.apply([put])).toEqual({ status: 'applied', applied: 1 })
    expect(backend.apply([put])).toEqual({ status: 'applied', applied: 1 })
    expect(backend.size).toBe(1)
    expect(backend.get('card-1')?.title).toBe('B1')
  })

  it('aplica PATCH em linha existente', () => {
    const backend = new SimulatedUploadBackend()
    backend.apply([entry({ opData: { space_id: 'espaco-b', title: 'B1' } })])
    backend.apply([
      entry({
        op: UpdateType.PATCH,
        opData: { title: 'B1 editado' },
        previousValues: { space_id: 'espaco-b' },
      }),
    ])

    expect(backend.get('card-1')?.title).toBe('B1 editado')
  })

  it('aplica DELETE e aceita repetição', () => {
    const backend = new SimulatedUploadBackend()
    backend.apply([entry({ opData: { space_id: 'espaco-b', title: 'B1' } })])

    const deletion = entry({
      op: UpdateType.DELETE,
      previousValues: { space_id: 'espaco-b' },
    })

    expect(backend.apply([deletion])).toEqual({ status: 'applied', applied: 1 })
    expect(backend.apply([deletion])).toEqual({ status: 'applied', applied: 1 })
    expect(backend.size).toBe(0)
  })

  it('recusa PUT e PATCH depois de exclusão definitiva', () => {
    const backend = new SimulatedUploadBackend()
    const put = entry({ opData: { space_id: 'espaco-b', title: 'B1' } })
    backend.apply([put])
    backend.deletePermanently('card-1')

    const putReplay = backend.apply([put])
    expect(putReplay.status).toBe('rejected')
    if (putReplay.status === 'rejected') {
      expect(putReplay.code).toBe('tombstoned')
    }

    const patchReplay = backend.apply([
      entry({
        op: UpdateType.PATCH,
        opData: { title: 'tentativa' },
        previousValues: { space_id: 'espaco-b' },
      }),
    ])
    expect(patchReplay.status).toBe('rejected')
    if (patchReplay.status === 'rejected') {
      expect(patchReplay.code).toBe('tombstoned')
    }

    expect(backend.get('card-1')).toBeNull()
  })

  it('recusa operação de espaço revogado', () => {
    const backend = new SimulatedUploadBackend({
      revokedSpaces: new Set(['espaco-a']),
    })

    const result = backend.apply([
      entry({ opData: { space_id: 'espaco-a', title: 'A1' } }),
    ])

    expect(result.status).toBe('rejected')
    if (result.status === 'rejected') {
      expect(result.code).toBe('permission_denied')
    }
    expect(backend.size).toBe(0)
  })

  it('não aplica parcialmente uma transação com uma operação recusada', () => {
    const backend = new SimulatedUploadBackend({
      revokedSpaces: new Set(['espaco-a']),
    })

    const result = backend.apply([
      entry({ id: 'permitido', opData: { space_id: 'espaco-b', title: 'B1' } }),
      entry({ id: 'revogado', opData: { space_id: 'espaco-a', title: 'A1' } }),
    ])

    expect(result.status).toBe('rejected')
    expect(backend.size).toBe(0)
  })

  it('recusa operação sem espaço identificável', () => {
    const backend = new SimulatedUploadBackend()
    const result = backend.apply([
      entry({ op: UpdateType.PATCH, opData: { title: 'sem espaço' } }),
    ])

    expect(result.status).toBe('rejected')
    if (result.status === 'rejected') {
      expect(result.code).toBe('invalid_space')
    }
  })

  it('lança erro transitório e permite nova tentativa', () => {
    const backend = new SimulatedUploadBackend()
    const put = entry({ opData: { space_id: 'espaco-b', title: 'B1' } })

    backend.failNextApply()
    expect(() => backend.apply([put])).toThrow(SimulatedTransientError)
    expect(backend.size).toBe(0)

    expect(backend.apply([put])).toEqual({ status: 'applied', applied: 1 })
    expect(backend.size).toBe(1)
  })

  it('recusa operações depois de revogar um espaço no servidor simulado', () => {
    const backend = new SimulatedUploadBackend()
    const put = entry({ opData: { space_id: 'espaco-a', title: 'A1' } })

    expect(backend.apply([put]).status).toBe('applied')
    backend.revokeSpace('espaco-a')

    const result = backend.apply([
      entry({
        op: UpdateType.PATCH,
        opData: { title: 'A1 editado' },
        previousValues: { space_id: 'espaco-a' },
      }),
    ])

    expect(result.status).toBe('rejected')
    if (result.status === 'rejected') {
      expect(result.code).toBe('permission_denied')
    }
  })
})
