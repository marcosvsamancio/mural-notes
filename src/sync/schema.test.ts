import { describe, expect, it } from 'vitest'
import { syncSchema } from './schema'

describe('syncSchema', () => {
  it('declara as tabelas sincronizadas (POC + card_list_items) mais as duas locais do uploader', () => {
    expect(syncSchema.tables.map((table) => table.name).sort()).toEqual([
      'card_labels',
      'card_list_items',
      'cards',
      'comments',
      'labels',
      'space_events',
      'space_members',
      'spaces',
      'upload_quarantine',
      'upload_rejection_records',
    ])
  })

  it('não declara card_activity nem user_activity_state (D3)', () => {
    const names = syncSchema.tables.map((table) => table.name)
    expect(names).not.toContain('card_activity')
    expect(names).not.toContain('user_activity_state')
  })

  it('somente as tabelas upload_* são localOnly', () => {
    for (const table of syncSchema.tables) {
      const expected = table.name.startsWith('upload_')
      expect(table.localOnly).toBe(expected)
    }
  })

  it('cards, space_members e card_list_items rastreiam space_id para roteamento (decisão 7.9.4)', () => {
    for (const name of ['cards', 'space_members', 'card_list_items']) {
      const table = syncSchema.tables.find((t) => t.name === name)
      expect(table?.trackPrevious).toEqual({ columns: ['space_id'] })
    }
    const spaces = syncSchema.tables.find((t) => t.name === 'spaces')
    expect(spaces?.trackPrevious).toBe(false)
  })

  it('spaces tem as colunas da migration (id é implícito)', () => {
    const spaces = syncSchema.tables.find((table) => table.name === 'spaces')

    expect(spaces?.columns.map((column) => [column.name, column.type])).toEqual([
      ['name', 'TEXT'],
      ['created_by', 'TEXT'],
      ['created_at', 'TEXT'],
      ['timezone', 'TEXT'],
    ])
  })

  it('space_members tem as colunas da PK composta da migration', () => {
    const members = syncSchema.tables.find(
      (table) => table.name === 'space_members',
    )

    expect(members?.columns.map((column) => column.name)).toEqual([
      'space_id',
      'user_id',
      'role',
      'joined_at',
    ])
  })

  it('card_list_items tem as colunas/tipos esperados e índice local (card_id, position)', () => {
    const items = syncSchema.tables.find((table) => table.name === 'card_list_items')

    expect(items?.columns.map((column) => [column.name, column.type])).toEqual([
      ['card_id', 'TEXT'],
      ['space_id', 'TEXT'],
      ['text', 'TEXT'],
      ['is_checked', 'INTEGER'],
      ['position', 'INTEGER'],
      ['created_at', 'TEXT'],
      ['updated_at', 'TEXT'],
    ])
    expect(items?.indexes.map((index) => ({
      name: index.name,
      columns: index.columns.map((column) => column.name),
    }))).toEqual([
      {
        name: 'card_list_items_card_position_idx',
        columns: ['card_id', 'position'],
      },
    ])
  })

  it('cards tem as colunas da migration', () => {
    const cards = syncSchema.tables.find((table) => table.name === 'cards')

    expect(cards?.columns.map((column) => column.name)).toEqual([
      'space_id',
      'type',
      'title',
      'body',
      'created_by',
      'created_at',
      'updated_at',
      'state',
      'previous_state',
      'is_priority',
      'is_pinned',
      'url',
      'link_description',
      'starts_at',
      'ends_at',
      'start_date',
      'end_date',
      'location',
      'notes',
      'archived_at',
      'trashed_at',
      'last_activity_at',
    ])
  })
})
