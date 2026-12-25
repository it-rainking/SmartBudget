// Regole degli obiettivi: avanzamento, scadenza, ritmo necessario. Logica
// pura, testata in tests/goals.

interface GoalAmounts {
  current_amount: number
  target_amount: number
}

const cents = (n: number) => Math.round(Number(n) * 100)

export function isGoalReached(g: GoalAmounts): boolean {
  return cents(g.target_amount) > 0 && cents(g.current_amount) >= cents(g.target_amount)
}

/**
 * Percentuale intera, arrotondata per difetto: 996 € su 1.000 € è 99%, il 100%
 * vuol dire obiettivo raggiunto. Oltre il target resta 100.
 */
export function goalPercent(g: GoalAmounts): number {
  const target = cents(g.target_amount)
  if (target <= 0) return 0
  return Math.max(0, Math.min(100, Math.floor((cents(g.current_amount) * 100) / target)))
}

/** "99%", "<1%" se si è appena cominciato */
export function formatGoalPercent(g: GoalAmounts): string {
  const pct = goalPercent(g)
  return pct === 0 && cents(g.current_amount) > 0 && cents(g.target_amount) > 0 ? '<1%' : `${pct}%`
}

/**
 * Avanzamento di più obiettivi. Ognuno conta al massimo per il proprio target:
 * i soldi in più su uno non fanno avanzare gli altri.
 */
export function overallProgress(goals: GoalAmounts[]) {
  let target = 0
  let counted = 0
  let saved = 0
  for (const g of goals) {
    target += cents(g.target_amount)
    saved += cents(g.current_amount)
    counted += Math.min(cents(g.current_amount), cents(g.target_amount))
  }
  return {
    target_amount: target / 100,
    /** Quanto conta per l'avanzamento */
    current_amount: counted / 100,
    /** Versato in tutto, eccedenze comprese */
    saved: saved / 100,
    excess: (saved - counted) / 100,
  }
}

/** Giorni di calendario da `today` a `date` (YYYY-MM-DD). In UTC: con le date
 *  locali il cambio dell'ora aggiunge o toglie un giorno. */
export function daysBetween(today: string, date: string): number {
  const utc = (s: string) => {
    const [y, m, d] = s.split('-').map(Number)
    return Date.UTC(y, m - 1, d)
  }
  return Math.round((utc(date) - utc(today)) / 86400000)
}

export interface GoalDeadline {
  /** Il giorno della scadenza è ancora utile: è superata solo dal giorno dopo */
  status: 'overdue' | 'soon' | 'later'
  label: string | null
}

const URGENT_DAYS = 30

export function goalDeadline(deadline: string, today: string): GoalDeadline {
  const days = daysBetween(today, deadline)
  if (days < 0) return { status: 'overdue', label: days === -1 ? 'Scaduto ieri' : `Scaduto da ${-days} giorni` }
  if (days > URGENT_DAYS) return { status: 'later', label: null }
  return { status: 'soon', label: days === 0 ? 'Scade oggi' : days === 1 ? 'Scade domani' : `Scade tra ${days} giorni` }
}

/**
 * Versamenti mensili che restano prima della scadenza, il primo subito:
 * 15 gennaio → 15 giugno = 5; 15 gennaio → 30 giugno = 6. 0 se è superata.
 */
export function monthsLeft(deadline: string, today: string): number {
  if (deadline < today) return 0
  const [y, m, d] = deadline.split('-').map(Number)
  const [ty, tm, td] = today.split('-').map(Number)
  return Math.max(1, (y - ty) * 12 + (m - tm) + (d > td ? 1 : 0))
}
