// Ingressi del portamonete del mese (entrate attese, uscite fisse mancanti) e
// chiamata a computeSpendingPlan. Logica pura condivisa tra la dashboard
// mensile e l'API del widget: lo stesso mese deve dare lo stesso numero.
// Testata in tests/widget/.

import { computeSpendingPlan, type PlanExpense, type SpendingGroup, type SpendingPlan } from '@/lib/kakebo'
import { getMonthDateRange } from '@/lib/utils'

// Media robusta di una serie di valori, esclusi gli outlier (metodo IQR/Tukey).
// Con meno di 3 valori non ci sono abbastanza dati per distinguere un outlier
// da una variazione normale, quindi si usa la media semplice.
export function trimmedAverage(values: number[]): number {
  if (values.length === 0) return 0
  if (values.length < 3) {
    return values.reduce((a, b) => a + b, 0) / values.length
  }
  const sorted = [...values].sort((a, b) => a - b)
  const quartile = (arr: number[], q: number) => {
    const pos = (arr.length - 1) * q
    const base = Math.floor(pos)
    const rest = pos - base
    return arr[base + 1] !== undefined ? arr[base] + rest * (arr[base + 1] - arr[base]) : arr[base]
  }
  const q1 = quartile(sorted, 0.25)
  const q3 = quartile(sorted, 0.75)
  const iqr = q3 - q1
  const lower = q1 - 1.5 * iqr
  const upper = q3 + 1.5 * iqr
  const filtered = values.filter((v) => v >= lower && v <= upper)
  const finalValues = filtered.length > 0 ? filtered : values
  return finalValues.reduce((a, b) => a + b, 0) / finalValues.length
}

/** Primo giorno dei 12 mesi che precedono il mese indicato (base della stima). */
export function incomeHistoryStart(month: number, year: number): string {
  const d = new Date(year, month - 13, 1)
  return getMonthDateRange(d.getMonth() + 1, d.getFullYear()).startDate
}

/** Entrata mensile attesa: media robusta dei totali mensili delle entrate ordinarie passate. */
export function projectMonthlyIncome(history: { date: string; amount: number }[]): number {
  const byMonth: Record<string, number> = {}
  for (const t of history) {
    const key = t.date.slice(0, 7)
    byMonth[key] = (byMonth[key] || 0) + Number(t.amount)
  }
  return trimmedAverage(Object.values(byMonth))
}

/**
 * Entrate su cui basare saldo netto e portamonete. Finché il mese non ha
 * entrate ordinarie registrate vale la stima; le eccezionali si sommano sempre.
 */
export function resolveMonthIncome(ordinary: number, exceptional: number, projected: number): { income: number; estimated: boolean } {
  const estimated = ordinary === 0 && projected > 0
  return { income: (estimated ? projected : ordinary) + exceptional, estimated }
}

export interface MonthlyPlanInput {
  month: number
  year: number
  /** Oggi, YYYY-MM-DD */
  today: string
  income: number
  savings: number
  debts: number
  expenses: PlanExpense[]
  categories: { id: string; spending_group?: SpendingGroup | null }[]
  recurringModels: { id: string; amount: number; start_date: string; is_active: boolean }[]
}

export function groupsByCategory(categories: MonthlyPlanInput['categories']): Record<string, SpendingGroup | null> {
  return Object.fromEntries(categories.map((c) => [c.id, c.spending_group ?? null]))
}

export function buildMonthlyPlan(input: MonthlyPlanInput): SpendingPlan {
  const { categories, recurringModels, ...rest } = input
  // Modelli ricorrenti attivi già iniziati che nel mese non hanno ancora
  // un'occorrenza: uscite fisse attese, non ancora registrate
  const { endDate } = getMonthDateRange(input.month, input.year)
  const generated = new Set(input.expenses.map((t) => t.recurring_expense_id).filter(Boolean))
  const plannedFixed = recurringModels
    .filter((r) => r.is_active && r.start_date <= endDate && !generated.has(r.id))
    .map((r) => ({ amount: Number(r.amount) }))
  return computeSpendingPlan({ ...rest, groupByCategory: groupsByCategory(categories), plannedFixed })
}
