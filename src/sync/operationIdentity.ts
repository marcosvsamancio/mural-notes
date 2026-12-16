/**
 * Tarefa 7.9.2 — identidade determinística de uma operação (transação CRUD).
 *
 * Módulo ISOLADO: não é importado pelo fluxo real de sincronização, não ativa
 * nenhum uploader e não faz chamadas de rede. A hipótese validada na Tarefa
 * 7.9.1 (`docs/RELATORIO_IDENTIDADE_OPERACOES_TAREFA_7_9_1.md`) é:
 *
 *   (user_id, powersync_client_id, lista ordenada de CrudEntry.clientId)
 *
 * com `transactionId` apenas como metadado — ele NUNCA entra nesta identidade
 * (é nulo para filas sem transação explícita e reinicia em cada banco novo).
 *
 * ## Algoritmo (versão 1)
 *
 * 1. Validação estrita dos componentes (ver `validateOperationIdentityInput`).
 * 2. Canonicalização inequívoca com separação de domínio e versionamento:
 *
 *      mural-compartilhado/operation-identity/v1
 *      <len:userId>:<userId>
 *      <len:powersyncClientId>:<powersyncClientId>
 *      <count>:[<id1>,<id2>,...]
 *
 *    Linhas unidas por `\n` (U+000A), codificadas em UTF-8. `<len:x>` é o
 *    comprimento em BYTES UTF-8 de `x` (decimal ASCII, sem sinal e sem zeros
 *    à esquerda). Os ids são inteiros positivos seguros em decimal canônico
 *    (`String(n)`), EXATAMENTE na ordem recebida — nunca ordenados.
 *
 *    Por que é inequívoco: o prefixo de comprimento fixa a fronteira de cada
 *    string variável mesmo se ela contiver `\n`, `:`, `[` etc.; e a lista é
 *    delimitada por `[ ]` e `,`, com números em decimal canônico, portanto
 *    `[1,23]` e `[12,3]` produzem textos diferentes. Não há concatenação
 *    ingênua de números nem de strings sem fronteira conhecida.
 *
 * 3. SHA-256 sobre os bytes UTF-8 da forma canônica (implementação pura
 *    abaixo, sem dependências e SEM `crypto.subtle`: aquela API é assíncrona
 *    e exige contexto seguro, o que tornaria esta derivação — que deve ser
 *    uma função pura e síncrona dos seus argumentos — indisponível em
 *    origens não seguras e mais difícil de testar de forma idêntica no
 *    navegador e no Node; o algoritmo é o SHA-256 padrão, reproduzível em
 *    qualquer linguagem para o futuro endpoint servidor).
 * 4. UUID versão 8 (RFC 9562, algoritmo personalizado): tomam-se os primeiros
 *    128 bits do hash e ajustam-se apenas versão e variante:
 *      - byte 6: `(b & 0x0f) | 0x80`  (versão 8 = `1000`)
 *      - byte 8: `(b & 0x3f) | 0x80`  (variante RFC 9562 = `10xx`)
 *    Formato textual: 8-4-4-4-12 hex minúsculo.
 *
 * ## Limites de colisão (teóricos)
 *
 * A truncatura para 128 bits com 6 bits fixos (versão/variante) deixa 122 bits
 * derivados do hash. Pelo paradoxo do aniversário, uma colisão entre
 * identidades DISTINTAS passa a ser provável apenas na ordem de ~2^61
 * operações distintas (SHA-256 truncado: ~2^64); é um limite genérico de
 * qualquer UUID de 128 bits, não uma garantia de unicidade absoluta. Na
 * prática a chave de `mutation_receipts` é `(actor_id, operation_id)` e o
 * `user_id` já integra a identidade derivada, o que reduz ainda mais a
 * superfície. Colisão aqui significaria apenas deduplicação indevida de uma
 * operação distinta no mesmo escopo — risco aceito e documentado, idêntico
 * ao de qualquer derivação hash→UUID.
 *
 * ## Evolução
 *
 * Mudar qualquer parte (domínio, versão, canonicalização, truncatura, hash)
 * exige NOVA versão (`v2`, `OPERATION_ID_ALGORITHM_VERSION = 2`): o domínio
 * versionado garante que valores v1 e v2 para a mesma entrada não colidam
 * acidentalmente. Os vetores fixos nos testes detectam mudanças silenciosas.
 */

/** Componentes da identidade composta validada na Tarefa 7.9.1. */
export interface OperationIdentityInput {
  /** Identidade autenticada do usuário (no servidor deve ser o `sub` do JWT). */
  userId: string
  /** Identificador retornado por `PowerSyncDatabase.getClientId()`. */
  powersyncClientId: string
  /**
   * `CrudEntry.clientId` da transação, NA ORDEM ENTREGUE pelo PowerSync.
   * A ordem é significativa: `[1, 2]` e `[2, 1]` são operações diferentes.
   */
  crudClientIds: readonly number[]
}

/** Versão atual do algoritmo de derivação (refletida no domínio canônico). */
export const OPERATION_ID_ALGORITHM_VERSION = 1 as const

/**
 * Separação de domínio + versão, na forma de texto: primeira linha da
 * representação canônica. Alterações futuras devem incrementar a versão
 * aqui (e em `OPERATION_ID_ALGORITHM_VERSION`), nunca reutilizar `v1`.
 */
export const OPERATION_ID_DOMAIN = 'mural-compartilhado/operation-identity/v1' as const

export type OperationIdentityValidationCode =
  | 'invalid_input'
  | 'empty_user_id'
  | 'empty_powersync_client_id'
  | 'malformed_string'
  | 'empty_crud_client_ids'
  | 'invalid_crud_client_id'

export class OperationIdentityValidationError extends Error {
  readonly code: OperationIdentityValidationCode

  constructor(code: OperationIdentityValidationCode, message: string) {
    super(message)
    this.name = 'OperationIdentityValidationError'
    this.code = code
  }
}

function isNonBlankString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

/**
 * `true` se a string contém surrogate UTF-16 isolado (alto sem baixo logo
 * depois, ou baixo sem alto antes). `TextEncoder` substituiria cada um por
 * U+FFFD, fazendo strings JS distintas colidirem em UTF-8 — por isso essas
 * strings são REJEITADAS, nunca codificadas. Pares alto+baixo válidos
 * (ex.: emoji) passam intactos, e o algoritmo/vetores para entradas válidas
 * não mudam.
 */
function hasLoneSurrogate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1)
      if (!(next >= 0xdc00 && next <= 0xdfff)) {
        return true
      }
      index += 1 // consome o par válido
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true
    }
  }
  return false
}

/**
 * Valida (inclusive em runtime, para chamadores JS/fronteiras) e copia a
 * identidade. Strings são preservadas EXATAMENTE como recebidas — sem trim,
 * sem case-folding, sem validação de formato UUID: `userId` e
 * `powersyncClientId` são tratados como opacos; apenas vazios ou só com
 * espaços são rejeitados. Strings com surrogate UTF-16 isolado também são
 * rejeitadas (`malformed_string`), pois o `TextEncoder` as converteria para
 * U+FFFD e duas entradas distintas colidiriam. A lista é copiada preservando
 * a ordem.
 */
export function validateOperationIdentityInput(
  input: unknown,
): { userId: string; powersyncClientId: string; crudClientIds: number[] } {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new OperationIdentityValidationError(
      'invalid_input',
      'A identidade da operação deve ser um objeto com userId, powersyncClientId e crudClientIds.',
    )
  }

  const candidate = input as Record<string, unknown>

  if (!isNonBlankString(candidate.userId)) {
    throw new OperationIdentityValidationError(
      'empty_user_id',
      'userId deve ser uma string não vazia (e não apenas espaços).',
    )
  }
  if (!isNonBlankString(candidate.powersyncClientId)) {
    throw new OperationIdentityValidationError(
      'empty_powersync_client_id',
      'powersyncClientId deve ser uma string não vazia (e não apenas espaços).',
    )
  }
  if (hasLoneSurrogate(candidate.userId)) {
    throw new OperationIdentityValidationError(
      'malformed_string',
      'userId contém surrogate UTF-16 isolado e não tem codificação UTF-8 fiel.',
    )
  }
  if (hasLoneSurrogate(candidate.powersyncClientId)) {
    throw new OperationIdentityValidationError(
      'malformed_string',
      'powersyncClientId contém surrogate UTF-16 isolado e não tem codificação UTF-8 fiel.',
    )
  }
  if (!Array.isArray(candidate.crudClientIds) || candidate.crudClientIds.length === 0) {
    throw new OperationIdentityValidationError(
      'empty_crud_client_ids',
      'crudClientIds deve ser uma lista não vazia de identificadores.',
    )
  }

  const crudClientIds: number[] = []
  for (const clientId of candidate.crudClientIds) {
    if (
      typeof clientId !== 'number' ||
      !Number.isSafeInteger(clientId) ||
      clientId <= 0
    ) {
      throw new OperationIdentityValidationError(
        'invalid_crud_client_id',
        `Todo crudClientId deve ser inteiro positivo seguro para JavaScript; recebido: ${String(clientId)}.`,
      )
    }
    crudClientIds.push(clientId)
  }

  return {
    userId: candidate.userId,
    powersyncClientId: candidate.powersyncClientId,
    crudClientIds,
  }
}

function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).length
}

/**
 * Representação canônica textual (antes do hash). Exportada para que testes
 * e uma futura implementação no servidor pinem exatamente o mesmo formato.
 */
export function canonicalOperationIdentity(
  input: OperationIdentityInput,
): string {
  const valid = validateOperationIdentityInput(input)
  return [
    OPERATION_ID_DOMAIN,
    `${utf8ByteLength(valid.userId)}:${valid.userId}`,
    `${utf8ByteLength(valid.powersyncClientId)}:${valid.powersyncClientId}`,
    `${valid.crudClientIds.length}:[${valid.crudClientIds.map(String).join(',')}]`,
  ].join('\n')
}

/* ------------------------------------------------------------------ */
/* SHA-256 (FIPS 180-4) — implementação pura, sem dependências.       */
/* Exportada como `sha256Hex` para vetores conhecidos e paridade com  */
/* uma futura implementação no servidor; não é uma API de segurança   */
/* de propósito geral além desta derivação.                           */
/* ------------------------------------------------------------------ */

const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
  0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
  0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
  0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
] as const

function rightRotate(value: number, bits: number): number {
  return (value >>> bits) | (value << (32 - bits))
}

/** Digest SHA-256 dos bytes, como 32 bytes. */
export function sha256Digest(data: Uint8Array): Uint8Array {
  const runningHash = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c,
    0x1f83d9ab, 0x5be0cd19,
  ]

  // Padding FIPS 180-4: 0x80, zeros até restarem 8 bytes, comprimento em bits.
  const bitLength = data.length * 8
  const paddedLength = Math.ceil((data.length + 1 + 8) / 64) * 64
  const padded = new Uint8Array(paddedLength)
  padded.set(data)
  padded[data.length] = 0x80
  const view = new DataView(padded.buffer)
  // Mensagens desta aplicação são curtas; ainda assim o comprimento de 64
  // bits é escrito corretamente (parte alta pode ser 0 para < 2^29 bytes).
  view.setUint32(paddedLength - 8, Math.floor(bitLength / 0x100000000))
  view.setUint32(paddedLength - 4, bitLength >>> 0)

  const words = new Int32Array(64)

  for (let blockStart = 0; blockStart < paddedLength; blockStart += 64) {
    for (let i = 0; i < 16; i += 1) {
      words[i] = view.getInt32(blockStart + i * 4)
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 =
        rightRotate(words[i - 15]!, 7) ^
        rightRotate(words[i - 15]!, 18) ^
        (words[i - 15]! >>> 3)
      const s1 =
        rightRotate(words[i - 2]!, 17) ^
        rightRotate(words[i - 2]!, 19) ^
        (words[i - 2]! >>> 10)
      words[i] = (words[i - 16]! + s0 + words[i - 7]! + s1) | 0
    }

    let [a, b, c, d, e, f, g, h] = runningHash as unknown as number[]
    for (let i = 0; i < 64; i += 1) {
      const sum1 =
        rightRotate(e!, 6) ^ rightRotate(e!, 11) ^ rightRotate(e!, 25)
      const choose = (e! & f!) ^ (~e! & g!)
      const temp1 = (h! + sum1 + choose + SHA256_K[i]! + words[i]!) | 0
      const sum0 =
        rightRotate(a!, 2) ^ rightRotate(a!, 13) ^ rightRotate(a!, 22)
      const majority = (a! & b!) ^ (a! & c!) ^ (b! & c!)
      const temp2 = (sum0 + majority) | 0

      h = g
      g = f
      f = e
      e = (d! + temp1) | 0
      d = c
      c = b
      b = a
      a = (temp1 + temp2) | 0
    }

    runningHash[0] = (runningHash[0]! + a!) | 0
    runningHash[1] = (runningHash[1]! + b!) | 0
    runningHash[2] = (runningHash[2]! + c!) | 0
    runningHash[3] = (runningHash[3]! + d!) | 0
    runningHash[4] = (runningHash[4]! + e!) | 0
    runningHash[5] = (runningHash[5]! + f!) | 0
    runningHash[6] = (runningHash[6]! + g!) | 0
    runningHash[7] = (runningHash[7]! + h!) | 0
  }

  const digest = new Uint8Array(32)
  const digestView = new DataView(digest.buffer)
  runningHash.forEach((word, index) => {
    digestView.setInt32(index * 4, word)
  })
  return digest
}

/** Hex minúsculo do SHA-256 de um texto (UTF-8) ou de bytes. */
export function sha256Hex(data: string | Uint8Array): string {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data
  return [...sha256Digest(bytes)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
}

function formatUuidV8(first16Bytes: Uint8Array): string {
  const bytes = Uint8Array.from(first16Bytes.subarray(0, 16))
  bytes[6] = (bytes[6]! & 0x0f) | 0x80 // versão 8 (RFC 9562 §5.8)
  bytes[8] = (bytes[8]! & 0x3f) | 0x80 // variante RFC 9562 (§4.1)
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/**
 * Deriva o `operation_id` (UUID v8 determinístico) da identidade composta.
 *
 * Função pura: os mesmos componentes produzem sempre o mesmo UUID, em
 * qualquer ambiente, sem relógio, aleatoriedade ou estado. Lança
 * `OperationIdentityValidationError` para entradas inválidas.
 */
export function deriveOperationId(input: OperationIdentityInput): string {
  const canonical = canonicalOperationIdentity(input)
  const digest = sha256Digest(new TextEncoder().encode(canonical))
  return formatUuidV8(digest)
}
