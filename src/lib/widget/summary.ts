// Numeri del widget iOS (scriptable/smartbudget-widget.js), calcolati dalle
// righe del database. Logica pura, testata in tests/widget/.

import { expenseGroup, type PlanExpense, type SpendingGroup } from '@/lib/kakebo'
import { historyCutoff, referenceIncome, resolveMonthIncome } from '@/lib/finance/monthly'
import { buildMonthlyPlan, groupsByCategory } from '@/lib/monthlyPlan'
import { isSpiccioliCategory } from '@/lib/spiccioli'
import { daysBetween, getMonthDateRange } from '@/lib/utils'

/** Oltre questi giorni dall'ultima spesa variabile, gli euro al giorno non sono affidabili. */
export const STALE_AFTER_DAYS = 3

export interface WidgetTx extends PlanExpense {
  type: 'income' | 'expense' | 'saving' | 'debt'
}

export interface WidgetInput {
  /** Oggi, YYYY-MM-DD */
  today: string
  currency: string
  /** Movimenti dal mese precedente (per la data dell'ultima spesa) a fine mese corrente */
  transactions: WidgetTx[]
  /** Entrate ordinarie dei 12 mesi precedenti */
  incomeHistory: { date: string; amount: number }[]
  expenseCategories: { id: string; spending_group: SpendingGroup | null }[]
  savingCategories: { id: string; name: string }[]
  recurringModels: { id: string; amount: number; start_date: string; is_active: boolean }[]
}

export interface WidgetSummary {
  currency: string
  /**
   * Numero principale:
   * - perDay: euro al giorno fino a fine mese;
   * - remaining: residuo del mese, quando le spese registrate sono vecchie;
   * - over: di quanto è sforato il budget variabile.
   */
  headline: { kind: 'perDay' | 'remaining' | 'over'; amount: number }
  incomeEstimated: boolean
  week: { startDay: number; endDay: number; spent: number; target: number }
  /** Tutte le spese del mese, come nella dashboard */
  spent: number
  /** null = nessun arrotondamento ancora importato nel mese */
  spiccioli: number | null
  otherSavings: number
  /** Ultima spesa variabile registrata, YYYY-MM-DD; null se manca da oltre un mese */
  lastExpenseDate: string | null
  stale: boolean
}

const round2 = (n: number) => Math.round(n * 100) / 100

export function buildWidgetSummary(input: WidgetInput): WidgetSummary {
  const { today } = input
  const [year, month] = today.split('-').map(Number)
  const { startDate, endDate } = getMonthDateRange(month, year)
  const current = input.transactions.filter((t) => t.date >= startDate && t.date <= endDate)
  const total = (rows: WidgetTx[]) => rows.reduce((s, t) => s + Number(t.amount), 0)

  const incomes = current.filter((t) => t.type === 'income')
  const expenses = current.filter((t) => t.type === 'expense')
  const savings = current.filter((t) => t.type === 'saving')
  const debts = total(current.filter((t) => t.type === 'debt'))
  // Stesse regole della dashboard mensile (useMonthlyKPIs)
  const monthKey = today.slice(0, 7)
  const { income, isEstimated } = resolveMonthIncome(
    {
      ordinaryIncome: total(incomes.filter((t) => !t.is_exceptional)),
      exceptionalIncome: total(incomes.filter((t) => t.is_exceptional)),
      expenses: total(expenses),
      savings: total(savings),
      debts,
    },
    { reference: referenceIncome(input.incomeHistory, historyCutoff(monthKey, today)), month: monthKey, today },
  )

  const plan = buildMonthlyPlan({
    month,
    year,
    today,
    income,
    savings: total(savings),
    debts,
    expenses,
    categories: input.expenseCategories,
    recurringModels: input.recurringModels,
  })

  // Affitto, abbonamenti e rate si registrano da soli: contarli farebbe
  // sembrare aggiornati dei dati vecchi.
  const groups = groupsByCategory(input.expenseCategories)
  const lastExpenseDate = input.transactions
    .filter((t) => t.type === 'expense' && t.date <= today && expenseGroup(t, groups) !== 'fixed')
    .reduce<string | null>((last, t) => (last === null || t.date > last ? t.date : last), null)
  const stale = lastExpenseDate === null || daysBetween(lastExpenseDate, today) > STALE_AFTER_DAYS

  const spiccioliIds = new Set(input.savingCategories.filter((c) => isSpiccioliCategory(c.name)).map((c) => c.id))
  const isSpiccioli = (t: WidgetTx) => t.category_id !== null && spiccioliIds.has(t.category_id)
  const spiccioliRows = savings.filter(isSpiccioli)

  // Le settimane coprono tutto il mese: quella corrente esiste sempre
  const week = plan.weeks.find((w) => w.status === 'current')!

  return {
    currency: input.currency,
    headline: plan.remaining < 0
      ? { kind: 'over', amount: round2(-plan.remaining) }
      : stale
        ? { kind: 'remaining', amount: plan.remaining }
        : { kind: 'perDay', amount: plan.perDayLeft },
    incomeEstimated: isEstimated,
    week: { startDay: week.startDay, endDay: week.endDay, spent: week.spent, target: week.target },
    spent: round2(total(expenses)),
    spiccioli: spiccioliRows.length > 0 ? round2(total(spiccioliRows)) : null,
    otherSavings: round2(total(savings.filter((t) => !isSpiccioli(t)))),
    lastExpenseDate,
    stale,
  }
}
