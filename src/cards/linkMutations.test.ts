import { describe, expect, it } from 'vitest'
import { normalizeUrl } from './linkMutations'

describe('normalizeUrl', () => {
  it('completa https e mantém http(s)', () => {
    expect(normalizeUrl('exemplo.com/a')).toBe('https://exemplo.com/a')
    expect(normalizeUrl(' http://exemplo.com ')).toBe('http://exemplo.com')
  })
  it('recusa outros esquemas e texto solto', () => {
    for (const bad of ['javascript:alert(1)', 'ftp://a.com', 'duas palavras', 'abc', '']) {
      expect(normalizeUrl(bad)).toBeNull()
    }
  })
})
