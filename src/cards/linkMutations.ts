import { validateCardTitle, type CardDatabase } from './cardMutations'

/** Aceita só http(s); completa o https:// quando falta. */
export function normalizeUrl(input: string): string | null {
  const text = input.trim()
  if (!text || /\s/.test(text)) return null
  const candidate = /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`
  if (!/^https?:\/\//i.test(candidate) || candidate.length > 2000) return null
  try {
    return new URL(candidate).hostname.includes('.') ? candidate : null
  } catch {
    return null
  }
}

export interface LinkInput {
  title: string
  url: string
  description: string
}

function prepare(input: LinkInput) {
  const titleError = validateCardTitle(input.title)
  if (titleError) throw new Error(titleError)
  const url = normalizeUrl(input.url)
  if (!url) throw new Error('Informe um endereço válido (http ou https).')
  return [input.title.trim(), url, input.description.trim() || null] as const
}

export async function createLink(
  database: CardDatabase,
  input: LinkInput & { spaceId: string; userId: string },
): Promise<string> {
  const id = crypto.randomUUID()
  const now = new Date().toISOString()
  await database.execute(
    `INSERT INTO cards
       (id, space_id, type, title, url, link_description, created_by, created_at, updated_at)
     VALUES (?, ?, 'link', ?, ?, ?, ?, ?, ?)`,
    [id, input.spaceId, ...prepare(input), input.userId, now, now],
  )
  return id
}

export async function updateLink(
  database: CardDatabase,
  id: string,
  input: LinkInput,
): Promise<void> {
  await database.execute(
    'UPDATE cards SET title = ?, url = ?, link_description = ?, updated_at = ? WHERE id = ?',
    [...prepare(input), new Date().toISOString(), id],
  )
}
