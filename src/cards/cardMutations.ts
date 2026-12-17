/**
 * Escrita local de cartões pela API pública do PowerSync (Tarefa 8.2).
 *
 * Estes são os únicos caminhos de escrita de `cards` do aplicativo: o SDK
 * grava no SQLite OPFS e enfileira a operação CRUD para o uploader já
 * integrado. Nenhuma escrita vai direto ao Supabase/endpoint.
 *
 * Campos: somente os que existem no schema/POC atual (`type`, `title`,
 * `body`, `space_id`, `created_by`, timestamps). Tipos além de texto
 * (lista/link/evento) dependem de tabelas filhas ainda não implementadas
 * e não são oferecidos aqui.
 */

export interface CardDatabase {
  execute: (sql: string, parameters?: unknown[]) => Promise<unknown>
}

export interface CardDraftInput {
  spaceId: string
  title: string
  body: string
  userId: string
}

export interface CardEditInput {
  title: string
  body: string
}

/** Limite do servidor para `cards.title` na POC (CHECK <= 200). */
export const CARD_TITLE_MAX_LENGTH = 200

/** Limite do servidor para `cards.body`. */
export const CARD_BODY_MAX_LENGTH = 20000

export function validateCardBody(body: string): string | null {
  return [...body].length > CARD_BODY_MAX_LENGTH
    ? 'O conteúdo deve ter no máximo 20.000 caracteres.'
    : null
}

export function validateCardTitle(title: string): string | null {
  const trimmed = title.trim()
  if (!trimmed) return 'Informe um título para o cartão.'
  if ([...trimmed].length > CARD_TITLE_MAX_LENGTH) {
    return `O título deve ter no máximo ${CARD_TITLE_MAX_LENGTH} caracteres.`
  }
  return null
}

export function validateCardDraft(input: {
  title: string
  spaceId: string
  body?: string
}): string | null {
  const contentError =
    validateCardTitle(input.title) ?? validateCardBody(input.body ?? '')
  if (contentError) return contentError
  if (!input.spaceId.trim()) return 'Selecione um espaço válido.'
  return null
}

function nowIso(): string {
  return new Date().toISOString()
}

/** Cria um cartão de texto no espaço informado; devolve o id gerado. */
export async function createCard(
  database: CardDatabase,
  input: CardDraftInput,
): Promise<string> {
  const validationError = validateCardDraft(input)
  if (validationError) throw new Error(validationError)
  const id = crypto.randomUUID()
  const now = nowIso()
  // As colunas da Fatia A (state, is_priority, is_pinned, last_activity_at,
  // etc.) NÃO são enviadas aqui de propósito: o RPC atual rejeita chaves
  // fora da whitelist da fatia `cards`, e os defaults do servidor (após a
  // migration M-A) preenchem esses campos. Enviar as chaves novas agora
  // causaria rejeição permanente no upload.
  await database.execute(
    `INSERT INTO cards (id, space_id, type, title, body, created_by, created_at, updated_at)
     VALUES (?, ?, 'text', ?, ?, ?, ?, ?)`,
    [id, input.spaceId, input.title.trim(), input.body, input.userId, now, now],
  )
  return id
}

/** Edita título/conteúdo preservando os demais campos da linha. */
export async function updateCard(
  database: CardDatabase,
  cardId: string,
  input: CardEditInput,
): Promise<void> {
  const validationError =
    validateCardTitle(input.title) ?? validateCardBody(input.body)
  if (validationError) throw new Error(validationError)
  await database.execute(
    'UPDATE cards SET title = ?, body = ?, updated_at = ? WHERE id = ?',
    [input.title.trim(), input.body, nowIso(), cardId],
  )
}

/** Exclui o cartão localmente; a exclusão entra na fila como DELETE. */
export async function deleteCard(
  database: CardDatabase,
  cardId: string,
): Promise<void> {
  await database.execute('DELETE FROM cards WHERE id = ?', [cardId])
}

/** Cartão de lista: sem `body` (o servidor exige nulo). */
export async function createList(
  database: CardDatabase,
  input: { title: string; spaceId: string; userId: string },
): Promise<string> {
  const error = validateCardDraft(input)
  if (error) throw new Error(error)
  const id = crypto.randomUUID()
  const now = new Date().toISOString()
  await database.execute(
    `INSERT INTO cards (id, space_id, type, title, created_by, created_at, updated_at)
     VALUES (?, ?, 'list', ?, ?, ?, ?)`,
    [id, input.spaceId, input.title.trim(), input.userId, now, now],
  )
  return id
}

export async function renameList(
  database: CardDatabase,
  id: string,
  title: string,
): Promise<void> {
  const error = validateCardTitle(title)
  if (error) throw new Error(error)
  await database.execute('UPDATE cards SET title = ?, updated_at = ? WHERE id = ?', [
    title.trim(),
    new Date().toISOString(),
    id,
  ])
}
