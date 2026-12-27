import { describe, expect, it } from 'vitest'
import { incomeHistoryStart, projectMonthlyIncome, resolveMonthIncome, trimmedAverage } from '@/lib/monthlyPlan'
import { buildWidgetSummary, type WidgetInput, type WidgetTx } from '@/lib/widget/summary'

const tx = (o: Partial<WidgetTx>): WidgetTx => ({
  type: 'expense',
  amount: 10,
  date: '2026-12-26',
  category_id: null,
  payment_method: null,
  is_exceptional: false,
  is_recurring: false,
  recurring_expense_id: null,
  installment_plan_id: null,
  ...o,
})

// Domenica 27 dicembre 2026: settimana 21-27, 5 giorni rimasti
const base = (o: Partial<WidgetInput> = {}): WidgetInput => ({
  today: '2026-12-27',
  currency: 'EUR',
  transactions: [
    tx({ type: 'income', amount: 2000, date: '2026-12-01' }),
    tx({ amount: 800, date: '2026-12-02', recurring_expense_id: 'affitto' }),
    tx({ amount: 300, date: '2026-12-10' }),
    tx({ amount: 100, date: '2026-12-26' }),
    tx({ type: 'saving', amount: 200, date: '2026-12-07', category_id: 'inv' }),
    tx({ type: 'saving', amount: 3.2, date: '2026-12-08', category_id: 'spi' }),
    tx({ type: 'saving', amount: 1.8, date: '2026-12-09', category_id: 'spi' }),
  ],
  incomeHistory: [],
  expenseCategories: [{ id: 'casa', spending_group: 'fixed' }],
  savingCategories: [{ id: 'inv', name: 'Investimenti' }, { id: 'spi', name: ' spiccioli ' }],
  recurringModels: [{ id: 'affitto', amount: 800, start_date: '2026-01-01', is_active: true }],
  ...o,
})

describe('buildWidgetSummary', () => {
  it('spese recenti: euro al giorno e totali del mese', () => {
    // 2000 − 800 − 205 − 400 = 595, diviso 5 giorni
    expect(buildWidgetSummary(base())).toMatchObject({
      headline: { kind: 'perDay', amount: 119 },
      incomeEstimated: false,
      week: { startDay: 21, endDay: 27, spent: 100 },
      spent: 1200,
      spiccioli: 5,
      otherSavings: 200,
      lastExpenseDate: '2026-12-26',
      stale: false,
    })
  })

  it('ultima spesa: 3 giorni fa è recente, 4 no', () => {
    const at = (date: string) => buildWidgetSummary(base({ transactions: [tx({ type: 'income', amount: 1000, date: '2026-12-01' }), tx({ date })] }))
    expect(at('2026-12-24')).toMatchObject({ stale: false, headline: { kind: 'perDay' } })
    expect(at('2026-12-23')).toMatchObject({ stale: true, headline: { kind: 'remaining', amount: 190 } })
  })

  it('spese fisse e future non fanno sembrare freschi i dati', () => {
    const s = buildWidgetSummary(base({
      transactions: [
        tx({ type: 'income', amount: 3000, date: '2026-12-01' }),
        tx({ date: '2026-12-15' }),
        tx({ date: '2026-12-26', category_id: 'casa' }),
        tx({ date: '2026-12-26', installment_plan_id: 'p' }),
        tx({ date: '2026-12-26', recurring_expense_id: 'affitto' }),
        tx({ date: '2026-12-30' }),
      ],
    }))
    expect(s).toMatchObject({ lastExpenseDate: '2026-12-15', stale: true })
  })

  it('a inizio mese vale l\'ultima spesa del mese prima, che non entra nei totali', () => {
    const s = buildWidgetSummary(base({
      today: '2027-01-01',
      transactions: [tx({ date: '2026-12-31', amount: 40 })],
      incomeHistory: [{ date: '2026-11-27', amount: 3100 }, { date: '2026-12-27', amount: 3100 }],
      recurringModels: [],
    }))
    expect(s).toMatchObject({ lastExpenseDate: '2026-12-31', stale: false, spent: 0, incomeEstimated: true, headline: { kind: 'perDay', amount: 100 } })
  })

  it('budget sforato: importo positivo, anche con dati vecchi', () => {
    const s = buildWidgetSummary(base({ transactions: [tx({ type: 'income', amount: 100, date: '2026-12-01' }), tx({ amount: 150, date: '2026-12-02' })], recurringModels: [] }))
    expect(s).toMatchObject({ stale: true, headline: { kind: 'over', amount: 50 } })
  })

  it('la ricorrenza non ancora registrata riduce comunque il budget', () => {
    const input = base()
    const without = { ...input, transactions: input.transactions.filter((t) => t.recurring_expense_id !== 'affitto') }
    expect(buildWidgetSummary(without).headline).toEqual(buildWidgetSummary(input).headline)
  })

  it('senza spiccioli né spese: null, non zero', () => {
    expect(buildWidgetSummary(base({ transactions: [] }))).toMatchObject({ spiccioli: null, otherSavings: 0, lastExpenseDate: null, stale: true })
  })
})

describe('entrate attese', () => {
  it('stima solo senza entrate ordinarie; le eccezionali si sommano sempre', () => {
    expect(resolveMonthIncome(0, 100, 2000)).toEqual({ income: 2100, estimated: true })
    expect(resolveMonthIncome(1800, 100, 2000)).toEqual({ income: 1900, estimated: false })
    expect(resolveMonthIncome(0, 100, 0)).toEqual({ income: 100, estimated: false })
  })

  it('media dei totali mensili senza outlier', () => {
    expect(trimmedAverage([])).toBe(0)
    expect(trimmedAverage([10, 20])).toBe(15)
    expect(trimmedAverage([100, 100, 100, 100, 1000])).toBe(100)
    expect(projectMonthlyIncome([{ date: '2026-01-05', amount: 500 }, { date: '2026-01-25', amount: 500 }, { date: '2026-02-25', amount: 2000 }])).toBe(1500)
  })

  it('storico: 12 mesi prima, anche a cavallo d\'anno', () => {
    expect(incomeHistoryStart(12, 2026)).toBe('2025-12-01')
    expect(incomeHistoryStart(1, 2027)).toBe('2026-01-01')
  })
})
