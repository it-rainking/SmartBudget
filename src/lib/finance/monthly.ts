// Regole di calcolo delle entrate del mese e delle percentuali che ne
// derivano. Logica pura, senza React né Supabase: testata in tests/finance.
//
// Il problema che risolvono: con 0,62 € di interessi registrati e lo stipendio
// non ancora arrivato, dividere per le entrate del mese dà "310900%".

/** Sotto questa quota dell'entrata tipica, lo stipendio si considera non ancora arrivato */
export const MIN_INCOME_VS_REFERENCE = 0.8
/** Sotto questa quota delle uscite, le entrate non reggono una percentuale */
export const MIN_INCOME_VS_OUTFLOW = 0.1
/** Scarto mediano massimo (sulla mediana) perché uno storico sia abbastanza regolare */
const MAX_HISTORY_DEVIATION = 0.25

export interface DatedAmount {
  date: string // YYYY-MM-DD
  amount: number
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

const monthIndex = (key: string) => Number(key.slice(0, 4)) * 12 + Number(key.slice(5, 7)) - 1

/**
 * Entrata mensile tipica: mediana dei mesi prima di `beforeMonth` (YYYY-MM,
 * escluso), a partire dal primo con entrate. I mesi vuoti valgono zero, così
 * uno stipendio cessato smette di essere stimato. La mediana non si lascia
 * spostare da un mese con pochi centesimi, come faceva la media.
 * Restituisce 0 (nessuna stima) se lo storico manca o è troppo irregolare.
 */
export function referenceIncome(history: DatedAmount[], beforeMonth: string): number {
  const byMonth = new Map<number, number>()
  for (const t of history) {
    const key = t.date.slice(0, 7)
    if (key >= beforeMonth) continue
    const i = monthIndex(key)
    byMonth.set(i, (byMonth.get(i) ?? 0) + Number(t.amount))
  }
  if (byMonth.size === 0) return 0

  const first = Math.min(...byMonth.keys())
  const totals: number[] = []
  for (let i = first; i < monthIndex(beforeMonth); i++) totals.push(byMonth.get(i) ?? 0)

  const typical = median(totals)
  if (typical <= 0) return 0
  const deviation = median(totals.map((v) => Math.abs(v - typical)))
  return deviation <= typical * MAX_HISTORY_DEVIATION ? typical : 0
}

/** Entrate abbastanza grandi, rispetto alle uscite, da poterci calcolare una percentuale */
export function isIncomeMeaningful(income: number, outflow: number): boolean {
  return income > 0 && income >= outflow * MIN_INCOME_VS_OUTFLOW
}

/** Quota delle entrate (0,17 = 17%), oppure null se il rapporto non dice nulla */
export function shareOfIncome(value: number, income: number, outflow: number): number | null {
  return isIncomeMeaningful(income, outflow) ? value / income : null
}

export interface MonthTotals {
  ordinaryIncome: number
  exceptionalIncome: number
  expenses: number
  savings: number
  debts: number
}

export interface MonthIncome {
  /** Base unica di saldo netto, portamonete e percentuali (eccezionali incluse) */
  income: number
  /** Parte ordinaria di `income`: stimata oppure registrata */
  ordinaryIncome: number
  isEstimated: boolean
  /** Spese + risparmi + debiti */
  outflow: number
  balance: number
  /** null = percentuale non calcolabile, da mostrare come "—" e mai come 0% */
  expenseShare: number | null
  savingsShare: number | null
  debtShare: number | null
}

/**
 * Entrate da usare per il mese `month` (YYYY-MM). Nei mesi chiusi contano solo
 * quelle registrate. Nel mese in corso e nei futuri, finché le ordinarie sono
 * ben sotto l'entrata tipica, si usa quest'ultima.
 */
export function resolveMonthIncome(
  totals: MonthTotals,
  opts: { reference: number; month: string; today: string },
): MonthIncome {
  const outflow = totals.expenses + totals.savings + totals.debts
  const isClosed = opts.month < opts.today.slice(0, 7)
  const isEstimated = !isClosed
    && isIncomeMeaningful(opts.reference, outflow)
    && totals.ordinaryIncome < opts.reference * MIN_INCOME_VS_REFERENCE

  const ordinaryIncome = isEstimated ? opts.reference : totals.ordinaryIncome
  const income = ordinaryIncome + totals.exceptionalIncome
  return {
    income,
    ordinaryIncome,
    isEstimated,
    outflow,
    balance: income - outflow,
    expenseShare: shareOfIncome(totals.expenses, income, outflow),
    savingsShare: shareOfIncome(totals.savings, income, outflow),
    debtShare: shareOfIncome(totals.debts, income, outflow),
  }
}

/** "17%", "<1%", "3,4 volte" oltre il 200%, "—" se non calcolabile */
export function formatShare(share: number | null): string {
  if (share === null) return '—'
  if (share > 2) return `${share.toLocaleString('it-IT', { maximumFractionDigits: 1 })} volte`
  if (share > 0 && share < 0.005) return '<1%'
  return `${Math.round(share * 100)}%`
}

/** Come formatShare, con il complemento: "17% delle entrate", "3,4 volte le entrate" */
export function formatShareOfIncome(share: number | null): string {
  if (share === null) return '—'
  return `${formatShare(share)} ${share > 2 ? 'le' : 'delle'} entrate`
}

/** Mese (YYYY-MM) da cui fermarsi nel leggere lo storico: contano solo i mesi chiusi */
export function historyCutoff(month: string, today: string): string {
  const current = today.slice(0, 7)
  return month < current ? month : current
}

/**
 * Ultimo giorno del mese precedente da includere nel confronto. A mese in corso
 * è lo stesso giorno di oggi; a mese finito è tutto il mese precedente, anche
 * se più lungo (febbraio contro tutti i 31 giorni di gennaio).
 */
export function comparisonDay(elapsedDays: number, daysInMonth: number): number {
  return elapsedDays >= daysInMonth ? 31 : elapsedDays
}

/** Sotto questa quota del valore attuale, la base non regge una variazione percentuale */
const MIN_BASE_VS_CURRENT = 0.1

/**
 * Variazione relativa (0,5 = +50%), oppure null se la base è assente o
 * trascurabile, o se un saldo passa in negativo ("-150%" non si legge)
 */
export function relativeChange(current: number, previous: number): number | null {
  if (previous <= 0 || current < 0 || previous < Math.abs(current) * MIN_BASE_VS_CURRENT) return null
  return (current - previous) / previous
}

/**
 * Variazione pronta da mostrare: "+24%", "×3,8" oltre il +200%, oppure la
 * differenza in valuta se la percentuale non direbbe nulla. `signed: false`
 * toglie il segno, per chi mostra già una freccia.
 */
export function describeChange(
  current: number,
  previous: number,
  fmt: (n: number) => string,
  { signed = true }: { signed?: boolean } = {},
): string {
  const change = relativeChange(current, previous)
  const diff = current - previous
  if (change !== null && change > 2) {
    return `×${(current / previous).toLocaleString('it-IT', { maximumFractionDigits: 1 })}`
  }
  const sign = !signed || diff === 0 ? '' : diff > 0 ? '+' : '-'
  if (change === null) return `${sign}${fmt(Math.abs(diff))}`
  const pct = Math.abs(Math.round(change * 100))
  return `${pct === 0 ? '' : sign}${pct}%`
}
