import { describe, expect, it, vi } from 'vitest'
import { UpdateType, type CrudTransaction } from '@powersync/web'
import { deriveOperationId } from './operationIdentity'
import {
  TransactionNotProcessableError,
  TransientUploadError,
  isBackendDefinitiveOutcome,
  processCrudTransaction,
  resolveSpaceIdFromCrudEntry,
  toProcessableCrudTransaction,
  type BackendDefinitiveOutcome,
  type CrudEntryInput,
  type CrudTransactionInput,
  type PermanentRejectionRecord,
  type UploadTransactionHandler,
  type UploadTransactionRequest,
} from './uploaderContract'

const SPACE_A = 'espaco-a'
const SPACE_B = 'espaco-b'

const CONTEXT = { userId: 'user-1', powersyncClientId: 'client-x' }

function entry(overrides: Partial<CrudEntryInput> = {}): CrudEntryInput {
  return {
    clientId: 1,
    id: 'card-1',
    op: UpdateType.PUT,
    table: 'cards',
    opData: { space_id: SPACE_A, title: 'Cartão' },
    ...overrides,
  }
}

interface Harness {
  transaction: CrudTransactionInput
  events: string[]
  completeCalls: () => number
}

function makeTransaction(
  entries: readonly CrudEntryInput[],
  events: string[] = [],
): Harness {
  let completes = 0
  const transaction: CrudTransactionInput = {
    entries,
    transactionId: 42,
    complete: async () => {
      completes += 1
      events.push('complete')
    },
  }
  return { transaction, events, completeCalls: () => completes }
}

function expectedOperationId(entries: readonly CrudEntryInput[]): string {
  return deriveOperationId({
    ...CONTEXT,
    crudClientIds: entries.map((item) => item.clientId),
  })
}

function acceptingHandler(
  events: string[],
  captured?: { request?: UploadTransactionRequest },
): UploadTransactionHandler {
  return async (request) => {
    events.push('handler')
    if (captured) captured.request = request
    return { kind: 'accepted', operationId: request.operationId }
  }
}

describe('processCrudTransaction — confirmação somente após resposta definitiva', () => {
  it('sucesso definitivo permite complete(), uma vez, depois do handler', async () => {
    const events: string[] = []
    const captured: { request?: UploadTransactionRequest } = {}
    const entries = [
      entry(),
      entry({ clientId: 2, id: 'card-2', opData: { space_id: SPACE_A } }),
    ]
    const { transaction } = makeTransaction(entries, events)

    const result = await processCrudTransaction(
      transaction,
      acceptingHandler(events, captured),
      { identityContext: CONTEXT },
    )

    expect(events).toEqual(['handler', 'complete'])
    expect(result).toEqual({
      status: 'accepted',
      operationId: expectedOperationId(entries),
      spaceId: SPACE_A,
      entryCount: 2,
      completed: true,
    })
    expect(captured.request?.operationId).toBe(expectedOperationId(entries))
    expect(captured.request?.spaceId).toBe(SPACE_A)
    expect(captured.request?.transactionId).toBe(42)
  })

  it('aceitação como já processada (alreadyProcessed) também confirma', async () => {
    const events: string[] = []
    const entries = [entry()]
    const { transaction } = makeTransaction(entries, events)
    const handler: UploadTransactionHandler = async (request) => {
      events.push('handler')
      return {
        kind: 'accepted',
        operationId: request.operationId,
        alreadyProcessed: true,
      }
    }

    const result = await processCrudTransaction(transaction, handler, {
      identityContext: CONTEXT,
    })

    expect(events).toEqual(['handler', 'complete'])
    expect(result.status).toBe('accepted')
  })

  it('rejeição permanente permite complete() DEPOIS de registrar, sem virar sucesso', async () => {
    const events: string[] = []
    const records: PermanentRejectionRecord[] = []
    const entries = [entry()]
    const { transaction } = makeTransaction(entries, events)
    const handler: UploadTransactionHandler = async (request) => {
      events.push('handler')
      return {
        kind: 'permanent-rejection',
        operationId: request.operationId,
        code: 'NOT_MEMBER',
        message: 'sem associação vigente',
      }
    }

    const result = await processCrudTransaction(transaction, handler, {
      identityContext: CONTEXT,
      onPermanentRejection: (record) => {
        events.push('record-rejection')
        records.push(record)
      },
    })

    expect(events).toEqual(['handler', 'record-rejection', 'complete'])
    expect(result).toEqual({
      status: 'permanent-rejection',
      operationId: expectedOperationId(entries),
      spaceId: SPACE_A,
      code: 'NOT_MEMBER',
      entryCount: 1,
      completed: true,
    })
    expect(result.status).not.toBe('accepted')
    expect(records).toEqual([
      {
        operationId: expectedOperationId(entries),
        spaceId: SPACE_A,
        code: 'NOT_MEMBER',
        message: 'sem associação vigente',
        entryCount: 1,
        crudClientIds: [1],
        transactionId: 42,
      },
    ])
  })

  it('rejeição permanente SEM recorder NÃO confirma e preserva a transação na fila', async () => {
    const events: string[] = []
    const { transaction, completeCalls } = makeTransaction([entry()], events)
    const handler: UploadTransactionHandler = async (request) => {
      events.push('handler')
      return {
        kind: 'permanent-rejection',
        operationId: request.operationId,
        code: 'ENTITY_DELETED',
      }
    }

    await expect(
      processCrudTransaction(transaction, handler, {
        identityContext: CONTEXT,
        // nenhum onPermanentRejection: sem registro explícito não há complete()
      }),
    ).rejects.toBeInstanceOf(TransientUploadError)
    expect(events).toEqual(['handler'])
    expect(completeCalls()).toBe(0)
  })

  it('falha transitória (exceção TransientUploadError) NÃO permite complete()', async () => {
    const events: string[] = []
    const { transaction, completeCalls } = makeTransaction([entry()], events)
    const handler: UploadTransactionHandler = async () => {
      events.push('handler')
      throw new TransientUploadError('timeout de rede')
    }

    await expect(
      processCrudTransaction(transaction, handler, { identityContext: CONTEXT }),
    ).rejects.toBeInstanceOf(TransientUploadError)
    expect(events).toEqual(['handler'])
    expect(completeCalls()).toBe(0)
  })

  it('exceção genérica do handler vira falha transitória e NÃO confirma', async () => {
    const events: string[] = []
    const { transaction, completeCalls } = makeTransaction([entry()], events)
    const handler: UploadTransactionHandler = async () => {
      events.push('handler')
      throw new Error('backend indisponível (503)')
    }

    await expect(
      processCrudTransaction(transaction, handler, { identityContext: CONTEXT }),
    ).rejects.toBeInstanceOf(TransientUploadError)
    expect(events).toEqual(['handler'])
    expect(completeCalls()).toBe(0)
  })

  it.each([
    ['null', null],
    ['string solta', 'ok'],
    ['objeto vazio', {}],
    ['kind desconhecido', { kind: 'maybe', operationId: 'x' }],
    ['accepted sem operationId', { kind: 'accepted' }],
    ['accepted com operationId em branco', { kind: 'accepted', operationId: ' ' }],
    [
      'rejeição sem code',
      { kind: 'permanent-rejection', operationId: 'qualquer' },
    ],
    [
      'rejeição com code vazio',
      { kind: 'permanent-rejection', operationId: 'qualquer', code: '' },
    ],
  ])('resposta malformada (%s) NÃO permite complete()', async (_label, body) => {
    const events: string[] = []
    const { transaction, completeCalls } = makeTransaction([entry()], events)
    const handler = (async () => {
      events.push('handler')
      return body
    }) as unknown as UploadTransactionHandler

    await expect(
      processCrudTransaction(transaction, handler, { identityContext: CONTEXT }),
    ).rejects.toBeInstanceOf(TransientUploadError)
    expect(events).toEqual(['handler'])
    expect(completeCalls()).toBe(0)
  })

  it('resposta para outra operação (operationId divergente) NÃO confirma', async () => {
    const events: string[] = []
    const { transaction, completeCalls } = makeTransaction([entry()], events)
    const handler: UploadTransactionHandler = async () => {
      events.push('handler')
      return { kind: 'accepted', operationId: 'outra-operação' }
    }

    await expect(
      processCrudTransaction(transaction, handler, { identityContext: CONTEXT }),
    ).rejects.toBeInstanceOf(TransientUploadError)
    expect(completeCalls()).toBe(0)
  })

  it('se o registro da rejeição permanente falhar, não confirma (será retentado)', async () => {
    const events: string[] = []
    const { transaction, completeCalls } = makeTransaction([entry()], events)
    const handler: UploadTransactionHandler = async (request) => {
      events.push('handler')
      return {
        kind: 'permanent-rejection',
        operationId: request.operationId,
        code: 'NOT_MEMBER',
      }
    }

    await expect(
      processCrudTransaction(transaction, handler, {
        identityContext: CONTEXT,
        onPermanentRejection: () => {
          events.push('record-rejection')
          throw new Error('disco local falhou')
        },
      }),
    ).rejects.toBeInstanceOf(TransientUploadError)
    expect(events).toEqual(['handler', 'record-rejection'])
    expect(completeCalls()).toBe(0)
  })

  it('complete() é chamado no máximo uma vez, mesmo quando ele próprio lança', async () => {
    const events: string[] = []
    let completes = 0
    const transaction: CrudTransactionInput = {
      entries: [entry()],
      transactionId: 1,
      complete: async () => {
        completes += 1
        events.push('complete')
        throw new Error('falha ao concluir')
      },
    }

    await expect(
      processCrudTransaction(transaction, acceptingHandler(events), {
        identityContext: CONTEXT,
      }),
    ).rejects.toBeInstanceOf(TransientUploadError)
    expect(events).toEqual(['handler', 'complete'])
    expect(completes).toBe(1)
  })
})

describe('processCrudTransaction — espaço único, ordem e pré-condições', () => {
  it('transação com espaços diferentes é rejeitada ANTES do handler e do complete', async () => {
    const events: string[] = []
    const handler = vi.fn(acceptingHandler(events))
    const entries = [
      entry(),
      entry({ clientId: 2, id: 'card-2', opData: { space_id: SPACE_B } }),
    ]
    const { transaction, completeCalls } = makeTransaction(entries, events)

    const error = await processCrudTransaction(transaction, handler, {
      identityContext: CONTEXT,
    }).catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(TransactionNotProcessableError)
    expect((error as TransactionNotProcessableError).reason).toBe('multiple-spaces')
    expect((error as TransactionNotProcessableError).spaceIds).toEqual([
      SPACE_A,
      SPACE_B,
    ])
    expect(handler).not.toHaveBeenCalled()
    expect(events).toEqual([])
    expect(completeCalls()).toBe(0)
  })

  it('espaço indeterminado em qualquer entrada aborta antes de enviar/confirmar', async () => {
    const events: string[] = []
    const handler = vi.fn(acceptingHandler(events))
    // PATCH sem space_id e sem previousValues: o resolver padrão não inventa.
    const entries = [
      entry(),
      entry({ clientId: 2, id: 'card-2', op: UpdateType.PATCH, opData: { title: 'novo' } }),
    ]
    const { transaction, completeCalls } = makeTransaction(entries, events)

    const error = await processCrudTransaction(transaction, handler, {
      identityContext: CONTEXT,
    }).catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(TransactionNotProcessableError)
    expect((error as TransactionNotProcessableError).reason).toBe('undetermined-space')
    expect((error as TransactionNotProcessableError).entryIndex).toBe(1)
    expect(handler).not.toHaveBeenCalled()
    expect(completeCalls()).toBe(0)
  })

  it.each(['UPDATE', 'put', '', 'INSERT'])(
    'op inválido (%j) é rejeitado antes do resolver, do handler e do complete',
    async (op) => {
      const events: string[] = []
      const handler = vi.fn(acceptingHandler(events))
      const resolveEntrySpace = vi.fn(() => SPACE_A)
      const invalid = entry({ op: op as CrudEntryInput['op'] })
      const { transaction, completeCalls } = makeTransaction([invalid], events)

      const error = await processCrudTransaction(transaction, handler, {
        identityContext: CONTEXT,
        resolveEntrySpace,
      }).catch((caught: unknown) => caught)

      expect(error).toBeInstanceOf(TransactionNotProcessableError)
      expect((error as TransactionNotProcessableError).reason).toBe('invalid-entry')
      expect(resolveEntrySpace).not.toHaveBeenCalled()
      expect(handler).not.toHaveBeenCalled()
      expect(events).toEqual([])
      expect(completeCalls()).toBe(0)
    },
  )

  it('op ausente/não string é rejeitado antes de qualquer resolução', async () => {
    const events: string[] = []
    const handler = vi.fn(acceptingHandler(events))
    const resolveEntrySpace = vi.fn(() => SPACE_A)
    const invalid = entry({ op: 3 as unknown as CrudEntryInput['op'] })
    const { transaction, completeCalls } = makeTransaction([invalid], events)

    await expect(
      processCrudTransaction(transaction, handler, {
        identityContext: CONTEXT,
        resolveEntrySpace,
      }),
    ).rejects.toMatchObject({ reason: 'invalid-entry' })
    expect(resolveEntrySpace).not.toHaveBeenCalled()
    expect(handler).not.toHaveBeenCalled()
    expect(completeCalls()).toBe(0)
  })

  it('transação vazia é rejeitada antes do handler e do complete', async () => {
    const events: string[] = []
    const handler = vi.fn(acceptingHandler(events))
    const { transaction, completeCalls } = makeTransaction([], events)

    await expect(
      processCrudTransaction(transaction, handler, { identityContext: CONTEXT }),
    ).rejects.toMatchObject({ reason: 'empty-transaction' })
    expect(handler).not.toHaveBeenCalled()
    expect(completeCalls()).toBe(0)
  })

  it('identidade inválida (clientId 0) é rejeitada antes do handler e do complete', async () => {
    const events: string[] = []
    const handler = vi.fn(acceptingHandler(events))
    const { transaction, completeCalls } = makeTransaction(
      [entry({ clientId: 0 })],
      events,
    )

    await expect(
      processCrudTransaction(transaction, handler, { identityContext: CONTEXT }),
    ).rejects.toMatchObject({ reason: 'invalid-identity' })
    expect(handler).not.toHaveBeenCalled()
    expect(completeCalls()).toBe(0)
  })

  it('complete ausente é rejeitado antes do handler', async () => {
    const handler = vi.fn(acceptingHandler([]))
    const transaction = { entries: [entry()] } as unknown as CrudTransactionInput

    await expect(
      processCrudTransaction(transaction, handler, { identityContext: CONTEXT }),
    ).rejects.toMatchObject({ reason: 'invalid-transaction' })
    expect(handler).not.toHaveBeenCalled()
  })

  it('a ordem das operações é preservada no handler e na identidade', async () => {
    const events: string[] = []
    const captured: { request?: UploadTransactionRequest } = {}
    // Ordem não crescente de propósito: nada pode ser reordenado.
    const entries = [
      entry({ clientId: 9, id: 'card-9' }),
      entry({ clientId: 3, id: 'card-3', op: UpdateType.PATCH, opData: undefined, previousValues: { space_id: SPACE_A } }),
      entry({ clientId: 7, id: 'card-7', op: UpdateType.DELETE, opData: undefined, previousValues: { space_id: SPACE_A } }),
    ]
    const { transaction } = makeTransaction(entries, events)

    await processCrudTransaction(transaction, acceptingHandler(events, captured), {
      identityContext: CONTEXT,
    })

    expect(captured.request?.entries.map((item) => item.clientId)).toEqual([9, 3, 7])
    expect(captured.request?.entries.map((item) => item.id)).toEqual([
      'card-9',
      'card-3',
      'card-7',
    ])
    expect(captured.request?.identity.crudClientIds).toEqual([9, 3, 7])
    expect(captured.request?.operationId).toBe(expectedOperationId(entries))
    expect(
      captured.request?.operationId,
    ).not.toBe(expectedOperationId([...entries].reverse()))
  })

  it('transactionId não participa da identidade: metadados diferentes, mesmo operation_id', async () => {
    const requests: UploadTransactionRequest[] = []
    const handler: UploadTransactionHandler = async (request) => {
      requests.push(request)
      return { kind: 'accepted', operationId: request.operationId }
    }
    const entries = [entry()]

    const first = makeTransaction(entries, [])
    first.transaction.transactionId = 111
    const second = makeTransaction(entries, [])
    second.transaction.transactionId = null

    await processCrudTransaction(first.transaction, handler, {
      identityContext: CONTEXT,
    })
    await processCrudTransaction(second.transaction, handler, {
      identityContext: CONTEXT,
    })

    expect(requests).toHaveLength(2)
    expect(requests[0]?.operationId).toBe(requests[1]?.operationId)
    expect(requests[0]?.transactionId).toBe(111)
    expect(requests[1]?.transactionId).toBeNull()
  })

  it('resolver injetado pode fechar a lacuna de PATCH/DELETE consultando outra fonte', async () => {
    const events: string[] = []
    const captured: { request?: UploadTransactionRequest } = {}
    const entries = [
      entry({ clientId: 5, id: 'card-5', op: UpdateType.DELETE, opData: undefined }),
    ]
    const { transaction } = makeTransaction(entries, events)

    const result = await processCrudTransaction(
      transaction,
      acceptingHandler(events, captured),
      {
        identityContext: CONTEXT,
        // Futuro: lookup do cartão no banco local. Aqui, mapa em memória.
        resolveEntrySpace: (item) =>
          item.id === 'card-5' ? SPACE_A : null,
      },
    )

    expect(result.spaceId).toBe(SPACE_A)
    expect(captured.request?.spaceId).toBe(SPACE_A)
    expect(events).toEqual(['handler', 'complete'])
  })

  it('resolver que lança aborta sem handler e sem complete', async () => {
    const events: string[] = []
    const handler = vi.fn(acceptingHandler(events))
    const { transaction, completeCalls } = makeTransaction([entry()], events)

    await expect(
      processCrudTransaction(transaction, handler, {
        identityContext: CONTEXT,
        resolveEntrySpace: () => {
          throw new Error('consulta local falhou')
        },
      }),
    ).rejects.toMatchObject({ reason: 'undetermined-space' })
    expect(handler).not.toHaveBeenCalled()
    expect(completeCalls()).toBe(0)
  })

  it('handler recebe a transação inteira em UMA chamada (sem divisão parcial)', async () => {
    const handler = vi.fn(acceptingHandler([]))
    const entries = [
      entry(),
      entry({ clientId: 2, id: 'card-2' }),
      entry({ clientId: 3, id: 'card-3' }),
    ]
    const { transaction } = makeTransaction(entries, [])

    await processCrudTransaction(transaction, handler, {
      identityContext: CONTEXT,
    })

    expect(handler).toHaveBeenCalledTimes(1)
    expect(handler.mock.calls[0]?.[0].entries).toHaveLength(3)
  })
})

describe('snapshot imutável das entradas', () => {
  function nestedEntry() {
    return entry({
      clientId: 11,
      opData: {
        space_id: SPACE_A,
        title: 'original',
        nested: { tags: ['a', 'b'], flags: { pinned: false } },
      },
      previousValues: { space_id: SPACE_A, nested: { count: 1 } },
    })
  }

  it('handler recebe cópia profunda congelada: mutar objeto e aninhados não altera snapshot nem originais', async () => {
    const events: string[] = []
    const original = nestedEntry()
    const { transaction } = makeTransaction([original], events)
    let snapshotEntry: CrudEntryInput | undefined
    let mutationError: unknown = null

    const handler: UploadTransactionHandler = async (request) => {
      events.push('handler')
      snapshotEntry = request.entries[0]
      try {
        const mutable = request.entries[0] as unknown as Record<string, unknown>
        const mutableOpData = mutable.opData as Record<string, unknown>
        const mutableNested = mutableOpData.nested as {
          tags: string[]
          flags: Record<string, unknown>
        }
        mutable.clientId = 999
        mutableOpData.title = 'adulterado'
        mutableNested.tags[0] = 'adulterado'
        mutableNested.tags.push('extra')
        mutableNested.flags.pinned = true
        ;(mutable.previousValues as Record<string, unknown>).nested = {}
      } catch (error) {
        mutationError = error
      }
      return { kind: 'accepted', operationId: request.operationId }
    }

    await processCrudTransaction(transaction, handler, {
      identityContext: CONTEXT,
    })

    // Em modo estrito (ESM), escrever em objeto congelado lança TypeError.
    expect(mutationError).toBeInstanceOf(TypeError)
    expect(Object.isFrozen(snapshotEntry)).toBe(true)
    expect(Object.isFrozen(snapshotEntry?.opData)).toBe(true)
    expect(
      Object.isFrozen(
        (snapshotEntry?.opData as Record<string, unknown>).nested,
      ),
    ).toBe(true)
    expect(
      Object.isFrozen(
        (
          (snapshotEntry?.opData as Record<string, unknown>)
            .nested as Record<string, unknown>
        ).tags,
      ),
    ).toBe(true)
    expect(Object.isFrozen(snapshotEntry?.previousValues)).toBe(true)
    expect(snapshotEntry?.clientId).toBe(11)
    expect(snapshotEntry?.opData).toEqual({
      space_id: SPACE_A,
      title: 'original',
      nested: { tags: ['a', 'b'], flags: { pinned: false } },
    })
    expect(snapshotEntry?.previousValues).toEqual({
      space_id: SPACE_A,
      nested: { count: 1 },
    })
    // Originais intactos e sem identidade de referência com o snapshot.
    expect(original.clientId).toBe(11)
    expect(original.opData?.title).toBe('original')
    expect(snapshotEntry).not.toBe(original)
    expect(snapshotEntry?.opData).not.toBe(original.opData)
  })

  it('mutar os objetos ORIGINAIS durante o handler não altera o conteúdo já entregue', async () => {
    const events: string[] = []
    const original = nestedEntry()
    const { transaction } = makeTransaction([original], events)
    let snapshotEntry: CrudEntryInput | undefined

    const handler: UploadTransactionHandler = async (request) => {
      events.push('handler')
      snapshotEntry = request.entries[0]
      // O chamador/fila muda a entrada original DEPOIS do snapshot.
      ;(original.opData as Record<string, unknown>).title = 'mudou depois'
      ;(
        (original.opData as Record<string, unknown>)
          .nested as { tags: string[] }
      ).tags.push('tarde')
      return { kind: 'accepted', operationId: request.operationId }
    }

    await processCrudTransaction(transaction, handler, {
      identityContext: CONTEXT,
    })

    expect(snapshotEntry?.opData?.title).toBe('original')
    expect(
      (snapshotEntry?.opData?.nested as { tags: string[] }).tags,
    ).toEqual(['a', 'b'])
  })

  it('resolver também recebe o snapshot congelado, nunca o objeto original', async () => {
    const original = nestedEntry()
    const { transaction } = makeTransaction([original], [])
    const seenByResolver: CrudEntryInput[] = []

    await processCrudTransaction(transaction, acceptingHandler([]), {
      identityContext: CONTEXT,
      resolveEntrySpace: (item) => {
        seenByResolver.push(item)
        return SPACE_A
      },
    })

    expect(seenByResolver).toHaveLength(1)
    expect(seenByResolver[0]).not.toBe(original)
    expect(Object.isFrozen(seenByResolver[0])).toBe(true)
    expect(Object.isFrozen(seenByResolver[0]?.opData)).toBe(true)
  })

  it.each([
    ['Date', { space_id: SPACE_A, quando: new Date(0) }],
    ['função', { space_id: SPACE_A, fn: () => 1 }],
    ['undefined aninhado', { space_id: SPACE_A, vazio: undefined }],
    ['Map', { space_id: SPACE_A, mapa: new Map() }],
    ['symbol', { space_id: SPACE_A, simbolo: Symbol('s') }],
  ])('valor não copiável (%s) rejeita a transação antes do handler', async (_label, opData) => {
    const events: string[] = []
    const handler = vi.fn(acceptingHandler(events))
    const resolveEntrySpace = vi.fn(() => SPACE_A)
    const bad = entry({
      opData: opData as Record<string, unknown>,
    })
    const { transaction, completeCalls } = makeTransaction([bad], events)

    const error = await processCrudTransaction(transaction, handler, {
      identityContext: CONTEXT,
      resolveEntrySpace,
    }).catch((caught: unknown) => caught)

    expect(error).toBeInstanceOf(TransactionNotProcessableError)
    expect((error as TransactionNotProcessableError).reason).toBe(
      'unsnapshotable-entry',
    )
    expect(handler).not.toHaveBeenCalled()
    expect(resolveEntrySpace).not.toHaveBeenCalled()
    expect(completeCalls()).toBe(0)
  })

  it('ciclo em opData rejeita a transação antes do handler', async () => {
    const events: string[] = []
    const handler = vi.fn(acceptingHandler(events))
    const cyclic: Record<string, unknown> = { space_id: SPACE_A }
    cyclic.self = cyclic
    const { transaction, completeCalls } = makeTransaction(
      [entry({ opData: cyclic })],
      events,
    )

    await expect(
      processCrudTransaction(transaction, handler, {
        identityContext: CONTEXT,
      }),
    ).rejects.toMatchObject({ reason: 'unsnapshotable-entry' })
    expect(handler).not.toHaveBeenCalled()
    expect(completeCalls()).toBe(0)
  })

  it('valores primitivos e estruturas simples são preservados sem serialização', async () => {
    const captured: { request?: UploadTransactionRequest } = {}
    const original = entry({
      clientId: 21,
      opData: {
        space_id: SPACE_A,
        texto: 'olá',
        inteiro: 42,
        quebrado: Number.NaN,
        infinito: Number.POSITIVE_INFINITY,
        nulo: null,
        logico: true,
        lista: [1, 'dois', null, { dentro: [false] }],
      },
    })
    const { transaction } = makeTransaction([original], [])

    await processCrudTransaction(transaction, acceptingHandler([], captured), {
      identityContext: CONTEXT,
    })

    const delivered = captured.request?.entries[0]?.opData as Record<
      string,
      unknown
    >
    expect(delivered.texto).toBe('olá')
    expect(delivered.inteiro).toBe(42)
    // JSON.stringify converteria NaN/Infinity em null; a cópia não altera.
    expect(Number.isNaN(delivered.quebrado)).toBe(true)
    expect(delivered.infinito).toBe(Number.POSITIVE_INFINITY)
    expect(delivered.nulo).toBeNull()
    expect(delivered.lista).toEqual([1, 'dois', null, { dentro: [false] }])
    expect(delivered.lista).not.toBe(original.opData?.lista)
  })
})

describe('resolveSpaceIdFromCrudEntry — resolver padrão sobre dados reais do SDK', () => {
  it('PUT identifica por opData.space_id', () => {
    expect(resolveSpaceIdFromCrudEntry(entry())).toEqual({
      status: 'identified',
      spaceId: SPACE_A,
    })
  })

  it('PATCH/DELETE identificam por previousValues.space_id (trackPrevious)', () => {
    expect(
      resolveSpaceIdFromCrudEntry(
        entry({ op: UpdateType.PATCH, opData: { title: 'x' }, previousValues: { space_id: SPACE_A } }),
      ),
    ).toEqual({ status: 'identified', spaceId: SPACE_A })
    expect(
      resolveSpaceIdFromCrudEntry(
        entry({ op: UpdateType.DELETE, opData: undefined, previousValues: { space_id: SPACE_A } }),
      ),
    ).toEqual({ status: 'identified', spaceId: SPACE_A })
  })

  it('sem nenhum space_id é indeterminado (missing) — lacuna do schema atual', () => {
    expect(
      resolveSpaceIdFromCrudEntry(entry({ op: UpdateType.PATCH, opData: { title: 'x' } })),
    ).toEqual({ status: 'undetermined', reason: 'missing' })
    expect(
      resolveSpaceIdFromCrudEntry(entry({ op: UpdateType.DELETE, opData: undefined })),
    ).toEqual({ status: 'undetermined', reason: 'missing' })
  })

  it('opData e previousValues divergentes são indeterminados (conflicting-values)', () => {
    expect(
      resolveSpaceIdFromCrudEntry(
        entry({ previousValues: { space_id: SPACE_B } }),
      ),
    ).toEqual({ status: 'undetermined', reason: 'conflicting-values' })
  })

  it('space_id de tipo inválido é indeterminado, nunca convertido', () => {
    expect(
      resolveSpaceIdFromCrudEntry(entry({ opData: { space_id: 123 } })),
    ).toEqual({ status: 'undetermined', reason: 'invalid-value' })
  })

  it('tabela spaces usa o próprio id da linha como espaço', () => {
    expect(
      resolveSpaceIdFromCrudEntry(
        entry({ table: 'spaces', id: SPACE_A, opData: { name: 'Espaço' } }),
      ),
    ).toEqual({ status: 'identified', spaceId: SPACE_A })
  })
})

describe('isBackendDefinitiveOutcome', () => {
  it('aceita as duas formas definitivas bem formadas', () => {
    const accepted: BackendDefinitiveOutcome = {
      kind: 'accepted',
      operationId: 'op-1',
    }
    const acceptedAgain: BackendDefinitiveOutcome = {
      kind: 'accepted',
      operationId: 'op-1',
      alreadyProcessed: true,
    }
    const rejected: BackendDefinitiveOutcome = {
      kind: 'permanent-rejection',
      operationId: 'op-1',
      code: 'NOT_MEMBER',
    }
    expect(isBackendDefinitiveOutcome(accepted)).toBe(true)
    expect(isBackendDefinitiveOutcome(acceptedAgain)).toBe(true)
    expect(isBackendDefinitiveOutcome(rejected)).toBe(true)
  })

  it('rejeita formas desconhecidas ou incompletas', () => {
    for (const value of [
      null,
      undefined,
      'accepted',
      [],
      {},
      { kind: 'accepted' },
      { kind: 'accepted', operationId: '' },
      { kind: 'accepted', operationId: 'op', alreadyProcessed: 'sim' },
      { kind: 'permanent-rejection', operationId: 'op' },
      { kind: 'permanent-rejection', operationId: 'op', code: ' ' },
      { kind: 'outro', operationId: 'op' },
    ]) {
      expect(isBackendDefinitiveOutcome(value)).toBe(false)
    }
  })
})

describe('toProcessableCrudTransaction — adaptação do SDK real', () => {
  it('preserva entradas/ordem, normaliza transactionId undefined para null e delega complete', async () => {
    const complete = vi.fn(async () => undefined)
    const crud = [entry(), entry({ clientId: 2, id: 'card-2' })]
    const sdkTransaction = {
      crud,
      transactionId: undefined,
      complete,
    } as unknown as CrudTransaction

    const processable = toProcessableCrudTransaction(sdkTransaction)

    expect(processable.entries.map((item) => item.clientId)).toEqual([1, 2])
    expect(processable.transactionId).toBeNull()
    await processable.complete()
    expect(complete).toHaveBeenCalledTimes(1)
  })

  it('integra com processCrudTransaction de ponta a ponta (fake no formato do SDK)', async () => {
    const events: string[] = []
    const sdkTransaction = {
      crud: [entry()],
      transactionId: 7,
      complete: async () => {
        events.push('complete')
      },
    } as unknown as CrudTransaction

    const result = await processCrudTransaction(
      toProcessableCrudTransaction(sdkTransaction),
      acceptingHandler(events),
      { identityContext: CONTEXT },
    )

    expect(events).toEqual(['handler', 'complete'])
    expect(result.status).toBe('accepted')
  })
})
