import { describe, expect, it } from 'vitest'
import {
  OPERATION_ID_ALGORITHM_VERSION,
  OPERATION_ID_DOMAIN,
  OperationIdentityValidationError,
  canonicalOperationIdentity,
  deriveOperationId,
  sha256Hex,
  validateOperationIdentityInput,
  type OperationIdentityInput,
} from './operationIdentity'

const BASE: OperationIdentityInput = {
  userId: 'user-1',
  powersyncClientId: 'client-x',
  crudClientIds: [1],
}

const UUID_V8 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

describe('deriveOperationId — determinismo e distinção', () => {
  it('mesma identidade produz sempre o mesmo UUID (inclusive com cópia da lista)', () => {
    const first = deriveOperationId(BASE)
    expect(deriveOperationId(BASE)).toBe(first)
    expect(
      deriveOperationId({ ...BASE, crudClientIds: [...BASE.crudClientIds] }),
    ).toBe(first)
    for (let i = 0; i < 50; i += 1) {
      expect(deriveOperationId(BASE)).toBe(first)
    }
  })

  it('usuários diferentes produzem UUIDs diferentes nos casos testados', () => {
    expect(deriveOperationId({ ...BASE, userId: 'user-2' })).not.toBe(
      deriveOperationId(BASE),
    )
    expect(deriveOperationId({ ...BASE, userId: 'USER-1' })).not.toBe(
      deriveOperationId(BASE),
    )
  })

  it('powersyncClientId diferentes produzem UUIDs diferentes nos casos testados', () => {
    expect(
      deriveOperationId({ ...BASE, powersyncClientId: 'client-y' }),
    ).not.toBe(deriveOperationId(BASE))
  })

  it('listas diferentes produzem UUIDs diferentes; prefixo também é distinto', () => {
    expect(deriveOperationId({ ...BASE, crudClientIds: [2] })).not.toBe(
      deriveOperationId(BASE),
    )
    expect(deriveOperationId({ ...BASE, crudClientIds: [1, 2] })).not.toBe(
      deriveOperationId(BASE),
    )
    expect(deriveOperationId({ ...BASE, crudClientIds: [1, 2, 3] })).not.toBe(
      deriveOperationId({ ...BASE, crudClientIds: [1, 2] }),
    )
  })

  it('a ordem influencia a identidade (nunca ordena a lista)', () => {
    expect(deriveOperationId({ ...BASE, crudClientIds: [1, 2, 3] })).not.toBe(
      deriveOperationId({ ...BASE, crudClientIds: [3, 2, 1] }),
    )
    expect(deriveOperationId({ ...BASE, crudClientIds: [2, 1] })).not.toBe(
      deriveOperationId({ ...BASE, crudClientIds: [1, 2] }),
    )
  })

  it('evita colisão por concatenação ambígua: [1, 23] != [12, 3]', () => {
    expect(
      deriveOperationId({ ...BASE, crudClientIds: [1, 23] }),
    ).not.toBe(deriveOperationId({ ...BASE, crudClientIds: [12, 3] }))
  })

  it('fronteiras entre strings são inequívocas mesmo com delimitadores dentro dos valores', () => {
    // Sem prefixo de comprimento, ("ab","c") e ("a","bc") colidiriam.
    expect(
      deriveOperationId({ userId: 'ab', powersyncClientId: 'c', crudClientIds: [1] }),
    ).not.toBe(
      deriveOperationId({ userId: 'a', powersyncClientId: 'bc', crudClientIds: [1] }),
    )
    const trickyA: OperationIdentityInput = {
      userId: 'a\n1:b',
      powersyncClientId: 'c',
      crudClientIds: [1],
    }
    const trickyB: OperationIdentityInput = {
      userId: 'a',
      powersyncClientId: '1:b\nc',
      crudClientIds: [1],
    }
    expect(deriveOperationId(trickyA)).not.toBe(deriveOperationId(trickyB))
    // Espaços internos são preservados (sem normalização silenciosa).
    expect(deriveOperationId({ ...BASE, userId: ' user-1' })).not.toBe(
      deriveOperationId(BASE),
    )
  })

  it('não muta a entrada', () => {
    const input: OperationIdentityInput = {
      userId: 'user-1',
      powersyncClientId: 'client-x',
      crudClientIds: [3, 1, 2],
    }
    deriveOperationId(input)
    canonicalOperationIdentity(input)
    expect(input.crudClientIds).toEqual([3, 1, 2])
  })
})

describe('formato UUID v8 (RFC 9562)', () => {
  it('resultado é UUID válido, minúsculo, versão 8 e variante RFC 9562', () => {
    const derived = deriveOperationId(BASE)
    expect(derived).toMatch(UUID_V8)
    expect(derived[14]).toBe('8')
    expect('89ab').toContain(derived[19])
    expect(derived).toBe(derived.toLowerCase())
    for (const input of [
      { userId: 'u', powersyncClientId: 'p', crudClientIds: [9007199254740991] },
      { userId: 'usuário', powersyncClientId: 'cliente-✓', crudClientIds: [7, 8] },
    ]) {
      expect(deriveOperationId(input)).toMatch(UUID_V8)
    }
  })
})

describe('canonização versionada com separação de domínio', () => {
  it('forma canônica exata (domínio, prefixos de bytes UTF-8, contagem e lista)', () => {
    expect(canonicalOperationIdentity(BASE)).toBe(
      'mural-compartilhado/operation-identity/v1\n6:user-1\n8:client-x\n1:[1]',
    )
    // Comprimentos contam BYTES UTF-8, não caracteres: "usuário" = 8 bytes,
    // "cliente-✓" = 11 bytes.
    expect(
      canonicalOperationIdentity({
        userId: 'usuário',
        powersyncClientId: 'cliente-✓',
        crudClientIds: [7],
      }),
    ).toBe(
      'mural-compartilhado/operation-identity/v1\n8:usuário\n11:cliente-✓\n1:[7]',
    )
  })

  it('algoritmo está versionado: versão 1 e domínio contém /v1', () => {
    expect(OPERATION_ID_ALGORITHM_VERSION).toBe(1)
    expect(OPERATION_ID_DOMAIN).toBe('mural-compartilhado/operation-identity/v1')
    expect(canonicalOperationIdentity(BASE)).toContain(OPERATION_ID_DOMAIN)
  })
})

describe('vetores determinísticos conhecidos (conferidos com hashlib/Python)', () => {
  // Fixar estes valores faz qualquer mudança silenciosa no algoritmo,
  // na canonização ou na truncatura falhar aqui.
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

  it.each(vectors)('vetor $expected', ({ input, expected }) => {
    expect(deriveOperationId(input)).toBe(expected)
  })

  it('SHA-256 confere com os vetores FIPS 180-4 conhecidos', () => {
    expect(sha256Hex('')).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    )
    expect(sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    )
    expect(
      sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'),
    ).toBe('248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1')
    // Digest da forma canônica do primeiro vetor (conferido externamente).
    expect(
      sha256Hex('mural-compartilhado/operation-identity/v1\n6:user-1\n8:client-x\n1:[1]'),
    ).toBe('649bc1b9fa540ad0aca556a3ab99395d71273997dc0f4ccbbbcbb67b2e0c1b81')
  })
})

describe('validação', () => {
  it('lista vazia é rejeitada', () => {
    expect(() =>
      deriveOperationId({ ...BASE, crudClientIds: [] }),
    ).toThrowError(OperationIdentityValidationError)
    expect(() => deriveOperationId({ ...BASE, crudClientIds: [] })).toThrow(
      /crudClientIds/,
    )
  })

  it.each([0, -1, -9007199254740991, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1])(
    'id inválido é rejeitado: %s',
    (clientId) => {
      expect(() =>
        deriveOperationId({ ...BASE, crudClientIds: [clientId] }),
      ).toThrowError(OperationIdentityValidationError)
    },
  )

  it('ids não numéricos e demais formas inválidas são rejeitados em runtime', () => {
    const invalid: unknown[] = [
      { ...BASE, crudClientIds: ['1'] },
      { ...BASE, crudClientIds: [null] },
      { ...BASE, crudClientIds: [true] },
      { ...BASE, crudClientIds: 'não-lista' },
      { ...BASE, userId: 42 },
      { ...BASE, powersyncClientId: null },
      null,
      'texto',
      [1, 2],
    ]
    for (const input of invalid) {
      expect(() =>
        validateOperationIdentityInput(input),
      ).toThrowError(OperationIdentityValidationError)
    }
  })

  it('identificadores vazios ou só com espaços são rejeitados', () => {
    for (const userId of ['', '   ', '\n\t']) {
      expect(() => deriveOperationId({ ...BASE, userId })).toThrowError(
        OperationIdentityValidationError,
      )
    }
    for (const powersyncClientId of ['', '  ']) {
      expect(() =>
        deriveOperationId({ ...BASE, powersyncClientId }),
      ).toThrowError(OperationIdentityValidationError)
    }
  })

  it.each([
    ['surrogate alto isolado', '\uD800'],
    ['surrogate baixo isolado', '\uDC00'],
    ['alto no fim (emoji truncado)', 'user-\uD83D'],
    ['baixo após texto', 'user-\uDE00'],
    ['alto seguido de não-baixo', '\uD800x'],
  ])('string UTF-16 malformada é rejeitada em userId: %s', (_label, userId) => {
    expect(() => deriveOperationId({ ...BASE, userId })).toThrowError(
      OperationIdentityValidationError,
    )
    expect(() => deriveOperationId({ ...BASE, userId })).toThrow(
      /surrogate UTF-16 isolado/,
    )
  })

  it('strings malformadas que colidiriam via U+FFFD são rejeitadas individualmente', () => {
    // Sem a rejeição, "a\uD800" e "a\uDC00" virariam ambas "a\uFFFD" no
    // TextEncoder e produziriam o mesmo operation_id.
    for (const userId of ['a\uD800', 'a\uDC00', 'a\uFFFD\uD800']) {
      expect(() => deriveOperationId({ ...BASE, userId })).toThrowError(
        OperationIdentityValidationError,
      )
    }
    expect(() =>
      deriveOperationId({ ...BASE, powersyncClientId: 'client-\uDFFF' }),
    ).toThrowError(OperationIdentityValidationError)
  })

  it('pares de surrogate válidos (astral) são aceitos e derivam normalmente', () => {
    const derived = deriveOperationId({ ...BASE, userId: 'user-\uD83D\uDE00' })
    expect(derived).toMatch(UUID_V8)
    expect(derived).not.toBe(deriveOperationId(BASE))
  })

  it('o maior inteiro seguro é aceito e o seguinte é rejeitado', () => {
    expect(
      deriveOperationId({ ...BASE, crudClientIds: [Number.MAX_SAFE_INTEGER] }),
    ).toMatch(UUID_V8)
    expect(() =>
      deriveOperationId({ ...BASE, crudClientIds: [Number.MAX_SAFE_INTEGER + 1] }),
    ).toThrowError(OperationIdentityValidationError)
  })
})
