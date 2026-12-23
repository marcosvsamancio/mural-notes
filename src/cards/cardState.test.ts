import { describe, expect, it } from 'vitest'
import { toServerData } from '../sync/uploader'

describe('booleanos enviados ao servidor', () => {
  it('converte is_pinned', () => {
    expect(toServerData('cards', { is_pinned: 1 })).toEqual({ is_pinned: true })
    expect(toServerData('cards', { is_pinned: 0 })).toEqual({ is_pinned: false })
  })
})
