import { describe, expect, it } from 'vitest'
import { buildInvestmentSummary, type SummaryRow } from '@/lib/investments/summary'
import { parseQuoteCurrency } from '@/lib/prices/fx'

const AT = '2026-12-23T16:30:00.123456+00:00'
const row = (id: string, extra: Partial<SummaryRow> = {}): SummaryRow => ({
  holding_id: `h-${id}`, asset_id: id, isin: id, ticker_gf: '', ticker_yahoo: null, name: id, asset_class: 'stock',
  currency: 'EUR', price_divisor: 1, quantity: 10, avg_cost: 100, imported_at: AT, last_price: 110, change_pct: 10,
  price_source: 'yahoo', fetched_at: AT, manual_price: null, manual_priced_at: null, ...extra,
})
const fx = [
  { base: 'USD', quote: 'EUR', rate: 0.8, fetched_at: AT },
  { base: 'GBP', quote: 'EUR', rate: 1.2, fetched_at: AT },
]
const build = (rows: SummaryRow[], currencies: Record<string, string> = {}, rates = fx) =>
  buildInvestmentSummary(rows, rates, 'EUR', new Map(Object.entries(currencies)))

describe('variazione giornaliera', () => {
  it('è riferita alla chiusura precedente', () => {
    // 10 titoli da 100 a 110: +100, non +110
    const d = build([row('a')]).daily_change!
    expect(d.abs).toBeCloseTo(100)
    expect(d.pct).toBeCloseTo(10)
    const down = build([row('a', { last_price: 50, change_pct: -50 })]).daily_change!
    expect(down.abs).toBeCloseTo(-500)
    expect(down.pct).toBeCloseTo(-50)
  })

  it('ignora quotazioni ferme e dichiara quante posizioni copre', () => {
    const d = build([row('a'), row('b', { fetched_at: '2026-11-01T10:00:00+00:00' }), row('c', { last_price: null, change_pct: null, fetched_at: null })]).daily_change!
    expect(d.abs).toBeCloseTo(100)
    expect(d.covered_positions).toBe(1)
  })

  it('senza quotazioni non è zero, è assente', () => {
    expect(build([row('a', { last_price: null, change_pct: null, fetched_at: null })]).daily_change).toBeNull()
    expect(build([]).daily_change).toBeNull()
  })
})

describe('valuta di quotazione diversa da quella della posizione', () => {
  it('converte il prezzo prima di confrontarlo con il carico', () => {
    const p = build([row('a', { last_price: 150 })], { a: 'USD' }).positions[0]
    expect(p.last_price).toBeCloseTo(120)
    expect(p.pnl_abs).toBeCloseTo(200)
    expect([p.quoted_price, p.quoted_currency]).toEqual([150, 'USD'])
  })

  it('legge i pence come centesimi di sterlina', () => {
    expect(parseQuoteCurrency('GBp')).toEqual({ currency: 'GBP', divisor: 100 })
    expect(parseQuoteCurrency('GBX')).toEqual({ currency: 'GBP', divisor: 100 })
    expect(parseQuoteCurrency('GBP')).toEqual({ currency: 'GBP', divisor: 1 })
    const p = build([row('a', { currency: 'GBP', last_price: 11000 })], { a: 'GBp' }).positions[0]
    expect(p.last_price).toBeCloseTo(110)
    expect(p.market_value_base).toBeCloseTo(1320)
  })

  it('passa da un cambio intermedio', () => {
    // 100 GBP = 120 EUR = 150 USD
    expect(build([row('a', { currency: 'USD', last_price: 100 })], { a: 'GBP' }).positions[0].last_price).toBeCloseTo(150)
  })

  it('senza cambio non usa il prezzo: manuale o costo, e lo segnala', () => {
    const s = build([row('a'), row('b', { manual_price: 105, manual_priced_at: '2026-12-01' })], { a: 'CHF', b: 'CHF' })
    expect(s.positions.map((p) => p.price_origin)).toEqual(['cost', 'manual'])
    expect(s.total_market_value).toBeCloseTo(2050)
    expect(s.unconverted_price_currencies).toEqual(['CHF'])
    expect(s.daily_change).toBeNull()
  })

  it('una quotazione in percentuale del nominale non si converte', () => {
    const p = build([row('a', { price_divisor: 100, quantity: 1000, avg_cost: 95, last_price: 96 })], { a: 'USD' }).positions[0]
    expect(p.market_value).toBeCloseTo(960)
  })

  it('stessa valuta: totali invariati', () => {
    const s = build([row('a'), row('b', { currency: 'USD' })], { a: 'EUR', b: 'USD' })
    expect(s.total_market_value).toBeCloseTo(1100 + 880)
    expect(s.total_cost).toBeCloseTo(1000 + 800)
    expect(s.unconverted_currencies).toEqual([])
  })
})
