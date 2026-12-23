import { describe, expect, it } from 'vitest'
import { filterCards, normalizeText } from './cardSearch'
import type { CardRow } from '../sync/schema'

const card = (over: Partial<CardRow>) =>
  ({ id: 'x', title: '', body: null, url: null, link_description: null, ...over }) as CardRow

describe('busca de cartões', () => {
  const cards = [
    card({ id: '1', title: 'Compras', items_text: 'Açúcar leite' }),
    card({ id: '2', title: 'Apartamento', url: 'https://exemplo.com/apto', link_description: 'Centro' }),
    card({ id: '3', title: 'Recado', body: 'Ligar para o pediatra' }),
  ]
  it('ignora acentos e maiúsculas e olha itens, link e texto', () => {
    expect(normalizeText('Açúcar')).toBe('acucar')
    expect(filterCards(cards, 'ACUCAR').map((c) => c.id)).toEqual(['1'])
    expect(filterCards(cards, 'exemplo centro').map((c) => c.id)).toEqual(['2'])
    expect(filterCards(cards, 'pediatra').map((c) => c.id)).toEqual(['3'])
  })
  it('exige todos os termos e devolve tudo sem busca', () => {
    expect(filterCards(cards, 'leite pediatra')).toEqual([])
    expect(filterCards(cards, '  ')).toHaveLength(3)
  })
})
