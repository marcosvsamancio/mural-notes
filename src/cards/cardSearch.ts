import type { CardRow } from '../sync/schema'

/** Minúsculas e sem acentos: "acucar" encontra "Açúcar". */
export function normalizeText(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

/** Todos os termos digitados precisam aparecer em algum campo do cartão. */
export function filterCards(cards: CardRow[], query: string): CardRow[] {
  const terms = normalizeText(query).split(/\s+/).filter(Boolean)
  if (terms.length === 0) return cards
  return cards.filter((card) => {
    const haystack = normalizeText(
      [card.title, card.body, card.url, card.link_description, card.items_text, card.location, card.notes]
        .filter((part): part is string => typeof part === 'string')
        .join('\n'),
    )
    return terms.every((term) => haystack.includes(term))
  })
}
