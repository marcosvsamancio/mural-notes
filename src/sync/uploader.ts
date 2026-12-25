import type { CrudTransaction } from '@powersync/web'
import {
  resolveSupabaseConfig,
  tryGetSupabaseClient,
} from '../auth/supabaseClient'
import {
  TransientUploadError,
  TransactionNotProcessableError,
  processCrudTransaction,
  toProcessableCrudTransaction,
  type BackendDefinitiveOutcome,
  type CrudEntryInput,
  type UploadTransactionHandler,
} from './uploaderContract'
import {
  captureTransaction,
  deserializeProblemValue,
  getQuarantineById,
  persistQuarantine,
  persistRejection,
  recordDiagnostic,
  setQuarantineStatus,
  setRejectionStatus,
  type CapturedTransaction,
  type UploadProblemDb,
} from './uploadProblems'

/**
 * Tarefa 7.9.8 — loop do uploader PowerSync (primeira fatia funcional).
 *
 * Para cada transação de `getNextCrudTransaction()`:
 * snapshot/espaço/identidade pelo contrato (7.9.2), envio autenticado ao
 * endpoint, resposta validada integralmente, e `complete()` **somente**
 * nos caminhos definitivos da matriz da 7.9.6 §5:
 *   aceita/já-processada → complete;
 *   rejeição permanente → recorder persistido (com conteúdo) e só então complete;
 *   estrutural local → quarentena T1/T2 persistida e verificada, então complete;
 *   transitória/autenticação/malformada/T3/T4 → lança erro, fila preservada.
 *
 * Nunca usa `getCrudBatch`/`completeData` nem limpa a fila.
 */

export interface UploaderDatabase extends UploadProblemDb {
  getNextCrudTransaction: () => Promise<CrudTransaction | null>
  getClientId: () => Promise<string>
}

/**
 * Mapeia o formato wire do endpoint (`{status: 'accepted' |
 * 'permanent-rejection', operationId, ...}`) para o contrato interno
 * (`{kind: ...}`). Qualquer outra forma — incluindo `operationId`
 * divergente — devolve `null` (tratado como transitório pelo handler).
 */
function mapWireOutcome(
  body: unknown,
  expectedOperationId: string,
): BackendDefinitiveOutcome | null {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return null
  }
  const wire = body as Record<string, unknown>
  if (wire.operationId !== expectedOperationId) return null
  if (wire.status === 'accepted') {
    if (
      wire.alreadyProcessed !== undefined &&
      typeof wire.alreadyProcessed !== 'boolean'
    ) {
      return null
    }
    return {
      kind: 'accepted',
      operationId: expectedOperationId,
      ...(typeof wire.alreadyProcessed === 'boolean'
        ? { alreadyProcessed: wire.alreadyProcessed }
        : {}),
    }
  }
  if (wire.status === 'permanent-rejection') {
    if (typeof wire.code !== 'string' || wire.code.trim().length === 0) {
      return null
    }
    return {
      kind: 'permanent-rejection',
      operationId: expectedOperationId,
      code: wire.code,
      ...(typeof wire.message === 'string' ? { message: wire.message } : {}),
    }
  }
  return null
}

export interface UploadHandlerOptions {
  endpoint: string
  /** Chave pública (anon/publishable) para o header `apikey` do Supabase. */
  apiKey: string
  getAccessToken: () => Promise<string>
  fetchFn?: typeof fetch
}

/**
 * Handler HTTP: serializa a transação (Alternativa A — componentes +
 * operation_id), autentica com o JWT da sessão e classifica a resposta:
 * 2xx definitivo validado → desfecho; 400 com corpo definitivo → desfecho;
 * 401/5xx/rede/corpo inválido → `TransientUploadError` (nunca completa).
 */
export function createUploadHandler(
  options: UploadHandlerOptions,
): UploadTransactionHandler {
  const fetchFn = options.fetchFn ?? fetch
  return async (request) => {
    const token = await options.getAccessToken()
    let response: Response
    try {
      response = await fetchFn(options.endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          apikey: options.apiKey,
        },
        body: JSON.stringify({
          operationId: request.operationId,
          powersyncClientId: request.identity.powersyncClientId,
          crudClientIds: [...request.identity.crudClientIds],
          routingSpaceId: request.spaceId,
          entries: request.entries.map((entry) => ({
            clientId: entry.clientId,
            id: entry.id,
            op: entry.op,
            table: entry.table,
            ...(entry.opData !== undefined
              ? { opData: toServerData(entry.table, entry.opData) }
              : {}),
            ...(entry.previousValues !== undefined
              ? { previousValues: entry.previousValues }
              : {}),
            ...(entry.metadata !== undefined ? { metadata: entry.metadata } : {}),
          })),
        }),
      })
    } catch (error) {
      throw new TransientUploadError(
        'Falha de rede ao enviar a transação; a fila é preservada.',
        { cause: error },
      )
    }

    let body: unknown = null
    try {
      body = await response.json()
    } catch {
      // Corpo não-JSON permanece null e cai na classificação transitória.
    }
    const definitive = mapWireOutcome(body, request.operationId)

    if ((response.ok || response.status === 400) && definitive !== null) {
      return definitive
    }
    if (response.status === 401) {
      throw new TransientUploadError(
        'Sessão inválida ou expirada; a fila é preservada até reautenticar.',
      )
    }
    throw new TransientUploadError(
      `Resposta incompatível do endpoint (HTTP ${response.status}); a fila é preservada.`,
    )
  }
}

/**
 * Handler padrão do aplicativo: endpoint `upload-crud` do projeto Supabase
 * configurado, com o JWT da sessão Supabase vigente a cada envio.
 * Devolve `null` quando o Supabase não está configurado (download-only).
 */
export function tryCreateDefaultUploadHandler(): UploadTransactionHandler | null {
  try {
    const config = resolveSupabaseConfig(import.meta.env)
    const { client } = tryGetSupabaseClient()
    if (!client) return null
    const supabase = client
    return createUploadHandler({
      endpoint: `${config.url.replace(/\/$/, '')}/functions/v1/upload-crud`,
      apiKey: config.anonKey,
      getAccessToken: async () => {
        const { data, error } = await supabase.auth.getSession()
        const token = data.session?.access_token
        if (error || !token) {
          throw new Error('Sem sessão Supabase válida para o upload.')
        }
        return token
      },
    })
  } catch {
    return null
  }
}

export interface UploaderResult {
  processed: number
  quarantined: number
  rejected: number
}

interface LoopOptions {
  database: UploaderDatabase
  userId: string
  handler: UploadTransactionHandler
  abort?: AbortSignal
}

function entriesOf(tx: CrudTransaction): unknown[] {
  return tx.crud as unknown[]
}

async function quarantineAndComplete(args: {
  database: UploaderDatabase
  tx: CrudTransaction
  error: TransactionNotProcessableError
  userId: string
  powersyncClientId: string | null
}): Promise<boolean> {
  const { database, tx, error, userId, powersyncClientId } = args
  let captured: CapturedTransaction
  try {
    captured = captureTransaction(entriesOf(tx), {
      userId,
      powersyncClientId: powersyncClientId ?? '',
    })
  } catch (captureError) {
    // T3 por conteúdo não serializável: diagnóstico sem conteúdo, sem complete.
    try {
      await recordDiagnostic(database, {
        reason: error.reason,
        detail: `extração não preservável: ${String(
          captureError instanceof Error ? captureError.message : captureError,
        )}`,
      })
    } catch {
      // Nem o diagnóstico persistiu: ainda assim preservamos a fila abaixo.
    }
    throw new TransientUploadError(
      'Transação não preservável para quarentena; a fila permanece bloqueada.',
      { cause: error },
    )
  }

  try {
    await persistQuarantine(database, captured, {
      reason: error.reason,
      detail: error.message,
      userId,
      powersyncClientId,
      transactionId: tx.transactionId ?? null,
    })
  } catch (persistError) {
    // T4: falha da própria persistência — nunca completar.
    throw new TransientUploadError(
      'Falha ao persistir a quarentena; a fila é preservada para nova tentativa.',
      { cause: persistError },
    )
  }
  await tx.complete()
  return true
}

/**
 * Drena a fila enquanto houver transações processáveis. Lança
 * `TransientUploadError` (ou o erro estrutural T3) ao primeiro problema
 * transitório — o SDK retentará o ciclo depois, com a mesma identidade.
 */
export async function runUploadLoop(options: LoopOptions): Promise<UploaderResult> {
  const { database, userId, handler, abort } = options
  let processed = 0
  let quarantined = 0
  let rejected = 0

  let powersyncClientId: string | null = null
  try {
    powersyncClientId = await database.getClientId()
  } catch (error) {
    throw new TransientUploadError(
      'Não foi possível obter o identificador do banco local; a fila é preservada.',
      { cause: error },
    )
  }

  for (;;) {
    if (abort?.aborted) {
      throw new Error('Upload interrompido (abort signal).')
    }
    let tx: CrudTransaction | null
    try {
      tx = await database.getNextCrudTransaction()
    } catch (error) {
      // T3: a própria leitura lançou (ex.: fila corrompida). Sem objeto-
      // transação não há o que completar: registra o diagnóstico possível
      // e preserva a fila lançando erro (o SDK retentará depois).
      try {
        await recordDiagnostic(database, {
          reason: 'unpreservable-transaction',
          detail: error instanceof Error ? error.message : String(error),
        })
      } catch {
        // Diagnóstico também falhou: a preservação da fila prevalece.
      }
      throw new TransientUploadError(
        'Transação não obtível do SDK; a fila permanece bloqueada e preservada.',
        { cause: error },
      )
    }
    if (!tx) break

    const currentTx = tx
    try {
      const result = await processCrudTransaction(
        toProcessableCrudTransaction(currentTx),
        handler,
        {
          identityContext: { userId, powersyncClientId },
          onPermanentRejection: async (record) => {
            const captured = captureTransaction(entriesOf(currentTx), {
              userId,
              powersyncClientId,
            })
            await persistRejection(database, {
              operationId: record.operationId,
              code: record.code,
              ...(record.message !== undefined ? { message: record.message } : {}),
              spaceId: record.spaceId,
              transactionId: record.transactionId,
              captured,
            })
          },
        },
      )
      processed += 1
      if (result.status === 'permanent-rejection') rejected += 1
    } catch (error) {
      if (error instanceof TransactionNotProcessableError) {
        await quarantineAndComplete({
          database,
          tx: currentTx,
          error,
          userId,
          powersyncClientId,
        })
        quarantined += 1
        continue
      }
      throw error
    }
  }

  return { processed, quarantined, rejected }
}

/** Ponto de integração com o `connect()` do SDK (`UploadOptions.upload`). */
export function createMutationUploader(options: {
  database: UploaderDatabase
  userId: string
  handler: UploadTransactionHandler
}): (uploadOptions?: { abort?: AbortSignal }) => Promise<void> {
  return async (uploadOptions) => {
    await runUploadLoop({
      database: options.database,
      userId: options.userId,
      handler: options.handler,
      ...(uploadOptions?.abort ? { abort: uploadOptions.abort } : {}),
    })
  }
}

/* --------------------- reprocessamento explícito --------------------- */

function entriesFromStored(
  entriesJson: string | null,
): CrudEntryInput[] | null {
  if (entriesJson === null) return null
  const decoded = deserializeProblemValue(entriesJson)
  if (!Array.isArray(decoded)) return null
  return decoded as CrudEntryInput[]
}

export type ReprocessOutcome =
  | { status: 'accepted'; operationId: string }
  | { status: 'permanent-rejection'; operationId: string; code: string }
  | { status: 'still-invalid'; reason: string }

/**
 * Reprocessa uma ocorrência em quarentena (T1/T2) reconstruindo a transação
 * a partir da cópia validada e submetendo-a ao caminho normal — sem gerar
 * entrada nova na fila do SDK e sem efeitos duplicados (o endpoint é
 * idempotente pelo mesmo `operation_id`). Falha estrutural persistente
 * (ex.: troca de `space_id`) é devolvida como `still-invalid`, sem envio.
 */
export async function reprocessQuarantine(
  database: UploaderDatabase,
  quarantineId: string,
  handler: UploadTransactionHandler,
  userId: string,
): Promise<ReprocessOutcome> {
  const row = await getQuarantineById(database, quarantineId)
  if (!row) throw new Error(`Quarentena ${quarantineId} não encontrada.`)
  if (row.entries_json === null) {
    return { status: 'still-invalid', reason: 'blocked-unpreservable' }
  }
  const entries = entriesFromStored(row.entries_json)
  if (!entries || entries.length === 0) {
    return { status: 'still-invalid', reason: 'invalid-entry' }
  }
  const powersyncClientId = row.powersync_client_id ?? (await database.getClientId())
  let result
  try {
    result = await processCrudTransaction(
      { entries, transactionId: row.transaction_id, complete: async () => undefined },
      handler,
      {
        identityContext: { userId, powersyncClientId },
        onPermanentRejection: async (record) => {
          const captured = captureTransaction(entries as unknown[], {
            userId,
            powersyncClientId,
          })
          await persistRejection(database, {
            operationId: record.operationId,
            code: record.code,
            ...(record.message !== undefined ? { message: record.message } : {}),
            spaceId: record.spaceId,
            transactionId: record.transactionId,
            captured,
          })
        },
      },
    )
  } catch (error) {
    if (error instanceof TransactionNotProcessableError) {
      return { status: 'still-invalid', reason: error.reason }
    }
    throw error
  }
  await setQuarantineStatus(database, quarantineId, 'reprocessed')
  return result.status === 'accepted'
    ? { status: 'accepted', operationId: result.operationId }
    : {
        status: 'permanent-rejection',
        operationId: result.operationId,
        code: result.code,
      }
}

/** Reprocessa um registro de rejeição permanente (dependente recuperado). */
export async function reprocessRejection(
  database: UploadProblemDb & { getClientId: () => Promise<string> },
  rejectionId: string,
  handler: UploadTransactionHandler,
  userId: string,
): Promise<ReprocessOutcome> {
  const rows = await database.getAll<{
    id: string
    operation_id: string | null
    entries_json: string | null
    transaction_id: number | null
    crud_client_ids: string | null
  }>(
    'SELECT * FROM upload_rejection_records WHERE id = ?',
    [rejectionId],
  )
  const row = rows[0]
  if (!row) throw new Error(`Rejeição ${rejectionId} não encontrada.`)
  const entries = entriesFromStored(row.entries_json)
  if (!entries || entries.length === 0) {
    return { status: 'still-invalid', reason: 'invalid-entry' }
  }
  let result
  try {
    result = await processCrudTransaction(
      { entries, transactionId: row.transaction_id, complete: async () => undefined },
      handler,
      {
        identityContext: {
          userId,
          powersyncClientId: await database.getClientId(),
        },
        onPermanentRejection: async (record) => {
          const captured = captureTransaction(entries as unknown[], {
            userId,
            powersyncClientId: await database.getClientId(),
          })
          await persistRejection(database, {
            operationId: record.operationId,
            code: record.code,
            ...(record.message !== undefined ? { message: record.message } : {}),
            spaceId: record.spaceId,
            transactionId: record.transactionId,
            captured,
          })
        },
      },
    )
  } catch (error) {
    if (error instanceof TransactionNotProcessableError) {
      return { status: 'still-invalid', reason: error.reason }
    }
    throw error
  }
  await setRejectionStatus(database, rejectionId, 'resolved')
  return result.status === 'accepted'
    ? { status: 'accepted', operationId: result.operationId }
    : {
        status: 'permanent-rejection',
        operationId: result.operationId,
        code: result.code,
      }
}

/** O SQLite guarda booleanos como 0/1; o servidor exige boolean em JSON. */
export function toServerData(
  table: string,
  data: Record<string, unknown>,
): Record<string, unknown> {
  const columns: string[] =
    { card_list_items: ['is_checked'], cards: ['is_pinned', 'is_priority'] }[table] ?? []
  const out = { ...data }
  for (const column of columns) {
    if (typeof out[column] === 'number') out[column] = out[column] !== 0
  }
  return out
}
