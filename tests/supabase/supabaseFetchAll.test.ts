import { describe, expect, it } from 'vitest'
import { fetchAllRows } from '@/lib/supabaseFetchAll'

// Come PostgREST: al massimo 1000 righe per richiesta
const api = (total: number) => async (from: number, to: number) => ({
  data: Array.from({ length: Math.max(0, Math.min(total, to + 1, from + 1000) - from) }, () => ({ amount: 1 })),
  error: null,
})
const total = async (n: number) => (await fetchAllRows(api(n))).reduce((s, r) => s + r.amount, 0)

describe('fetchAllRows', () => {
  it('legge tutte le righe oltre il limite di 1000', async () => {
    expect(await total(0)).toBe(0)
    expect(await total(1000)).toBe(1000)
    expect(await total(1001)).toBe(1001)
    expect(await total(2500)).toBe(2500)
  })
  it('un errore a metà interrompe la lettura, senza totali parziali', async () => {
    const page = async (from: number, to: number) =>
      from === 0 ? api(1500)(from, to) : { data: null, error: new Error('rete') }
    await expect(fetchAllRows(page)).rejects.toThrow('rete')
  })
})
