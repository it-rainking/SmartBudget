import { describe, expect, it } from 'vitest'
import {
  formatShare, formatShareOfIncome, isIncomeMeaningful, referenceIncome, resolveMonthIncome,
} from '@/lib/finance/monthly'

const today = '2026-12-24'
const month = '2026-12'
// Entrate mensili consecutive che finiscono a novembre 2026
const hist = (...amounts: number[]) => amounts.map((amount, i) => {
  const abs = 2026 * 12 + 10 - (amounts.length - 1 - i)
  return { date: `${Math.floor(abs / 12)}-${String((abs % 12) + 1).padStart(2, '0')}-27`, amount }
}).filter((t) => t.amount > 0)

// I numeri della segnalazione
const reported = { ordinaryIncome: 0.62, exceptionalIncome: 0, expenses: 1927.58, savings: 349.4, debts: 0 }

describe('referenceIncome', () => {
  it('usa la mediana: un mese da pochi centesimi non la sposta', () => {
    expect(referenceIncome(hist(2000, 2000, 0.62), month)).toBe(2000)
    expect(referenceIncome(hist(0.62, 1900, 2000), month)).toBe(1900)
  })
  it('regge la tredicesima', () => {
    expect(referenceIncome(hist(4000, 2000, 2000, 2000, 2000, 2000), month)).toBe(2000)
  })
  it('non stima con entrate irregolari', () => {
    expect(referenceIncome(hist(500, 3000, 0, 1800, 4000, 900), month)).toBe(0)
    expect(referenceIncome(hist(0.62, 2000), month)).toBe(0)
  })
  it('smette di stimare uno stipendio cessato', () => {
    expect(referenceIncome(hist(2000, 2000, 0, 0, 0), month)).toBe(0)
  })
  it('somma gli accrediti dello stesso mese e ignora dal mese limite in poi', () => {
    expect(referenceIncome([
      { date: '2026-11-10', amount: 1000 }, { date: '2026-11-25', amount: 1000 },
      { date: '2026-12-01', amount: 9999 },
    ], month)).toBe(2000)
  })
  it('attraversa il cambio d\'anno e senza storico vale 0', () => {
    expect(referenceIncome([{ date: '2025-12-27', amount: 2000 }, { date: '2026-01-27', amount: 2000 }], '2026-02')).toBe(2000)
    expect(referenceIncome([], month)).toBe(0)
  })
})

describe('resolveMonthIncome', () => {
  it('0,62 € senza storico: percentuali non calcolabili, saldo reale', () => {
    const r = resolveMonthIncome(reported, { reference: 0, month, today })
    expect(r.isEstimated).toBe(false)
    expect(r.expenseShare).toBeNull()
    expect(r.savingsShare).toBeNull()
    expect(r.balance).toBeCloseTo(-2276.36, 2)
  })
  it('0,62 € con storico di 2.000 €: stima, 96% e 17%', () => {
    const r = resolveMonthIncome(reported, { reference: 2000, month, today })
    expect(r.isEstimated).toBe(true)
    expect(formatShare(r.expenseShare)).toBe('96%')
    expect(formatShare(r.savingsShare)).toBe('17%')
    expect(r.balance).toBeCloseTo(-276.98, 2)
  })
  it('mese chiuso: mai stime', () => {
    const r = resolveMonthIncome(
      { ordinaryIncome: 0, exceptionalIncome: 0, expenses: 900, savings: 0, debts: 0 },
      { reference: 2000, month: '2026-08', today },
    )
    expect(r.isEstimated).toBe(false)
    expect(r.balance).toBe(-900)
  })
  it('stipendio in due parti: la prima metà non spegne la stima', () => {
    const at = (ordinaryIncome: number) =>
      resolveMonthIncome({ ...reported, ordinaryIncome }, { reference: 2000, month, today })
    expect(at(1000)).toMatchObject({ isEstimated: true, income: 2000 })
    expect(at(1600)).toMatchObject({ isEstimated: false, income: 1600 })
    expect(at(2000)).toMatchObject({ isEstimated: false, income: 2000 })
  })
  it('storico fatto di soli centesimi: nessuna stima', () => {
    const r = resolveMonthIncome({ ...reported, ordinaryIncome: 0 }, { reference: 0.62, month, today })
    expect(r.isEstimated).toBe(false)
    expect(r.expenseShare).toBeNull()
  })
  it('le entrate eccezionali si sommano alla stima, con una base sola', () => {
    const r = resolveMonthIncome(
      { ordinaryIncome: 0, exceptionalIncome: 500, expenses: 1900, savings: 100, debts: 0 },
      { reference: 2000, month, today },
    )
    expect(r.income).toBe(2500)
    expect(r.balance).toBe(500)
    expect(formatShare(r.savingsShare)).toBe('4%')
  })
  it('i debiti contano fra le uscite', () => {
    const r = resolveMonthIncome(
      { ordinaryIncome: 1000, exceptionalIncome: 0, expenses: 300, savings: 50, debts: 600 },
      { reference: 0, month, today },
    )
    expect(r.balance).toBe(50)
    expect(r.debtShare).toBe(0.6)
  })
  it('mese vuoto: niente NaN', () => {
    const r = resolveMonthIncome(
      { ordinaryIncome: 0, exceptionalIncome: 0, expenses: 0, savings: 0, debts: 0 },
      { reference: 0, month, today },
    )
    expect(r).toMatchObject({ income: 0, balance: 0, expenseShare: null })
  })
  it('nessuna quota mostrata supera 10 volte le entrate', () => {
    for (const ordinaryIncome of [0, 0.01, 0.62, 1, 5, 100, 227, 228, 500, 2500]) {
      const r = resolveMonthIncome({ ...reported, ordinaryIncome }, { reference: 0, month, today })
      expect(r.expenseShare ?? 0).toBeLessThanOrEqual(10)
      expect(formatShare(r.expenseShare)).not.toMatch(/\d{4,}/)
    }
  })
})

describe('formati', () => {
  it('formatShare', () => {
    expect(formatShare(null)).toBe('—')
    expect(formatShare(0)).toBe('0%')
    expect(formatShare(0.003)).toBe('<1%')
    expect(formatShare(2)).toBe('200%')
    expect(formatShare(3.42)).toBe('3,4 volte')
  })
  it('formatShareOfIncome concorda la preposizione', () => {
    expect(formatShareOfIncome(0.17)).toBe('17% delle entrate')
    expect(formatShareOfIncome(3.42)).toBe('3,4 volte le entrate')
  })
  it('isIncomeMeaningful: confine al 10% delle uscite', () => {
    expect(isIncomeMeaningful(100, 1000)).toBe(true)
    expect(isIncomeMeaningful(99, 1000)).toBe(false)
    expect(isIncomeMeaningful(0, 0)).toBe(false)
  })
})
