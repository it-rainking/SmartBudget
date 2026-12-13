// Righe da inserire in `transactions` per l'import di un estratto conto,
// controlli prima dell'invio e messaggi d'errore leggibili.
// Logica pura: il hook useImportStatement fa solo le chiamate a Supabase.

import type { ReviewItem } from './dedupe'

export type TxType = 'income' | 'expense' | 'saving'

/** Righe per lotto: se un lotto fallisce, restano fuori al massimo 200 movimenti. */
export const IMPORT_BATCH_SIZE = 200
/** Id per singola query `.in('id', ...)`: oltre, l'URL diventa troppo lungo. */
export const UPDATE_ID_CHUNK = 100
/** Nome della categoria di ripiego, creata per ogni tipo al primo uso. */
export const UNCATEGORIZED_NAME = 'Non categorizzato'
// DECIMAL(12,2): massimo 10 cifre intere
const MAX_AMOUNT = 9_999_999_999.99

export interface ImportRow {
  user_id: string
  date: string
  type: TxType
  amount: number
  description: string | null
  payment_method: string | null
  category_id: string
  import_source: string
  external_id: string
  is_exceptional: false
}

export interface InvalidRow {
  line: number
  description: string
  reason: string
}

export interface BuildRowsContext {
  userId: string
  /** Categorie concordate, chiave `tipo|categoryKey` (es. `saving|investimenti`). */
  categoryIds: ReadonlyMap<string, string | null>
  /** "Non categorizzato" per tipo; null se non è stato possibile crearla. */
  fallbackIds: Readonly<Record<TxType, string | null>>
}

/** Vero se la data è YYYY-MM-DD ed esiste nel calendario. */
export function isValidIsoDate(date: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  if (!m) return false
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  if (mo < 1 || mo > 12 || d < 1) return false
  const days = new Date(Date.UTC(y, mo, 0)).getUTCDate()
  return d <= days
}

export function buildImportRows(items: ReviewItem[], ctx: BuildRowsContext): { rows: ImportRow[]; invalid: InvalidRow[] } {
  const rows: ImportRow[] = []
  const invalid: InvalidRow[] = []

  for (const i of items) {
    const bad = (reason: string) => invalid.push({ line: i.line, description: i.description, reason })
    const categoryId = (i.categoryKey ? ctx.categoryIds.get(`${i.type}|${i.categoryKey}`) : null) ?? ctx.fallbackIds[i.type]

    if (!isValidIsoDate(i.date)) { bad(`data non valida (${i.date || 'vuota'})`); continue }
    if (!Number.isFinite(i.amount) || i.amount <= 0) { bad(`importo non valido (${i.amount})`); continue }
    if (i.amount > MAX_AMOUNT) { bad(`importo troppo grande (${i.amount})`); continue }
    if (!i.external_id) { bad('impronta del movimento mancante'); continue }
    if (!categoryId) { bad(`categoria "${UNCATEGORIZED_NAME}" non disponibile per questo tipo di movimento`); continue }

    rows.push({
      user_id: ctx.userId,
      date: i.date,
      type: i.type,
      amount: Math.round(i.amount * 100) / 100,
      description: i.description || null,
      payment_method: i.payment_method,
      category_id: categoryId,
      import_source: i.source,
      external_id: i.external_id,
      is_exceptional: false,
    })
  }
  return { rows, invalid }
}

export function chunk<T>(list: readonly T[], size: number): T[][] {
  const out: T[][] = []
  for (let k = 0; k < list.length; k += size) out.push(list.slice(k, k + size))
  return out
}

/** Elenco leggibile delle righe scartate dal controllo (le prime `max`). */
export function describeInvalidRows(invalid: InvalidRow[], max = 5): string {
  const shown = invalid.slice(0, max).map(r => `riga ${r.line}${r.description ? ` (${r.description})` : ''}: ${r.reason}`)
  const more = invalid.length > max ? `; e altre ${invalid.length - max}` : ''
  return `${invalid.length} movimenti non validi, nessuno importato. ${shown.join('; ')}${more}`
}

interface ErrorLike { message?: unknown; code?: unknown; details?: unknown; hint?: unknown }

/** Spiegazione in italiano dei codici Postgres/PostgREST più probabili. */
function explainCode(code: string, details: string): string | null {
  switch (code) {
    case '23502': {
      const col = /column "([^"]+)"/.exec(details)?.[1]
      return `campo obbligatorio mancante${col ? ` (${col})` : ''}`
    }
    case '23514': return 'un valore non rispetta i vincoli della tabella'
    case '23503': return 'una categoria collegata non esiste più'
    case '22008': case '22007': return 'data non valida'
    case '22003': return 'importo fuori dai limiti consentiti'
    case '42501': return 'permesso negato dal database (sessione scaduta? rientra e riprova)'
    case '57014': return 'il database ha impiegato troppo tempo a rispondere'
    default: return null
  }
}

/**
 * Messaggio leggibile per qualunque errore: Error, PostgrestError (oggetto
 * semplice, non istanza di Error) o altro.
 */
export function errorMessage(err: unknown, fallback = 'Errore sconosciuto'): string {
  if (typeof err === 'string') return err || fallback
  if (err && typeof err === 'object') {
    const e = err as ErrorLike
    const msg = typeof e.message === 'string' ? e.message : ''
    const code = typeof e.code === 'string' ? e.code : ''
    const details = [e.details, e.hint].filter(x => typeof x === 'string' && x).join(' ')
    if (msg === 'Failed to fetch' || msg === 'Load failed' || msg === 'NetworkError when attempting to fetch resource.') {
      return 'Connessione al server interrotta: controlla la rete e riprova'
    }
    const explained = code ? explainCode(code, `${msg} ${details}`) : null
    const base = explained ? `${explained}: ${msg}` : msg
    if (!base) return fallback
    return code ? `${base} [${code}]` : base
  }
  return fallback
}

/** Errore di un lotto dell'import, con l'intervallo di righe e cosa fare. */
export function batchError(err: unknown, opts: { from: number; to: number; total: number; insertedBefore: number }): Error {
  const where = opts.total > IMPORT_BATCH_SIZE ? `Movimenti ${opts.from}-${opts.to} di ${opts.total}: ` : ''
  const after = opts.insertedBefore > 0
    ? ` I ${opts.insertedBefore} movimenti precedenti sono già stati importati: riprova, quelli già presenti vengono saltati.`
    : ''
  return new Error(`${where}${errorMessage(err, 'errore del database')}.${after}`)
}

export interface UncategorizedTx {
  id: string
  type: TxType
  description: string | null
  amount: number
}

export interface UncategorizedGroup {
  key: string
  type: TxType
  description: string
  ids: string[]
  total: number
}

/** Raggruppa per tipo e descrizione (senza maiuscole e spazi ai bordi), dal gruppo più numeroso. */
export function groupUncategorized(list: UncategorizedTx[]): UncategorizedGroup[] {
  const groups = new Map<string, UncategorizedGroup>()
  for (const t of list) {
    const desc = (t.description ?? '').trim()
    const key = `${t.type}|${desc.toLowerCase()}`
    const g = groups.get(key) ?? { key, type: t.type, description: desc || '(senza descrizione)', ids: [], total: 0 }
    g.ids.push(t.id)
    g.total = Math.round((g.total + Number(t.amount)) * 100) / 100
    groups.set(key, g)
  }
  return [...groups.values()].sort((a, b) => b.ids.length - a.ids.length || b.total - a.total || a.description.localeCompare(b.description))
}
