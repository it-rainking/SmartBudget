import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Client Supabase finto: ogni tabella restituisce il risultato indicato
type Result = { data: unknown; error: { message: string } | null }
let tables: Record<string, Result>
let inserted: unknown[]

function query(table: string) {
  const result = tables[table] ?? { data: [], error: null }
  const q: Record<string, unknown> = {
    insert: (rows: unknown[]) => { inserted.push(...rows); return Promise.resolve({ error: null }) },
    single: () => Promise.resolve(result),
    then: (ok: (r: Result) => unknown) => Promise.resolve(result).then(ok),
  }
  for (const m of ['select', 'eq', 'or', 'gte']) q[m] = () => q
  return q
}
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ from: query }) }))

import { POST as process_ } from '@/app/api/notifications/process/route'
import { POST as send } from '@/app/api/notifications/send/route'

const fetchMock = vi.fn()
const request = (auth?: string, body: unknown = { user_id: 'u1', title: 'T', message: 'M' }) =>
  new Request('http://app/api', {
    method: 'POST',
    headers: auth ? { authorization: auth } : {},
    body: JSON.stringify(body),
  })

beforeEach(() => {
  tables = {}
  inserted = []
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  vi.stubEnv('CRON_SECRET', 'segreto')
  vi.stubEnv('TELEGRAM_BOT_TOKEN', 'token')
  vi.stubEnv('NEXT_PUBLIC_APP_URL', 'http://app')
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('/api/notifications/send', () => {
  const telegramOn = { data: { notify_telegram: true, telegram_chat_id: '1' }, error: null }

  it('senza CRON_SECRET risponde 401 e non spedisce nulla', async () => {
    tables.settings = telegramOn
    expect((await send(request())).status).toBe(401)
    expect((await send(request('Bearer sbagliato'))).status).toBe(401)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('risponde 200 se il canale consegna', async () => {
    tables.settings = telegramOn
    fetchMock.mockResolvedValue(Response.json({ ok: true }))
    const res = await send(request('Bearer segreto'))
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ ok: true, results: { telegram: { ok: true } } })
  })

  it('risponde 502 e dice quale canale non ha consegnato', async () => {
    tables.settings = telegramOn
    fetchMock.mockResolvedValue(Response.json({ description: 'Unauthorized' }, { status: 401 }))
    const res = await send(request('Bearer segreto'))
    expect(res.status).toBe(502)
    expect(await res.json()).toMatchObject({ ok: false, error: 'Invio non riuscito: telegram' })
  })
})

describe('/api/notifications/process', () => {
  beforeEach(() => {
    tables.settings = { data: [{ user_id: 'u1' }], error: null }
    tables.goals = { data: [{ id: 'g1', name: 'Viaggio', target_amount: 100, current_amount: 95 }], error: null }
  })

  it('invio riuscito: 200', async () => {
    fetchMock.mockResolvedValue(Response.json({ ok: true }))
    const res = await process_(request('Bearer segreto'))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, processed: 1, failed: 0 })
    expect(inserted).toHaveLength(1)
  })

  it.each([[1, 'Scade tra 1 giorno'], [2, 'Scade tra 2 giorni']])('scadenza fra %i giorni: "%s"', async (days, message) => {
    vi.useFakeTimers({ now: new Date('2026-03-10T12:00:00'), toFake: ['Date'] })
    tables.goals = { data: [], error: null }
    tables.invoices = { data: [{ id: 'i1', name: 'Luce', due_date: `2026-03-${10 + days}`, status: 'pending' }], error: null }
    fetchMock.mockResolvedValue(Response.json({ ok: true }))
    await process_(request('Bearer segreto'))
    vi.useRealTimers()
    expect(inserted).toMatchObject([{ message }])
  })

  it('invio fallito: 502, con i soli conteggi nella risposta', async () => {
    fetchMock.mockResolvedValue(Response.json({ error: 'Invio non riuscito: telegram' }, { status: 502 }))
    const res = await process_(request('Bearer segreto'))
    expect(res.status).toBe(502)
    expect(await res.json()).toEqual({ ok: false, processed: 0, failed: 1 })
  })

  it('senza NEXT_PUBLIC_APP_URL si ferma prima di registrare le notifiche', async () => {
    vi.stubEnv('NEXT_PUBLIC_APP_URL', '')
    expect((await process_(request('Bearer segreto'))).status).toBe(500)
    expect(inserted).toHaveLength(0)
  })

  it('lettura fallita: errore, non zero notifiche', async () => {
    tables.goals = { data: null, error: { message: 'timeout' } }
    expect((await process_(request('Bearer segreto'))).status).toBe(502)
  })
})
