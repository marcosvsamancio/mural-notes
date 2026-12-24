import type { CrudEntry, CrudTransaction } from '@powersync/web'
import {
  OperationIdentityValidationError,
  deriveOperationId,
  validateOperationIdentityInput,
  type OperationIdentityInput,
} from './operationIdentity'

/**
 * Tarefa 7.9.2 — contrato tipado do FUTURO uploader (não implementado aqui).
 *
 * Este módulo define apenas o contrato e a política de confirmação de UMA
 * transação CRUD, de forma isolada e testável sem rede, Supabase ou
 * PowerSync Cloud. Nada aqui é ligado ao fluxo real de sincronização:
 * nenhum `uploadData` é registrado e nenhuma chamada ao backend é feita
 * (o `handler` é injetado pelo chamador futuro).
 *
 * ## Regras que o contrato torna explícitas
 *
 * 1. **Uma transação = um único espaço.** `complete()` do SDK remove a
 *    transação inteira da fila (Tarefa 7.9.1 §3.5); confirmar uma transação
 *    multi-espaço descartaria operações de outro espaço. Por isso a
 *    validação de espaço de TODAS as entradas ocorre antes do handler e
 *    antes de qualquer `complete()`. Espaços diferentes, ou espaço
 *    indeterminado em qualquer entrada, abortam SEM confirmar.
 * 2. **Atomicidade:** a transação inteira vai em UMA chamada ao handler
 *    (`UploadTransactionHandler`). O processador nunca divide a transação
 *    em chamadas independentes nem confirma parte dela.
 * 3. **`complete()` só após resposta definitiva validada:**
 *    - `accepted` (aplicada, ou reconhecida como já processada pelo
 *      recibo `mutation_receipts`) → confirma;
 *    - `permanent-rejection` (resposta definitiva de que não deve ser
 *      aplicada — sem autorização, entidade excluída, inválida…) →
 *      SOMENTE confirma depois de `onPermanentRejection` registrar/
 *      encaminhar o desfecho com sucesso (callback obrigatório neste
 *      caminho); sem callback ou se ele falhar, NÃO confirma e a falha é
 *      transitória, preservando a transação na fila. Rejeição permanente
 *      NÃO é sucesso de negócio: o retorno é distinto de `accepted`;
 *    - exceção do handler, resposta desconhecida/malformada ou divergente
 *      (ex.: `operationId` diferente do derivado) → NÃO confirma; a falha
 *      é lançada como `TransientUploadError` para o PowerSync reentregar a
 *      mesma transação (mesmos `clientId`s, mesmo `operation_id`).
 * 4. **`complete()` no máximo uma vez** por chamada de processamento,
 *    garantido por guarda interna — mesmo se `complete()` lançar.
 * 5. **`transactionId` é só metadado** (correlação/diagnóstico): nunca
 *    participa da identidade (Tarefa 7.9.1 §3.1). É repassado ao handler
 *    como `number | null` (o runtime do SDK 2.7.2 entrega `null` onde o
 *    `.d.ts` declara `undefined`).
 *
 * ## Lacuna conhecida — determinação do espaço (NÃO inventada aqui)
 *
 * O schema real atual (`src/sync/schema.ts`, 3 tabelas da POC) NÃO declara
 * `trackPrevious` em `cards`. Logo, um PATCH que altera só o título ou um
 * DELETE de `cards` pode NÃO trazer `space_id` em `opData` nem em
 * `previousValues` (a POC de revogação, em `src/powersync-revocation-poc/`,
 * precisou de `trackPrevious: { columns: ['space_id'] }` exatamente por
 * isso). Além disso, tabelas previstas no contrato v1.0 (filhas de cartão,
 * comentários etc.) ainda não existem no schema local.
 *
 * Portanto o espaço é obtido por um resolver INJETADO
 * (`EntrySpaceResolver`), que no futuro poderá consultar o banco local
 * (cartão → `space_id`) ou âncoras dos pais. O resolver padrão
 * (`resolveSpaceIdFromCrudEntry`) usa apenas o que a entrada realmente
 * carrega — `opData.space_id`/`previousValues.space_id`, ou o próprio `id`
 * quando a tabela é `spaces` — e declara `undetermined` em qualquer outro
 * caso. Espaço indeterminado ⇒ não processa e não confirma (regra 1).
 * Esta tarefa não altera o schema do SQLite para fechar essa lacuna.
 *
 * No servidor, o espaço/autor devem ser sempre revalidados a partir do JWT
 * e das âncoras (ESPECIFICACAO_TECNICA_CONSOLIDADA.md §7.1) — o `spaceId`
 * deste contrato é informação derivada dos dados CRUD para roteamento e
 * agrupamento no cliente, nunca uma declaração confiável do cliente.
 */

/** Entrada CRUD mínima, estruturalmente compatível com `CrudEntry` do SDK. */
export interface CrudEntryInput {
  /** Auto-incremento local (`ps_crud.id`); componente da identidade. */
  clientId: number
  /** Id da linha alterada na tabela de origem. */
  id: string
  /** `PUT` | `PATCH` | `DELETE` no SDK 2.7.2. */
  op: CrudEntry['op']
  /** Nome da tabela de origem. */
  table: string
  /** Dados da alteração (PUT: todas as colunas não nulas; PATCH: só as mudadas). */
  opData?: Readonly<Record<string, unknown>> | undefined
  /** Valores anteriores apenas se a tabela usar `trackPrevious` (ver lacuna acima). */
  previousValues?: Readonly<Record<string, unknown>> | undefined
  /** Texto livre da entrada (`_metadata`); usado na reordenação de listas. */
  metadata?: string | undefined
}

/** Transação CRUD recebida do PowerSync, já desacoplada da classe do SDK. */
export interface CrudTransactionInput {
  /** Entradas NA ORDEM ENTREGUE; a ordem é preservada em todo o contrato. */
  entries: readonly CrudEntryInput[]
  /** Metadado de correlação (`null` quando a fila não tem transação explícita). */
  transactionId?: number | null
  /** Remove a transação inteira da fila local. Usar só após resposta definitiva. */
  complete: () => Promise<void>
}

/** Contexto de identidade necessário para derivar o `operation_id`. */
export interface OperationIdentityContext {
  /** `sub` do usuário autenticado (no servidor: validado do JWT, nunca declarado). */
  userId: string
  /** Resultado de `PowerSyncDatabase.getClientId()` do banco local. */
  powersyncClientId: string
}

/**
 * Adapta a transação real do SDK (`CrudTransaction`) ao formato do contrato,
 * preservando a ordem das entradas e delegando `complete()` uma vez por
 * chamada do invólucro. `transactionId` ausente/null vira `null`.
 */
export function toProcessableCrudTransaction(
  transaction: CrudTransaction,
): CrudTransactionInput {
  return {
    entries: transaction.crud,
    transactionId: transaction.transactionId ?? null,
    complete: () => transaction.complete(),
  }
}

/* ------------------------- resultado do backend ------------------------- */

/**
 * Respostas DEFINITIVAS do servidor. Qualquer outra forma (incluindo
 * exceções) é tratada como falha transitória ou resposta inválida e nunca
 * confirma a transação. `operationId` deve ser exatamente o derivado pelo
 * processador; o processador rejeita divergências.
 */
export type BackendDefinitiveOutcome =
  | {
      kind: 'accepted'
      operationId: string
      /** `true` quando o servidor reconheceu o recibo existente, sem reaplicar. */
      alreadyProcessed?: boolean
    }
  | {
      kind: 'permanent-rejection'
      operationId: string
      /** Código estável e genérico da rejeição (não deve vazar payload protegido). */
      code: string
      message?: string
    }

/** Guard em runtime: forma válida de uma resposta definitiva desconhecida. */
export function isBackendDefinitiveOutcome(
  value: unknown,
): value is BackendDefinitiveOutcome {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false
  }
  const candidate = value as Record<string, unknown>
  const operationIdOk =
    typeof candidate.operationId === 'string' && candidate.operationId.trim().length > 0
  if (!operationIdOk) {
    return false
  }
  if (candidate.kind === 'accepted') {
    return (
      candidate.alreadyProcessed === undefined ||
      typeof candidate.alreadyProcessed === 'boolean'
    )
  }
  if (candidate.kind === 'permanent-rejection') {
    return (
      typeof candidate.code === 'string' &&
      candidate.code.trim().length > 0 &&
      (candidate.message === undefined || typeof candidate.message === 'string')
    )
  }
  return false
}

/** Pedido único e atômico entregue ao futuro uploader: a transação inteira. */
export interface UploadTransactionRequest {
  /** UUID v8 determinístico derivado da identidade composta. */
  operationId: string
  /** Componentes validados da identidade, com os ids na ordem entregue. */
  identity: OperationIdentityInput
  /** Único espaço da transação, determinado antes de qualquer chamada. */
  spaceId: string
  /**
   * Snapshot profundo e congelado das entradas (incl. `opData`/
   * `previousValues`), independente dos objetos originais, na ordem
   * entregue. O handler não pode alterar o conteúdo entregue nem os dados
   * da transação original.
   */
  entries: readonly CrudEntryInput[]
  /** Metadado `transactionId` do SDK (ou `null`); nunca parte da identidade. */
  transactionId: number | null
}

/**
 * Fronteira com o backend futuro. Deve processar a transação inteira como
 * uma unidade (uma transação no servidor, com recibo na mesma transação) e
 * responder apenas com um `BackendDefinitiveOutcome` válido. Lançar erro —
 * de rede, timeout ou qualquer outro — significa falha transitória do ponto
 * de vista deste contrato: a transação permanece na fila para retentativa.
 */
export type UploadTransactionHandler = (
  request: UploadTransactionRequest,
) => Promise<BackendDefinitiveOutcome>

/* ------------------------------ falhas ------------------------------ */

/**
 * Falha transitória: rede, timeout, indisponibilidade, exceção do handler,
 * resposta desconhecida/malformada/divergente ou falha ao registrar uma
 * rejeição permanente. Sofrer esta exceção preserva a transação na fila.
 */
export class TransientUploadError extends Error {
  readonly transient = true as const

  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options)
    this.name = 'TransientUploadError'
  }
}

export type TransactionNotProcessableReason =
  | 'invalid-transaction'
  | 'empty-transaction'
  | 'invalid-entry'
  | 'invalid-identity'
  | 'unsnapshotable-entry'
  | 'undetermined-space'
  | 'multiple-spaces'

/**
 * A transação não pode sequer ser tentada (vazia, identidade inválida,
 * entrada malformada, espaço indeterminado ou múltiplo). Nada é enviado ao
 * handler e `complete()` NÃO é chamado: estruturalmente, este erro
 * bloquearia a fila FIFO em retentativas até uma política futura (ex.:
 * quarentena/dead-letter no cliente — decisão arquitetural pendente, fora
 * desta tarefa) tratá-lo. Nunca deve ser confundido com rejeição
 * permanente do SERVIDOR, que é uma resposta definitiva confirmável.
 */
export class TransactionNotProcessableError extends Error {
  readonly reason: TransactionNotProcessableReason
  readonly entryIndex: number | null
  readonly spaceIds: readonly string[]

  constructor(
    reason: TransactionNotProcessableReason,
    message: string,
    details?: { entryIndex?: number; spaceIds?: readonly string[]; cause?: unknown },
  ) {
    super(message, details?.cause !== undefined ? { cause: details.cause } : undefined)
    this.name = 'TransactionNotProcessableError'
    this.reason = reason
    this.entryIndex = details?.entryIndex ?? null
    this.spaceIds = details?.spaceIds ?? []
  }
}

/* ------------------------ resolução do espaço ------------------------ */

export type UndeterminedSpaceReason =
  | 'missing'
  | 'conflicting-values'
  | 'invalid-value'

export type SpaceResolution =
  | { status: 'identified'; spaceId: string }
  | { status: 'undetermined'; reason: UndeterminedSpaceReason }

/**
 * Resolve o espaço de UMA entrada. Pode ser assíncrono para permitir, no
 * futuro, consulta ao banco local (ex.: cartão → `space_id`) sem mudar
 * este contrato. Formas abreviadas (`string` não vazia, `null`) são
 * aceitas e normalizadas; qualquer outra forma vira `undetermined`.
 */
export type EntrySpaceResolver = (
  entry: CrudEntryInput,
) =>
  | SpaceResolution
  | string
  | null
  | undefined
  | Promise<SpaceResolution | string | null | undefined>

function nonBlank(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function normalizeSpaceResolution(
  value: SpaceResolution | string | null | undefined,
): SpaceResolution {
  if (typeof value === 'string') {
    return nonBlank(value)
      ? { status: 'identified', spaceId: value }
      : { status: 'undetermined', reason: 'invalid-value' }
  }
  if (value === null || value === undefined) {
    return { status: 'undetermined', reason: 'missing' }
  }
  if (typeof value === 'object' && !Array.isArray(value)) {
    const candidate = value as unknown as Record<string, unknown>
    if (candidate.status === 'identified' && nonBlank(candidate.spaceId)) {
      return { status: 'identified', spaceId: candidate.spaceId }
    }
    if (candidate.status === 'identified') {
      return { status: 'undetermined', reason: 'invalid-value' }
    }
    if (candidate.status === 'undetermined') {
      const reason = candidate.reason
      return {
        status: 'undetermined',
        reason:
          reason === 'conflicting-values' || reason === 'invalid-value'
            ? reason
            : 'missing',
      }
    }
  }
  return { status: 'undetermined', reason: 'invalid-value' }
}

/**
 * Resolver padrão: usa somente o que a própria entrada carrega.
 *
 * - tabela `spaces`: o espaço é o `id` da linha alterada;
 * - demais tabelas: `space_id` de `opData` e/ou `previousValues`, quando
 *   presentes como strings não vazias; divergência entre as duas fontes ou
 *   valor de tipo inválido ⇒ indeterminado;
 * - nada disso presente (ex.: PATCH/DELETE sem `trackPrevious`) ⇒
 *   indeterminado (`missing`). Ver a lacuna documentada no topo do arquivo.
 */
export function resolveSpaceIdFromCrudEntry(
  entry: CrudEntryInput,
): SpaceResolution {
  if (entry.table === 'spaces') {
    return nonBlank(entry.id)
      ? { status: 'identified', spaceId: entry.id }
      : { status: 'undetermined', reason: 'missing' }
  }

  const candidates: string[] = []
  let invalidValue = false
  for (const source of [entry.opData, entry.previousValues]) {
    if (source === undefined || source === null) {
      continue
    }
    if (typeof source !== 'object' || Array.isArray(source)) {
      invalidValue = true
      continue
    }
    if ('space_id' in source) {
      const spaceId = (source as Record<string, unknown>).space_id
      if (nonBlank(spaceId)) {
        candidates.push(spaceId)
      } else {
        invalidValue = true
      }
    }
  }

  if (invalidValue) {
    return { status: 'undetermined', reason: 'invalid-value' }
  }
  const distinct = [...new Set(candidates)]
  if (distinct.length > 1) {
    return { status: 'undetermined', reason: 'conflicting-values' }
  }
  if (distinct.length === 1) {
    return { status: 'identified', spaceId: distinct[0]! }
  }
  return { status: 'undetermined', reason: 'missing' }
}

/* --------------------------- processamento --------------------------- */

/** Registro entregue ao chamador antes de confirmar uma rejeição permanente. */
export interface PermanentRejectionRecord {
  operationId: string
  spaceId: string
  code: string
  message?: string
  entryCount: number
  crudClientIds: readonly number[]
  transactionId: number | null
}

export interface ProcessCrudTransactionOptions {
  identityContext: OperationIdentityContext
  /** Padrão: `resolveSpaceIdFromCrudEntry`. Injete um resolver com consulta local para fechar a lacuna de PATCH/DELETE. */
  resolveEntrySpace?: EntrySpaceResolver
  /**
   * Chamado (e aguardado) ANTES de `complete()` numa rejeição permanente,
   * para registrar/encaminhar o desfecho. OBRIGATÓRIO para confirmar uma
   * rejeição permanente: ausente ou lançando erro, a transação NÃO é
   * confirmada e a falha vira transitória (preserva a fila) — o registro
   * futuro deve ser idempotente por `operationId`, pois poderá ser refeito
   * na retentativa. Fluxos que só aceitam operações não precisam dele.
   */
  onPermanentRejection?: (
    record: PermanentRejectionRecord,
  ) => Promise<void> | void
}

export type ProcessedTransactionResult =
  | {
      status: 'accepted'
      operationId: string
      spaceId: string
      entryCount: number
      completed: true
    }
  | {
      /** Rejeição definitiva do servidor — NÃO é sucesso de negócio. */
      status: 'permanent-rejection'
      operationId: string
      spaceId: string
      code: string
      entryCount: number
      completed: true
    }

function isRecordObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** Valores de `op` aceitos pelo SDK 2.7.2 (`UpdateType`). */
const SDK_CRUD_OPS = new Set(['PUT', 'PATCH', 'DELETE'])

/**
 * Cópia estrutural profunda, SEM serialização: primitivos são devolvidos
 * como estão (inclusive `bigint` e números não finitos, que uma ida-e-volta
 * JSON alteraria); só arrays e objetos simples/exatos são clonados — e
 * congelados. Qualquer outra coisa (`undefined` aninhado, funções, symbols,
 * `Date`/Map/classe, acessores, arrays esparsos/com propriedades extras,
 * ciclos, chaves symbol/não enumeráveis) lança `TypeError`: nenhum valor é
 * alterado silenciosamente, e quem chama rejeita a transação antes do
 * handler em vez de entregar uma cópia aproximada.
 */
function cloneCrudValue(
  value: unknown,
  path: string,
  seen: Set<object>,
): unknown {
  if (value === null) {
    return null
  }
  switch (typeof value) {
    case 'string':
    case 'boolean':
    case 'number':
    case 'bigint':
      return value
    case 'object':
      break
    default:
      throw new TypeError(
        `valor ${path} do tipo ${typeof value} não pode ser copiado com segurança`,
      )
  }
  if (seen.has(value)) {
    throw new TypeError(`valor ${path} contém um ciclo e não pode ser copiado`)
  }
  if (Object.getOwnPropertySymbols(value).length > 0) {
    throw new TypeError(`valor ${path} tem chaves symbol e não pode ser copiado`)
  }

  if (Array.isArray(value)) {
    // `length` difere de `Object.keys` em arrays esparsos ou com extras.
    if (Object.keys(value).length !== value.length) {
      throw new TypeError(
        `array ${path} é esparso ou tem propriedades extras e não pode ser copiado com segurança`,
      )
    }
    seen.add(value)
    try {
      const copied = value.map((item, index) =>
        cloneCrudValue(item, `${path}[${index}]`, seen),
      )
      return Object.freeze(copied)
    } finally {
      seen.delete(value)
    }
  }

  const prototype: unknown = Object.getPrototypeOf(value)
  if (prototype !== Object.prototype && prototype !== null) {
    throw new TypeError(
      `valor ${path} não é um objeto simples e não pode ser copiado com segurança`,
    )
  }
  const keys = Object.keys(value)
  if (Object.getOwnPropertyNames(value).length !== keys.length) {
    throw new TypeError(
      `objeto ${path} tem propriedades não enumeráveis e não pode ser copiado com segurança`,
    )
  }
  seen.add(value)
  try {
    const copied: Record<string, unknown> =
      prototype === null ? (Object.create(null) as Record<string, unknown>) : {}
    for (const key of keys) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key)
      if (descriptor === undefined || !('value' in descriptor)) {
        throw new TypeError(
          `propriedade ${path}.${key} é um acessor e não pode ser copiada com segurança`,
        )
      }
      copied[key] = cloneCrudValue(descriptor.value, `${path}.${key}`, seen)
    }
    return Object.freeze(copied)
  } finally {
    seen.delete(value)
  }
}

function cloneCrudDataField(
  value: Readonly<Record<string, unknown>> | undefined,
  field: string,
): Readonly<Record<string, unknown>> | undefined {
  if (value === undefined) {
    return undefined
  }
  if (!isRecordObject(value)) {
    throw new TypeError(`${field} deve ser um objeto simples`)
  }
  return cloneCrudValue(
    value,
    field,
    new Set(),
  ) as Readonly<Record<string, unknown>>
}

/**
 * Snapshot independente e profundamente congelado das entradas, na ordem
 * entregue. Valores que não podem ser copiados com segurança rejeitam a
 * transação (`unsnapshotable-entry`) ANTES do resolver e do handler.
 */
function snapshotCrudEntries(
  entries: readonly CrudEntryInput[],
): readonly CrudEntryInput[] {
  return Object.freeze(
    entries.map((entry, index) => {
      let opData: Readonly<Record<string, unknown>> | undefined
      let previousValues: Readonly<Record<string, unknown>> | undefined
      try {
        opData = cloneCrudDataField(entry.opData, 'opData')
        previousValues = cloneCrudDataField(
          entry.previousValues,
          'previousValues',
        )
      } catch (error) {
        throw new TransactionNotProcessableError(
          'unsnapshotable-entry',
          `Entrada ${index} não pode ser copiada com segurança para o snapshot imutável; transação rejeitada antes do handler.`,
          { entryIndex: index, cause: error },
        )
      }
      const copied: CrudEntryInput = {
        clientId: entry.clientId,
        id: entry.id,
        op: entry.op,
        table: entry.table,
        ...(opData !== undefined ? { opData } : {}),
        ...(previousValues !== undefined ? { previousValues } : {}),
        ...(typeof entry.metadata === 'string' ? { metadata: entry.metadata } : {}),
      }
      return Object.freeze(copied)
    }),
  )
}

/**
 * Processa UMA transação CRUD conforme a política do contrato:
 * valida identidade e espaço único, chama o handler uma única vez com a
 * transação inteira, valida a resposta definitiva e só então confirma
 * com `complete()` (no máximo uma vez). Qualquer falha anterior à
 * confirmação preserva a transação na fila.
 */
export async function processCrudTransaction(
  transaction: CrudTransactionInput,
  handler: UploadTransactionHandler,
  options: ProcessCrudTransactionOptions,
): Promise<ProcessedTransactionResult> {
  if (!isRecordObject(transaction) || !Array.isArray(transaction.entries)) {
    throw new TransactionNotProcessableError(
      'invalid-transaction',
      'A transação deve ser um objeto com a lista de entradas CRUD.',
    )
  }
  if (typeof transaction.complete !== 'function') {
    throw new TransactionNotProcessableError(
      'invalid-transaction',
      'A transação deve expor complete() para poder ser confirmada.',
    )
  }
  if (transaction.entries.length === 0) {
    throw new TransactionNotProcessableError(
      'empty-transaction',
      'Transação vazia não tem identidade nem pode ser processada.',
    )
  }
  if (typeof handler !== 'function') {
    throw new TransactionNotProcessableError(
      'invalid-transaction',
      'O handler de upload deve ser uma função.',
    )
  }

  // Forma mínima de cada entrada, antes de qualquer resolução ou chamada.
  const entries = transaction.entries
  for (let index = 0; index < entries.length; index += 1) {
    const entry: unknown = entries[index]
    if (!isRecordObject(entry)) {
      throw new TransactionNotProcessableError(
        'invalid-entry',
        `Entrada ${index} da transação não é um objeto CRUD válido.`,
        { entryIndex: index },
      )
    }
    if (!nonBlank(entry.id) || !nonBlank(entry.table)) {
      throw new TransactionNotProcessableError(
        'invalid-entry',
        `Entrada ${index} sem id ou table válidos.`,
        { entryIndex: index },
      )
    }
    if (typeof entry.op !== 'string' || !SDK_CRUD_OPS.has(entry.op)) {
      throw new TransactionNotProcessableError(
        'invalid-entry',
        `Entrada ${index} com op inválido (${String(entry.op)}); esperado PUT, PATCH ou DELETE (SDK 2.7.2).`,
        { entryIndex: index },
      )
    }
  }

  // Identidade: userId + powersyncClientId + clientIds NA ORDEM entregue.
  let identity: ReturnType<typeof validateOperationIdentityInput>
  let operationId: string
  try {
    identity = validateOperationIdentityInput({
      userId: options.identityContext.userId,
      powersyncClientId: options.identityContext.powersyncClientId,
      crudClientIds: entries.map((entry) => entry.clientId),
    })
    operationId = deriveOperationId(identity)
  } catch (error) {
    if (error instanceof OperationIdentityValidationError) {
      throw new TransactionNotProcessableError(
        'invalid-identity',
        `Identidade da operação inválida: ${error.message}`,
        { cause: error },
      )
    }
    throw error
  }

  // Snapshot imutável ANTES de resolver/enviar: nem o resolver nem o
  // handler recebem referências aos objetos originais.
  const snapshotEntries = snapshotCrudEntries(entries)

  // Espaço único: resolvido para TODAS as entradas antes de enviar/confirmar.
  const resolveEntrySpace =
    options.resolveEntrySpace ?? resolveSpaceIdFromCrudEntry
  const distinctSpaceIds: string[] = []
  for (let index = 0; index < snapshotEntries.length; index += 1) {
    let resolution: SpaceResolution
    try {
      resolution = normalizeSpaceResolution(
        await resolveEntrySpace(snapshotEntries[index]!),
      )
    } catch (error) {
      throw new TransactionNotProcessableError(
        'undetermined-space',
        `Não foi possível determinar o espaço da entrada ${index} (resolver falhou); transação não confirmada.`,
        { entryIndex: index, cause: error },
      )
    }
    if (resolution.status === 'undetermined') {
      throw new TransactionNotProcessableError(
        'undetermined-space',
        `Espaço indeterminado na entrada ${index} (${resolution.reason}); transação não confirmada.`,
        { entryIndex: index },
      )
    }
    if (!distinctSpaceIds.includes(resolution.spaceId)) {
      distinctSpaceIds.push(resolution.spaceId)
    }
  }
  if (distinctSpaceIds.length !== 1) {
    throw new TransactionNotProcessableError(
      'multiple-spaces',
      `Transação pertence a múltiplos espaços (${distinctSpaceIds.join(', ')}); ` +
        'complete() descartaria a transação inteira, portanto ela não é confirmada.',
      { spaceIds: distinctSpaceIds },
    )
  }
  const spaceId = distinctSpaceIds[0]!

  // Uma única chamada, com a transação inteira, preservando a ordem.
  const request: UploadTransactionRequest = {
    operationId,
    identity: {
      userId: identity.userId,
      powersyncClientId: identity.powersyncClientId,
      crudClientIds: Object.freeze([...identity.crudClientIds]),
    },
    spaceId,
    entries: snapshotEntries,
    transactionId: transaction.transactionId ?? null,
  }

  let outcome: unknown
  try {
    outcome = await handler(request)
  } catch (error) {
    if (error instanceof TransientUploadError) {
      throw error
    }
    throw new TransientUploadError(
      'Falha ao enviar a transação ao backend; a transação permanece na fila para retentativa.',
      { cause: error },
    )
  }

  if (!isBackendDefinitiveOutcome(outcome)) {
    throw new TransientUploadError(
      'Resposta desconhecida ou malformada do backend; sem resposta definitiva válida a transação não é confirmada.',
    )
  }
  if (outcome.operationId !== operationId) {
    throw new TransientUploadError(
      `Resposta do backend para outra operação (${outcome.operationId}); a transação não é confirmada.`,
    )
  }

  // Guarda de "no máximo uma vez", exercida exatamente neste ponto.
  let completeAttempted = false
  const completeOnce = async (): Promise<void> => {
    if (completeAttempted) {
      throw new TransientUploadError('complete() já foi tentado para esta transação.')
    }
    completeAttempted = true
    await transaction.complete()
  }

  if (outcome.kind === 'permanent-rejection') {
    // Sem registro explícito e bem-sucedido, NÃO há confirmação: a
    // rejeição definitiva não pode virar descarte silencioso da fila.
    if (!options.onPermanentRejection) {
      throw new TransientUploadError(
        'Rejeição permanente sem mecanismo de registro disponível (onPermanentRejection ausente); a transação é preservada na fila.',
      )
    }
    const recorder = options.onPermanentRejection
    try {
      await recorder({
        operationId,
        spaceId,
        code: outcome.code,
        ...(outcome.message !== undefined ? { message: outcome.message } : {}),
        entryCount: entries.length,
        crudClientIds: request.identity.crudClientIds,
        transactionId: request.transactionId,
      })
    } catch (error) {
      if (error instanceof TransientUploadError) {
        throw error
      }
      throw new TransientUploadError(
        'Falha ao registrar a rejeição permanente; a transação não é confirmada e será retentada.',
        { cause: error },
      )
    }
    try {
      await completeOnce()
    } catch (error) {
      if (error instanceof TransientUploadError) throw error
      throw new TransientUploadError('complete() falhou após rejeição permanente.', {
        cause: error,
      })
    }
    return {
      status: 'permanent-rejection',
      operationId,
      spaceId,
      code: outcome.code,
      entryCount: entries.length,
      completed: true,
    }
  }

  try {
    await completeOnce()
  } catch (error) {
    if (error instanceof TransientUploadError) throw error
    throw new TransientUploadError(
      'complete() falhou após aceitação do servidor; a retentativa reutilizará o mesmo operation_id.',
      { cause: error },
    )
  }
  return {
    status: 'accepted',
    operationId,
    spaceId,
    entryCount: entries.length,
    completed: true,
  }
}
