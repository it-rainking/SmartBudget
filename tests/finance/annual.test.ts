import { describe, expect, it } from 'vitest'
import { aggregateYear, comparisonCutoff, hasMovements } from '@/lib/finance/annual'

const row = (date: string, type: string, amount: number, is_exceptional = false) => ({ date, type, amount, is_exceptional })
const TODAY = '2026-04-15'

describe('aggregateYear', () => {
  it('i debiti riducono il saldo, di mese e di anno', () => {
    const y = aggregateYear([row('2026-01-05', 'income', 2000), row('2026-01-10', 'debt', 300), row('2026-01-11', 'expense', 500), row('2026-01-12', 'saving', 200)], 2026, TODAY)
    expect(y.totals.real).toEqual({ income: 2000, expenses: 500, savings: 200, debts: 300, balance: 1000 })
    expect(y.months[0].real.balance).toBe(1000)
  })

  it('un anno con soli risparmi o soli debiti ha dati', () => {
    expect(hasMovements(aggregateYear([row('2026-01-05', 'saving', 50)], 2026, TODAY).totals.real)).toBe(true)
    expect(hasMovements(aggregateYear([row('2026-01-05', 'debt', 50)], 2026, TODAY).totals.real)).toBe(true)
    expect(hasMovements(aggregateYear([], 2026, TODAY).totals.real)).toBe(false)
  })

  it('la somma dei mesi è il totale; gli eccezionali restano fuori da ordinary', () => {
    const y = aggregateYear([row('2026-01-05', 'income', 100), row('2026-02-05', 'income', 900, true), row('2026-03-01', 'expense', 40)], 2026, TODAY)
    expect(y.months.reduce((s, m) => s + m.real.balance, 0)).toBe(y.totals.real.balance)
    expect(y.totals.real.income).toBe(1000)
    expect(y.totals.ordinary.income).toBe(100)
    expect(y.hasExceptional).toBe(true)
  })
})

describe('mesi notevoli', () => {
  it('mesi vuoti, in corso e futuri non sono né migliori né peggiori', () => {
    const y = aggregateYear([
      row('2026-01-05', 'expense', 100), row('2026-02-05', 'expense', 300), // marzo vuoto: saldo 0
      row('2026-04-02', 'expense', 900), row('2026-06-02', 'expense', 5000),
    ], 2026, TODAY)
    expect(y.highlights.real.best?.label).toBe('Gen')
    expect(y.highlights.real.worst?.label).toBe('Feb')
    // il picco conta il mese in corso, non i futuri
    expect(y.highlights.real.topExpense?.label).toBe('Apr')
    expect(y.highlights.real.topIncome).toBeNull()
  })

  it('un solo mese concluso: nessun peggiore; nessuno concluso: nessun migliore', () => {
    const one = aggregateYear([row('2026-01-05', 'income', 100)], 2026, TODAY).highlights.real
    expect([one.best?.label, one.worst]).toEqual(['Gen', null])
    expect(aggregateYear([row('2026-04-05', 'income', 100)], 2026, TODAY).highlights.real.best).toBeNull()
  })

  it('un mese con soli eccezionali non conta in modalità ordinaria', () => {
    const h = aggregateYear([row('2026-01-05', 'income', 100), row('2026-02-05', 'expense', 9, true)], 2026, TODAY).highlights
    expect(h.real.worst?.label).toBe('Feb')
    expect(h.ordinary.worst).toBeNull()
  })
})

describe('stesso periodo', () => {
  const dates = ['01-10', '04-15', '04-16', '11-01']
  it('anno in corso e precedente si fermano allo stesso giorno', () => {
    const cur = aggregateYear(dates.map((d) => row(`2026-${d}`, 'expense', 10)), 2026, TODAY)
    const prev = aggregateYear(dates.map((d) => row(`2025-${d}`, 'expense', 10)), 2025, TODAY)
    expect(cur.toDate.real.expenses).toBe(20)
    expect(prev.toDate.real.expenses).toBe(20)
    expect(prev.totals.real.expenses).toBe(40)
    expect(cur.upcoming.expenses).toBe(20)
    expect(prev.upcoming.expenses).toBe(0)
  })

  it('a fine mese si confronta il mese intero, anche negli anni bisestili', () => {
    expect(comparisonCutoff('2026-04-15')).toBe('04-15')
    expect(comparisonCutoff('2029-02-28')).toBe('02-31')
    const leap = aggregateYear([row('2028-02-29', 'expense', 10)], 2028, '2029-02-28')
    expect(leap.toDate.real.expenses).toBe(10)
  })

  it('segnala da quale mese partono i dati', () => {
    expect(aggregateYear([row('2025-09-01', 'expense', 1)], 2025, TODAY).firstMonth).toBe(9)
    expect(aggregateYear([], 2025, TODAY).firstMonth).toBeNull()
  })
})
