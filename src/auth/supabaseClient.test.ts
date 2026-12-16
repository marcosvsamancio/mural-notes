import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const createClientMock = vi.hoisted(() => vi.fn())

vi.mock('@supabase/supabase-js', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@supabase/supabase-js')>()
  return {
    ...actual,
    createClient: createClientMock,
  }
})

describe('resolveSupabaseConfig', () => {
  it('resolve URL e anon key das variáveis de ambiente', async () => {
    const { resolveSupabaseConfig } = await import('./supabaseClient')

    expect(
      resolveSupabaseConfig({
        VITE_SUPABASE_URL: 'https://exemplo.supabase.co',
        VITE_SUPABASE_ANON_KEY: 'anon-key',
      }),
    ).toEqual({
      url: 'https://exemplo.supabase.co',
      anonKey: 'anon-key',
    })
  })

  it('falha com erro claro quando as variáveis estão ausentes, sem expor valores', async () => {
    const { resolveSupabaseConfig, SupabaseConfigError } =
      await import('./supabaseClient')

    let caught: unknown
    try {
      resolveSupabaseConfig({ VITE_SUPABASE_URL: 'https://segredo.supabase.co' })
    } catch (error) {
      caught = error
    }

    expect(caught).toBeInstanceOf(SupabaseConfigError)
    const configError = caught as InstanceType<typeof SupabaseConfigError>
    expect(configError.missingVariables).toEqual(['VITE_SUPABASE_ANON_KEY'])
    expect(configError.message).toContain('VITE_SUPABASE_ANON_KEY')
    expect(configError.message).not.toContain('segredo.supabase.co')
  })

  it('lista as duas variáveis quando nenhuma está definida', async () => {
    const { resolveSupabaseConfig, SupabaseConfigError } =
      await import('./supabaseClient')

    expect(() => resolveSupabaseConfig({})).toThrow(SupabaseConfigError)
    expect(() => resolveSupabaseConfig({ VITE_SUPABASE_URL: '  ' })).toThrow(
      /VITE_SUPABASE_URL.*VITE_SUPABASE_ANON_KEY/,
    )
  })

  it('aceita a chave publicável quando a anon key não está definida', async () => {
    const { resolveSupabaseConfig } = await import('./supabaseClient')

    expect(
      resolveSupabaseConfig({
        VITE_SUPABASE_URL: 'https://exemplo.supabase.co',
        VITE_SUPABASE_PUBLISHABLE_KEY: 'publishable-key',
      }),
    ).toEqual({
      url: 'https://exemplo.supabase.co',
      anonKey: 'publishable-key',
    })
  })
})

describe('getSupabaseClient', () => {
  beforeEach(() => {
    vi.resetModules()
    createClientMock.mockReset()
    createClientMock.mockImplementation(() => ({ auth: {} }))
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('cria um único cliente singleton com persistência de sessão do SDK', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://exemplo.supabase.co')
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon-key')

    const { getSupabaseClient } = await import('./supabaseClient')

    const first = getSupabaseClient()
    const second = getSupabaseClient()

    expect(second).toBe(first)
    expect(createClientMock).toHaveBeenCalledTimes(1)
    expect(createClientMock).toHaveBeenCalledWith(
      'https://exemplo.supabase.co',
      'anon-key',
      expect.objectContaining({
        auth: expect.objectContaining({ persistSession: true }),
      }),
    )
  })

  it('não chama createClient quando a configuração está ausente', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', '')
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', '')
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', '')

    const { getSupabaseClient, SupabaseConfigError } =
      await import('./supabaseClient')

    expect(() => getSupabaseClient()).toThrow(SupabaseConfigError)
    expect(createClientMock).not.toHaveBeenCalled()
  })
})
