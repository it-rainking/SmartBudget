import { beforeEach, describe, expect, it, vi } from 'vitest'

const exchange = vi.fn()
vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: async () => ({ auth: { exchangeCodeForSession: exchange } }),
}))

import { GET } from '@/app/auth/callback/route'

// Dietro il proxy request.url contiene l'indirizzo interno
const call = async (query: string) => {
  const res = await GET(new Request(`https://localhost:8080/auth/callback${query}`))
  return { status: res.status, location: res.headers.get('location') }
}

describe('/auth/callback', () => {
  beforeEach(() => exchange.mockReset().mockResolvedValue({ error: null }))

  it('porta alla pagina richiesta senza citare l\'host interno', async () => {
    expect(await call('?code=abc&next=/aggiorna-password')).toEqual({ status: 307, location: '/aggiorna-password' })
  })

  it('senza next va alla dashboard', async () => {
    expect((await call('?code=abc')).location).toBe('/dashboard/mensile')
  })

  it('con codice assente o non valido torna al login', async () => {
    expect((await call('')).location).toBe('/login?error=auth_callback_error')
    exchange.mockResolvedValue({ error: new Error('scaduto') })
    expect((await call('?code=abc&next=/settings')).location).toBe('/login?error=auth_callback_error')
  })

  it.each(['https://evil.com', '//evil.com', '/\\evil.com', '/\t/evil.com', '/\n/evil.com', '/€'])(
    'rifiuta la destinazione %j',
    async (next) => {
      expect((await call(`?code=abc&next=${encodeURIComponent(next)}`)).location).toBe('/dashboard/mensile')
    },
  )
})
