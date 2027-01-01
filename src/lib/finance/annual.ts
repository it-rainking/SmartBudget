// Aggregati della dashboard annuale. Logica pura, testata in
// tests/finance/annual.test.ts.
import { comparisonDay } from './monthly'

export interface AnnualRow {
  type: string
  amount: number
  date: string // YYYY-MM-DD
  is_exceptional: boolean | null
}

export interface Totals {
  income: number
  expenses: number
  savings: number
  debts: number
  /** entrate − spese − risparmi − debiti, come nella dashboard mensile */
  balance: number
}

/** `real` comprende i movimenti eccezionali, `ordinary` no */
export type AnnualMode = 'real' | 'ordinary'

export interface AnnualMonth {
  month: number
  label: string
  period: 'past' | 'current' | 'future'
  real: Totals
  ordinary: Totals
}

export interface AnnualHighlights {
  /** Solo mesi conclusi: a metà mese lo stipendio può mancare ancora */
  best: AnnualMonth | null
  /** null se c'è un solo mese da valutare: sarebbe uguale al migliore */
  worst: AnnualMonth | null
  /** Anche il mese in corso: un picco già raggiunto resta un picco */
  topIncome: AnnualMonth | null
  topExpense: AnnualMonth | null
}

const MONTH_LABELS = ['Gen', 'Feb', 'Mar', 'Apr', 'Mag', 'Giu', 'Lug', 'Ago', 'Set', 'Ott', 'Nov', 'Dic']
const FIELD: Record<string, 'income' | 'expenses' | 'savings' | 'debts'> = {
  income: 'income', expense: 'expenses', saving: 'savings', debt: 'debts',
}

const emptyTotals = (): Totals => ({ income: 0, expenses: 0, savings: 0, debts: 0, balance: 0 })

function add(totals: Totals, type: string, amount: number) {
  const field = FIELD[type]
  if (!field) return
  totals[field] += amount
  totals.balance += field === 'income' ? amount : -amount
}

const emptyByMode = (): Record<AnnualMode, Totals> => ({ real: emptyTotals(), ordinary: emptyTotals() })

export function hasMovements(t: Totals): boolean {
  return t.income > 0 || t.expenses > 0 || t.savings > 0 || t.debts > 0
}

function highlightsOf(months: AnnualMonth[], mode: AnnualMode): AnnualHighlights {
  const active = months.filter((m) => m.period !== 'future' && hasMovements(m[mode]))
  const closed = active.filter((m) => m.period === 'past')
  const max = (list: AnnualMonth[], value: (t: Totals) => number) =>
    list.reduce<AnnualMonth | null>((top, m) => (!top || value(m[mode]) > value(top[mode]) ? m : top), null)

  return {
    best: max(closed, (t) => t.balance),
    worst: closed.length > 1 ? max(closed, (t) => -t.balance) : null,
    topIncome: max(active.filter((m) => m[mode].income > 0), (t) => t.income),
    topExpense: max(active.filter((m) => m[mode].expenses > 0), (t) => t.expenses),
  }
}

/** Ultimo giorno (MM-DD) da includere nel confronto fra anni fatto in data `today` */
export function comparisonCutoff(today: string): string {
  const [y, m, d] = today.split('-').map(Number)
  const daysInMonth = new Date(y, m, 0).getDate()
  return `${today.slice(5, 7)}-${String(comparisonDay(d, daysInMonth)).padStart(2, '0')}`
}

/** `today` in formato YYYY-MM-DD, data locale */
export function aggregateYear(rows: AnnualRow[], year: number, today: string) {
  const thisMonth = today.slice(0, 7)
  const cutoff = comparisonCutoff(today)
  const months: AnnualMonth[] = MONTH_LABELS.map((label, i) => {
    const key = `${year}-${String(i + 1).padStart(2, '0')}`
    return {
      month: i + 1,
      label,
      period: key < thisMonth ? 'past' : key > thisMonth ? 'future' : 'current',
      ...emptyByMode(),
    }
  })
  const totals = emptyByMode()
  // Da inizio anno allo stesso giorno di oggi: base del confronto fra anni
  // quando quello selezionato è ancora in corso
  const toDate = emptyByMode()
  // Movimenti già inseriti con data futura, compresi nei totali
  const upcoming = emptyTotals()

  for (const row of rows) {
    const amount = Number(row.amount)
    const month = months[Number(row.date.slice(5, 7)) - 1]
    const modes: AnnualMode[] = row.is_exceptional ? ['real'] : ['real', 'ordinary']
    const beforeCutoff = row.date.slice(5) <= cutoff && row.date <= today
    for (const mode of modes) {
      add(month[mode], row.type, amount)
      add(totals[mode], row.type, amount)
      if (beforeCutoff) add(toDate[mode], row.type, amount)
    }
    if (row.date > today) add(upcoming, row.type, amount)
  }

  return {
    months,
    totals,
    toDate,
    upcoming,
    hasExceptional: rows.some((r) => r.is_exceptional),
    highlights: { real: highlightsOf(months, 'real'), ordinary: highlightsOf(months, 'ordinary') },
    /** Primo mese con movimenti (1-12), null se l'anno è vuoto */
    firstMonth: months.find((m) => hasMovements(m.real))?.month ?? null,
  }
}
