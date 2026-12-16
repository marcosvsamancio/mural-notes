import { describe, expect, it } from 'vitest'
import {
  deriveOperationId as deriveClient,
  type OperationIdentityInput,
} from './operationIdentity'
import { deriveOperationId as deriveServer } from '../../supabase/functions/_shared/operationIdentity'

/**
 * Tarefa 7.9.8 — paridade cliente × servidor (Edge Function) da derivação
 * v1, sobre os mesmos cinco vetores fixados na 7.9.2. O runtime Deno não
 * está instalado neste ambiente; o módulo compartilhado é TypeScript puro
 * (sem APIs Deno/Node), executado aqui pelo Vitest — a paridade com
 * PostgreSQL é exercitada separadamente em `receipt-experiment.sql`.
 */
const vectors: Array<{ input: OperationIdentityInput; expected: string }> = [
  {
    input: { userId: 'user-1', powersyncClientId: 'client-x', crudClientIds: [1] },
    expected: '649bc1b9-fa54-8ad0-aca5-56a3ab99395d',
  },
  {
    input: { userId: 'user-1', powersyncClientId: 'client-x', crudClientIds: [1, 23] },
    expected: 'bae9c339-be50-8b58-9b7b-462b3f9d755b',
  },
  {
    input: { userId: 'user-1', powersyncClientId: 'client-x', crudClientIds: [12, 3] },
    expected: '1027dbc3-f8de-88fe-8504-984307eba159',
  },
  {
    input: {
      userId: '46622739-7849-4ac8-938b-42292acbd320',
      powersyncClientId: '11111111-2222-4333-8444-555555555555',
      crudClientIds: [1, 2, 3],
    },
    expected: 'f86db040-49cf-8ce5-8a29-67f7f2e55e57',
  },
  {
    input: { userId: 'usuário', powersyncClientId: 'cliente-✓', crudClientIds: [7] },
    expected: '63133695-f1ac-8246-928f-d83dc4857564',
  },
]

describe('paridade cliente × Edge Function (vetores 7.9.2)', () => {
  it.each(vectors)('vetor $expected', ({ input, expected }) => {
    expect(deriveClient(input)).toBe(expected)
    expect(deriveServer(input)).toBe(expected)
  })

  it('ordem dos crudClientIds influencia dos dois lados', () => {
    const a: OperationIdentityInput = { ...vectors[0]!.input, crudClientIds: [1, 2] }
    const b: OperationIdentityInput = { ...vectors[0]!.input, crudClientIds: [2, 1] }
    expect(deriveServer(a)).toBe(deriveClient(a))
    expect(deriveServer(b)).toBe(deriveClient(b))
    expect(deriveServer(a)).not.toBe(deriveServer(b))
  })
})
