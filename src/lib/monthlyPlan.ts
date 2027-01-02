// Ingressi del portamonete del mese (uscite fisse mancanti, gruppi) e chiamata a
// computeSpendingPlan. Le entrate attese sono in finance/monthly.ts. Logica pura condivisa tra la dashboard
// mensile e l'API del widget: lo stesso mese deve dare lo stesso numero.
// Testata in tests/widget/.

import { computeSpendingPlan, type PlanExpense, type SpendingGroup, type SpendingPlan } from '@/lib/kakebo'
import { getMonthDateRange } from '@/lib/utils'

/** Primo giorno dei 12 mesi che precedono il mese indicato (base della stima). */
export function incomeHistoryStart(month: number, year: number): string {
  const d = new Date(year, month - 13, 1)
  return getMonthDateRange(d.getMonth() + 1, d.getFullYear()).startDate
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
