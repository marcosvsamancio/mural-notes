import type { CrudEntry, CrudTransaction, PowerSyncDatabase } from '@powersync/web'
import {
  classifyTransaction,
  decideForTransaction,
  entrySpaceSource,
} from './classification'
import {
  getRevocationPocDatabase,
  REVOCATION_POC_DATABASE_FILENAME,
} from './database'
import { SimulatedTransientError, SimulatedUploadBackend } from './mock-backend'
import type { MockRejectionCode } from './mock-backend'
import type { CardRow, DiscardLogRow } from './schema'

const MAX_TRANSACTIONS_PER_DRAIN = 200

export type CheckStatus = 'pass' | 'fail' | 'unknown'
export type TestStatus = 'PASSOU' | 'FALHOU' | 'PARCIAL' | 'BLOQUEADO'

export type TestCheck = {
  label: string
  status: CheckStatus
  detail: string | null
}

export type TestResult = {
  id: string
  title: string
  status: TestStatus
  checks: TestCheck[]
  notes: string[]
}

export type PocEvent = {
  at: string
  message: string
}

export type PocSnapshot = {
  sdkVersion: string
  databaseFilename: string
  queueCount: number
  cards: CardRow[]
  discardLog: DiscardLogRow[]
}

export type DiscardedOperationDetail = {
  op: string
  spaceSource: string
}

export type DiscardedTransactionDetail = {
  transactionId: number | null
  spaceId: string
  operations: DiscardedOperationDetail[]
}

export type QueueProcessResult = {
  processedTransactions: number
  uploadedTransactions: number
  discardedTransactions: number
  discardedOperations: number
  uploadedOperations: number
  uploadedSpaces: string[]
  discardedSpaces: string[]
  processedOperationTypes: string[]
  uploadedOperationTypes: string[]
  discardDetails: DiscardedTransactionDetail[]
  halted: {
    reason: 'mixed' | 'unknown' | 'empty'
    spaceIds: string[]
    transactionId: number | null
  } | null
  rejection: {
    code: MockRejectionCode
    message: string
  } | null
}

function check(
  label: string,
  condition: boolean,
  detail: string | null = null,
): TestCheck {
  return { label, status: condition ? 'pass' : 'fail', detail }
}

function unknownCheck(label: string, detail: string): TestCheck {
  return { label, status: 'unknown', detail }
}

function statusFromChecks(checks: readonly TestCheck[]): TestStatus {
  if (checks.some((item) => item.status === 'fail')) {
    return 'FALHOU'
  }

  if (checks.some((item) => item.status === 'unknown')) {
    return 'PARCIAL'
  }

  return 'PASSOU'
}

function nowIso(): string {
  return new Date().toISOString()
}

function operationTypes(entries: readonly CrudEntry[]): string {
  return entries.map((entry) => entry.op).join(', ')
}

export class RevocationPocRunner {
  readonly #database: PowerSyncDatabase
  readonly #backend = new SimulatedUploadBackend()
  readonly #events: PocEvent[] = []
  #revokedSpaces = new Set<string>()

  private constructor(database: PowerSyncDatabase) {
    this.#database = database
  }

  static async create(
    database?: PowerSyncDatabase,
  ): Promise<RevocationPocRunner> {
    const resolvedDatabase = database ?? (await getRevocationPocDatabase())
    return new RevocationPocRunner(resolvedDatabase)
  }

  get events(): readonly PocEvent[] {
    return this.#events
  }

  #emit(message: string): void {
    this.#events.push({ at: nowIso(), message })
  }

  async reset(): Promise<void> {
    await this.#database.disconnectAndClear()
    this.#backend.clear()
    this.#revokedSpaces = new Set<string>()
    this.#events.length = 0
    this.#emit(
      'Banco local da POC limpo com disconnectAndClear(). Fila, cartões e registros de descarte foram removidos.',
    )
  }

  async snapshot(): Promise<PocSnapshot> {
    const [cards, discardLog, stats] = await Promise.all([
      this.listCards(),
      this.listDiscardLog(),
      this.#database.getUploadQueueStats(),
    ])

    return {
      sdkVersion: this.#database.sdkVersion,
      databaseFilename: REVOCATION_POC_DATABASE_FILENAME,
      queueCount: stats.count,
      cards,
      discardLog,
    }
  }

  async listCards(): Promise<CardRow[]> {
    return this.#database.getAll<CardRow>(
      'SELECT id, space_id, title, updated_at FROM cards ORDER BY space_id, title',
    )
  }

  async listDiscardLog(): Promise<DiscardLogRow[]> {
    return this.#database.getAll<DiscardLogRow>(
      `SELECT id, transaction_id, space_id, reason, operation_count,
              operation_types, discarded_at
         FROM poc_discard_log
        ORDER BY discarded_at`,
    )
  }

  async queueCount(): Promise<number> {
    const stats = await this.#database.getUploadQueueStats()
    return stats.count
  }

  async #insertCard(
    id: string,
    spaceId: string,
    title: string,
  ): Promise<void> {
    await this.#database.execute(
      `INSERT INTO cards (id, space_id, title, updated_at)
       VALUES (?, ?, ?, ?)`,
      [id, spaceId, title, nowIso()],
    )
  }

  async #updateCardTitle(id: string, title: string): Promise<void> {
    await this.#database.execute(
      'UPDATE cards SET title = ?, updated_at = ? WHERE id = ?',
      [title, nowIso(), id],
    )
  }

  async #deleteCard(id: string): Promise<void> {
    await this.#database.execute('DELETE FROM cards WHERE id = ?', [id])
  }

  async #recordDiscard(
    transaction: CrudTransaction,
    spaceId: string,
  ): Promise<void> {
    await this.#database.execute(
      `INSERT INTO poc_discard_log
         (id, transaction_id, space_id, reason, operation_count,
          operation_types, discarded_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        crypto.randomUUID(),
        transaction.transactionId ?? null,
        spaceId,
        'space_revoked',
        transaction.crud.length,
        operationTypes(transaction.crud),
        nowIso(),
      ],
    )
  }

  /**
   * Drena a fila usando apenas a API pública `getNextCrudTransaction()`.
   *
   * - transação de um único espaço revogado: registra o motivo e só então
   *   chama `complete()`;
   * - transação de um único espaço autorizado: envia ao simulador e chama
   *   `complete()`;
   * - transação mista ou com espaço desconhecido: interrompe sem descartar.
   */
  async processQueue(): Promise<QueueProcessResult> {
    const uploadedSpaces = new Set<string>()
    const discardedSpaces = new Set<string>()
    const processedOperationTypes = new Set<string>()
    const uploadedOperationTypes = new Set<string>()
    const discardDetails: DiscardedTransactionDetail[] = []

    let processedTransactions = 0
    let uploadedTransactions = 0
    let discardedTransactions = 0
    let discardedOperations = 0
    let uploadedOperations = 0

    const snapshot = (
      overrides: Partial<
        Pick<QueueProcessResult, 'halted' | 'rejection'>
      > = {},
    ): QueueProcessResult => ({
      processedTransactions,
      uploadedTransactions,
      discardedTransactions,
      discardedOperations,
      uploadedOperations,
      uploadedSpaces: [...uploadedSpaces],
      discardedSpaces: [...discardedSpaces],
      processedOperationTypes: [...processedOperationTypes],
      uploadedOperationTypes: [...uploadedOperationTypes],
      discardDetails,
      halted: overrides.halted ?? null,
      rejection: overrides.rejection ?? null,
    })

    for (let iteration = 0; iteration < MAX_TRANSACTIONS_PER_DRAIN; iteration++) {
      const transaction = await this.#database.getNextCrudTransaction()

      if (!transaction) {
        this.#emit('Fila de upload vazia.')
        return snapshot()
      }

      for (const entry of transaction.crud) {
        processedOperationTypes.add(entry.op)
      }

      const decision = decideForTransaction(
        transaction.crud,
        this.#revokedSpaces,
      )

      if (decision.action === 'halt') {
        this.#emit(
          `Transação ${transaction.transactionId ?? 'sem id'} interrompida (${decision.reason}). Nenhuma operação foi descartada.`,
        )
        return snapshot({
          halted: {
            reason: decision.reason,
            spaceIds: decision.spaceIds,
            transactionId: transaction.transactionId ?? null,
          },
        })
      }

      if (decision.action === 'discard') {
        discardDetails.push({
          transactionId: transaction.transactionId ?? null,
          spaceId: decision.spaceId,
          operations: transaction.crud.map((entry) => ({
            op: entry.op,
            spaceSource: entrySpaceSource(entry),
          })),
        })

        await this.#recordDiscard(transaction, decision.spaceId)
        await transaction.complete()

        processedTransactions += 1
        discardedTransactions += 1
        discardedOperations += transaction.crud.length
        discardedSpaces.add(decision.spaceId)

        this.#emit(
          `Transação ${transaction.transactionId ?? 'sem id'} do espaço ${decision.spaceId} descartada após registrar o motivo (${transaction.crud.length} operação(ões): ${operationTypes(transaction.crud)}).`,
        )
        continue
      }

      const result = this.#backend.apply(transaction.crud)

      if (result.status === 'rejected') {
        this.#emit(
          `Envio recusado pelo simulador (${result.code}): ${result.message} A transação permanece na fila.`,
        )
        return snapshot({
          rejection: { code: result.code, message: result.message },
        })
      }

      await transaction.complete()

      processedTransactions += 1
      uploadedTransactions += 1
      uploadedOperations += transaction.crud.length
      uploadedSpaces.add(decision.spaceId)
      for (const entry of transaction.crud) {
        uploadedOperationTypes.add(entry.op)
      }

      this.#emit(
        `Transação ${transaction.transactionId ?? 'sem id'} do espaço ${decision.spaceId} enviada ao simulador (${transaction.crud.length} operação(ões)).`,
      )
    }

    throw new Error(
      `A fila não esvaziou após ${MAX_TRANSACTIONS_PER_DRAIN} transações. A POC interrompeu para evitar laço infinito.`,
    )
  }

  async runRevocationScenario(): Promise<TestResult[]> {
    await this.reset()

    const spaceA = 'espaco-a'
    const spaceB = 'espaco-b'
    const cardA1 = crypto.randomUUID()
    const cardA2 = crypto.randomUUID()
    const cardA3 = crypto.randomUUID()
    const cardB1 = crypto.randomUUID()

    await this.#insertCard(cardA1, spaceA, 'Cartão A1')
    await this.#insertCard(cardA2, spaceA, 'Cartão A2')
    await this.#insertCard(cardA3, spaceA, 'Cartão A3 (será excluído)')
    await this.#insertCard(cardB1, spaceB, 'Cartão B1')
    await this.#updateCardTitle(cardA1, 'Cartão A1 (editado)')
    await this.#updateCardTitle(cardB1, 'Cartão B1 (editado)')
    await this.#deleteCard(cardA3)

    const queueBefore = await this.queueCount()
    this.#revokedSpaces = new Set([spaceA])
    this.#emit(
      'Fonte externa confirmou a revogação do espaço A. O espaço B continua autorizado.',
    )

    const processed = await this.processQueue()
    const cardsAfter = await this.listCards()
    const discardLog = await this.listDiscardLog()
    const queueAfter = await this.queueCount()
    const backendB1 = this.#backend.get(cardB1)
    const b1Local = cardsAfter.find((card) => card.id === cardB1)
    const aCardsLocal = cardsAfter.filter((card) => card.space_id === spaceA)

    const patchIdentifiedByPrevious = processed.discardDetails.some((detail) =>
      detail.operations.some(
        (operation) =>
          operation.op === 'PATCH' &&
          operation.spaceSource === 'previousValues',
      ),
    )
    const deleteIdentifiedByPrevious = processed.discardDetails.some((detail) =>
      detail.operations.some(
        (operation) =>
          operation.op === 'DELETE' &&
          operation.spaceSource === 'previousValues',
      ),
    )

    const test1Checks: TestCheck[] = [
      check(
        'Cenário montado com 7 operações pendentes',
        queueBefore === 7,
        `Fila inicial: ${queueBefore} operação(ões). Esperado: 4 inserts, 2 updates e 1 delete.`,
      ),
      check(
        'PATCH do espaço A identificado por previousValues',
        patchIdentifiedByPrevious,
        'O update não traz space_id em opData; a identificação depende de trackPrevious.',
      ),
      check(
        'DELETE do espaço A identificado por previousValues',
        deleteIdentifiedByPrevious,
        'O delete não traz opData; a identificação depende de trackPrevious.',
      ),
      check(
        'Somente transações do espaço A foram descartadas',
        processed.discardedTransactions === 5 &&
          processed.discardedSpaces.length === 1 &&
          processed.discardedSpaces[0] === spaceA,
        `Descartadas: ${processed.discardedTransactions}; espaços: ${processed.discardedSpaces.join(', ') || 'nenhum'}.`,
      ),
      check(
        'Cada descarte tem registro local completo',
        discardLog.length === processed.discardedTransactions &&
          discardLog.every(
            (row) =>
              row.space_id === spaceA &&
              row.reason === 'space_revoked' &&
              row.operation_count > 0 &&
              row.discarded_at.length > 0 &&
              row.transaction_id !== null,
          ),
        `${discardLog.length} registro(s) em poc_discard_log. Campos verificados: transação, espaço, motivo, data e quantidade.`,
      ),
      check(
        'Nenhuma operação do espaço A foi enviada ao simulador',
        !processed.uploadedSpaces.includes(spaceA),
        `Espaços enviados: ${processed.uploadedSpaces.join(', ') || 'nenhum'}.`,
      ),
      check(
        'Fila terminou vazia',
        queueAfter === 0,
        `Operações restantes na fila: ${queueAfter}.`,
      ),
    ]

    const test1Notes = [
      'O descarte usa transaction.complete() somente depois de gravar o motivo em uma tabela localOnly.',
      'As operações do espaço A não foram enviadas ao backend simulado; as do espaço B seguiram normalmente.',
    ]

    const test2Checks: TestCheck[] = [
      check(
        'Cartão B1 continua no banco local',
        b1Local?.title === 'Cartão B1 (editado)',
        b1Local
          ? `Título local: "${b1Local.title}".`
          : 'Cartão B1 não encontrado no banco local.',
      ),
      check(
        'Alteração pendente de B1 foi enviada e preservada',
        backendB1?.title === 'Cartão B1 (editado)',
        backendB1
          ? `Título no simulador: "${backendB1.title}".`
          : 'Cartão B1 não encontrado no simulador.',
      ),
      check(
        'Nenhuma operação do espaço B foi descartada',
        discardLog.every((row) => row.space_id !== spaceB) &&
          processed.discardedSpaces.every((spaceId) => spaceId !== spaceB),
        `Registros de descarte do espaço B: ${discardLog.filter((row) => row.space_id === spaceB).length}.`,
      ),
    ]

    const cardB2 = crypto.randomUUID()
    await this.#insertCard(cardB2, spaceB, 'Cartão B2')
    const secondDrain = await this.processQueue()
    const queueAfterSecondDrain = await this.queueCount()
    const backendB2 = this.#backend.get(cardB2)
    const cardsAfterSecondDrain = await this.listCards()

    test2Checks.push(
      check(
        'Nova alteração do espaço B avançou na fila',
        secondDrain.uploadedTransactions === 1 &&
          secondDrain.discardedTransactions === 0,
        `Enviadas: ${secondDrain.uploadedTransactions}; descartadas: ${secondDrain.discardedTransactions}.`,
      ),
      check(
        'Cartão B2 foi enviado ao simulador',
        backendB2 !== null,
        backendB2
          ? `Cartão B2 presente no simulador com título "${backendB2.title}".`
          : 'Cartão B2 ausente no simulador.',
      ),
      check(
        'Fila continuou avançando até esvaziar',
        queueAfterSecondDrain === 0,
        `Operações restantes: ${queueAfterSecondDrain}.`,
      ),
      check(
        'B1 permaneceu após o segundo processamento',
        cardsAfterSecondDrain.some((card) => card.id === cardB1),
        'Nenhuma limpeza do espaço B foi executada.',
      ),
    )

    const test2Notes = [
      'A fila é FIFO: o descarte das transações de A não impediu o envio das transações de B.',
      'Uma nova escrita de B foi aceita depois do descarte, mostrando que a fila não ficou travada.',
    ]

    const test3Checks: TestCheck[] = [
      check(
        'Nenhum DELETE de limpeza foi enviado ao servidor simulado',
        !processed.uploadedOperationTypes.includes('DELETE'),
        `Operações enviadas: ${processed.uploadedOperationTypes.join(', ') || 'nenhuma'}.`,
      ),
      check(
        'B1 permanece após o descarte do espaço A',
        b1Local !== undefined,
        'O espaço autorizado não foi afetado.',
      ),
      unknownCheck(
        'A1 e A2 desaparecem após o estado sincronizado',
        `${aCardsLocal.length} cartão(ões) do espaço A continuam no SQLite local após o descarte. Sem PowerSync Service não existe checkpoint para reconciliar o estado local; a remoção por Sync Stream só pode ser validada com serviço real.`,
      ),
      unknownCheck(
        'Remoção local sem gerar DELETE para o servidor',
        'A POC confirma que nenhum DELETE de limpeza entrou na fila, mas não consegue aplicar uma resposta de download do servidor. Este é o limite explícito do teste sem serviço.',
      ),
    ]

    const test3Notes = [
      'Resultado parcial por desenho: o descarte da fila e a ausência de DELETE de limpeza foram validados; a remoção das linhas locais pelo Sync Stream exige PowerSync Service e Supabase reais.',
      'Observação importante: complete() remove a operação da fila, mas não apaga sozinho a linha local. A reconciliação acontece quando o cliente aplica um checkpoint sincronizado.',
    ]

    return [
      {
        id: 'teste-1',
        title: 'Teste 1 — Descarte controlado da operação do espaço A',
        status: statusFromChecks(test1Checks),
        checks: test1Checks,
        notes: test1Notes,
      },
      {
        id: 'teste-2',
        title: 'Teste 2 — Preservação do espaço B e continuidade da fila',
        status: statusFromChecks(test2Checks),
        checks: test2Checks,
        notes: test2Notes,
      },
      {
        id: 'teste-3',
        title: 'Teste 3 — Remoção dos dados sincronizados do espaço A',
        status: statusFromChecks(test3Checks),
        checks: test3Checks,
        notes: test3Notes,
      },
    ]
  }

  async runMixedTransactionScenario(): Promise<TestResult> {
    await this.reset()

    const spaceA = 'espaco-a-misto'
    const spaceB = 'espaco-b-misto'
    const cardA = crypto.randomUUID()
    const cardB = crypto.randomUUID()

    await this.#database.writeTransaction(async (tx) => {
      await tx.execute(
        `INSERT INTO cards (id, space_id, title, updated_at)
         VALUES (?, ?, ?, ?)`,
        [cardA, spaceA, 'Cartão A da transação mista', nowIso()],
      )
      await tx.execute(
        `INSERT INTO cards (id, space_id, title, updated_at)
         VALUES (?, ?, ?, ?)`,
        [cardB, spaceB, 'Cartão B da transação mista', nowIso()],
      )
    })

    this.#revokedSpaces = new Set([spaceA])

    const mixedTransaction = await this.#database.getNextCrudTransaction()
    const classification = mixedTransaction
      ? classifyTransaction(mixedTransaction.crud)
      : null
    const decision = mixedTransaction
      ? decideForTransaction(mixedTransaction.crud, this.#revokedSpaces)
      : null

    const processed = await this.processQueue()
    const queueAfter = await this.queueCount()
    const discardLog = await this.listDiscardLog()
    const cards = await this.listCards()
    const backendRows = this.#backend.listRows()

    if (!mixedTransaction) {
      throw new Error('Transação mista não encontrada na fila.')
    }

    // Demonstração controlada: depois de verificar que a POC não descartou
    // nada sozinha, chamamos complete() de propósito para provar que ele
    // descarta as duas operações da transação mista.
    const queueBeforeComplete = await this.queueCount()
    await mixedTransaction.complete()
    const queueAfterComplete = await this.queueCount()
    const cardsAfterComplete = await this.listCards()

    const mixedSpaceIds =
      classification?.kind === 'multiple' ? classification.spaceIds : []
    const haltReason = decision?.action === 'halt' ? decision.reason : null

    const checks: TestCheck[] = [
      check(
        'As duas escritas foram agrupadas na mesma transação',
        mixedTransaction !== null && mixedTransaction.crud.length === 2,
        `Operações na transação: ${mixedTransaction?.crud.length ?? 0}.`,
      ),
      check(
        'A transação foi classificada como mista',
        mixedSpaceIds.includes(spaceA) && mixedSpaceIds.includes(spaceB),
        `Espaços identificados: ${mixedSpaceIds.join(', ') || 'nenhum'}.`,
      ),
      check(
        'A decisão foi interromper, não descartar',
        haltReason === 'mixed',
        `Decisão: ${haltReason ?? 'nenhuma'}.`,
      ),
      check(
        'A fila não foi descartada automaticamente',
        processed.halted?.reason === 'mixed' &&
          processed.discardedTransactions === 0,
        `Interrupção: ${processed.halted?.reason ?? 'nenhuma'}; descartes: ${processed.discardedTransactions}.`,
      ),
      check(
        'As duas operações continuam preservadas na fila',
        queueAfter === 2,
        `Operações restantes: ${queueAfter}.`,
      ),
      check(
        'Nada foi enviado ao simulador',
        backendRows.length === 0,
        `Linhas no simulador: ${backendRows.length}.`,
      ),
      check(
        'Nenhum registro de descarte foi criado',
        discardLog.length === 0,
        `Registros em poc_discard_log: ${discardLog.length}.`,
      ),
      check(
        'Os dois cartões continuam no banco local',
        cards.some((card) => card.id === cardA) &&
          cards.some((card) => card.id === cardB),
        `Cartões locais: ${cards.length}.`,
      ),
      check(
        'complete() descarta as duas operações da transação mista',
        queueBeforeComplete === 2 && queueAfterComplete === 0,
        `Antes do complete(): ${queueBeforeComplete}; depois: ${queueAfterComplete}.`,
      ),
      check(
        'complete() não apaga os cartões locais',
        cardsAfterComplete.length === 2,
        `Cartões locais após o complete(): ${cardsAfterComplete.length}. A remoção depende de um checkpoint sincronizado.`,
      ),
    ]

    return {
      id: 'teste-4',
      title: 'Teste 4 — Transação com operações de dois espaços',
      status: statusFromChecks(checks),
      checks,
      notes: [
        'O agrupamento é possível com db.writeTransaction(): as duas escritas recebem o mesmo transactionId.',
        'complete() descarta a transação inteira, como demonstrado após as verificações. Por isso a POC interrompe e não descarta transações mistas automaticamente.',
        'Regra de arquitetura proposta: cada transação de escrita deve pertencer a exatamente um espaço. Os repositórios devem exigir um único space_id por transação e proibir lotes que misturem espaços.',
      ],
    }
  }

  async runRetryScenario(): Promise<TestResult> {
    await this.reset()

    const spaceB = 'espaco-b'
    const cardId = crypto.randomUUID()

    await this.#insertCard(cardId, spaceB, 'Cartão idempotente')
    const transaction = await this.#database.getNextCrudTransaction()

    if (!transaction) {
      throw new Error('Transação de teste não encontrada na fila.')
    }

    const batch = transaction.crud

    // 1. Erro transitório: a transação não pode ser descartada e continua na
    // fila até uma nova tentativa.
    this.#backend.failNextApply()
    let transientMessage: string | null = null
    try {
      this.#backend.apply(batch)
    } catch (error: unknown) {
      if (error instanceof SimulatedTransientError) {
        transientMessage = error.message
      } else {
        throw error
      }
    }

    const queueAfterTransient = await this.queueCount()

    // 2. Reenvio da mesma transação, sem duplicar a linha.
    const firstDelivery = this.#backend.apply(batch)
    const replayedDelivery = this.#backend.apply(batch)

    const rowsAfterRetry = this.#backend.listRows()
    const rowAfterRetry = this.#backend.get(cardId)

    await transaction.complete()
    const queueAfterRetry = await this.queueCount()

    // 3. Rejeição permanente por permissão: o cliente ainda não sabia da
    // revogação, envia e recebe a recusa. A transação NÃO é descartada.
    const spaceA = 'espaco-a'
    const revokedCard = crypto.randomUUID()
    await this.#insertCard(revokedCard, spaceA, 'Cartão de espaço revogado')
    this.#backend.revokeSpace(spaceA)

    const staleClientResult = await this.processQueue()
    const queueAfterRejection = await this.queueCount()

    // 4. Ao confirmar a revogação, o cliente descarta a transação com registro.
    this.#revokedSpaces = new Set([spaceA])
    const recoveryResult = await this.processQueue()
    const queueAfterRecovery = await this.queueCount()
    const discardLog = await this.listDiscardLog()

    // 5. Tombstone: um PUT antigo não pode ressuscitar o cartão excluído.
    this.#backend.deletePermanently(cardId)
    const replayAfterTombstone = this.#backend.apply(batch)
    const rowAfterTombstone = this.#backend.get(cardId)

    const checks: TestCheck[] = [
      check(
        'Erro transitório manteve a transação na fila',
        transientMessage !== null && queueAfterTransient === 1,
        `Erro: ${transientMessage ?? 'não ocorreu'}; operações restantes: ${queueAfterTransient}.`,
      ),
      check(
        'A mesma transação foi entregue duas vezes antes do complete()',
        firstDelivery.status === 'applied' &&
          replayedDelivery.status === 'applied',
        `Primeira entrega: ${firstDelivery.status}; reenvio: ${replayedDelivery.status}.`,
      ),
      check(
        'O reenvio não duplicou o cartão no simulador',
        rowsAfterRetry.length === 1 && rowAfterRetry?.id === cardId,
        `Linhas no simulador após o reenvio: ${rowsAfterRetry.length}.`,
      ),
      check(
        'A fila esvaziou depois da confirmação',
        queueAfterRetry === 0,
        `Operações restantes: ${queueAfterRetry}.`,
      ),
      check(
        'Recusa de permissão não descartou a transação',
        staleClientResult.rejection?.code === 'permission_denied' &&
          queueAfterRejection === 1,
        `Recusa: ${staleClientResult.rejection?.code ?? 'nenhuma'}; operações restantes: ${queueAfterRejection}.`,
      ),
      check(
        'Após confirmar a revogação, a operação foi descartada com registro',
        recoveryResult.discardedTransactions === 1 &&
          discardLog.length === 1 &&
          discardLog[0]?.space_id === spaceA &&
          queueAfterRecovery === 0,
        `Descartes: ${recoveryResult.discardedTransactions}; registros: ${discardLog.length}; operações restantes: ${queueAfterRecovery}.`,
      ),
      check(
        'PUT antigo é recusado depois de exclusão definitiva',
        replayAfterTombstone.status === 'rejected' &&
          replayAfterTombstone.code === 'tombstoned',
        replayAfterTombstone.status === 'rejected'
          ? `Recusa: ${replayAfterTombstone.code}.`
          : 'O PUT ressuscitou o cartão excluído.',
      ),
      check(
        'O cartão excluído não voltou ao simulador',
        rowAfterTombstone === null,
        'Tombstone simulado impediu a ressurreição.',
      ),
    ]

    return {
      id: 'teste-5',
      title: 'Teste 5 — Reenvio, erros e tombstone',
      status: statusFromChecks(checks),
      checks,
      notes: [
        'Erro transitório lança exceção e mantém a transação na fila; o chamador só chama complete() após uma confirmação.',
        'Rejeição permanente por permissão não é descartada silenciosamente. A POC só descarta depois de o cliente confirmar a revogação, com registro em localOnly.',
        'A idempotência e o tombstone são SIMULADOS em um backend em memória; não validam RLS, triggers, constraints nem unicidade reais do Postgres.',
        'A validação real depende do endpoint de upload e de um teste com dois usuários e dois espaços.',
      ],
    }
  }

  async runAll(): Promise<TestResult[]> {
    const revocationResults = await this.runRevocationScenario()
    const mixedResult = await this.runMixedTransactionScenario()
    const retryResult = await this.runRetryScenario()
    return [...revocationResults, mixedResult, retryResult]
  }
}

let runnerPromise: Promise<RevocationPocRunner> | null = null

export function getRevocationPocRunner(): Promise<RevocationPocRunner> {
  if (!runnerPromise) {
    runnerPromise = RevocationPocRunner.create().catch((error: unknown) => {
      runnerPromise = null
      throw error
    })
  }

  return runnerPromise
}
