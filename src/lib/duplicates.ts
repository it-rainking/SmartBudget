// Rilevamento di possibili doppioni tra le transazioni di un elenco (logica
// pura, testata in tests/duplicates/duplicates.test.ts).
//
// Abbinamento a step, dal più probabile al meno: ogni transazione finisce nel
// primo step che la abbina e non viene più considerata.
// 1. importo uguale al centesimo, stesso giorno (gruppi di 2 o più);
// 2. importo simile, stesso giorno (solo coppie);
// 3. importo uguale, entro EQUAL_MAX_DAY_GAP giorni (gruppi di 2 o più);
// 4. importo simile, entro SIMILAR_MAX_DAY_GAP giorni (solo coppie).
// "Simile" = scarto entro DESCRIPTION_AMOUNT_TOLERANCE e descrizioni simili
// (descriptionSimilarity): senza la descrizione due caffè da 1,50 e 1,60 in bar
// diversi sarebbero doppioni. Gli importi simili restano in coppia perché la
// somiglianza non è transitiva (4,25 ~ 4,50 ~ 4,70 non è un gruppo coerente).
//
// Mai doppioni: tipi diversi, rate dello stesso piano, coppie già confermate
// come "non doppioni", righe della stessa fonte di import con external_id
// diversi (la banca le ha registrate come due movimenti distinti).

export const EQUAL_MAX_DAY_GAP = 3 // venerdì sera contabilizzato il lunedì
export const SIMILAR_MAX_DAY_GAP = 2
export const DESCRIPTION_SIMILARITY_MIN = 0.6
export const DESCRIPTION_AMOUNT_TOLERANCE = 0.1 // 10%
// Criteri del confronto import/esistenti (src/lib/import/dedupe.ts)
export const AMOUNT_TOLERANCE = 0.01 // 1%
export const AMOUNT_MAX_DAY_GAP = 1
export const DESCRIPTION_MAX_DAY_GAP = 3

export interface DuplicateCandidate {
  id: string
  type: string
  amount: number
  date: string // YYYY-MM-DD
  description?: string | null
  installment_plan_id?: string | null
  import_source?: string | null
  external_id?: string | null
}

/** Step che ha abbinato il gruppo, nell'ordine in cui vengono applicati. */
export type DuplicateReason = 'same_day_equal' | 'same_day_similar' | 'near_equal' | 'near_similar'

export interface DuplicateGroup<T extends DuplicateCandidate = DuplicateCandidate> {
  /** Id ordinati e uniti da "|": per una coppia coincide con duplicatePairKey */
  key: string
  /** Transazioni del gruppo in ordine di data (2 o più) */
  items: T[]
  reason: DuplicateReason
  /** Giorni tra la prima e l'ultima transazione del gruppo */
  dayGap: number
  /** Chiavi di tutte le coppie interne: da salvare per "Non è un doppione" */
  pairKeys: string[]
}

/** Chiave stabile della coppia, indipendente dall'ordine. */
export function duplicatePairKey(idA: string, idB: string): string {
  return idA < idB ? `${idA}|${idB}` : `${idB}|${idA}`
}

function dayNumber(date: string): number {
  const [y, m, d] = date.split('-').map(Number)
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000)
}

function relativeGap(x: number, y: number): number {
  const max = Math.max(Math.abs(x), Math.abs(y))
  return max === 0 ? 0 : Math.abs(x - y) / max
}

const cents = (n: number | string) => Math.round(Number(n) * 100)

// Parole tipiche degli estratti conto che non distinguono un movimento
// dall'altro ("PAGAMENTO POS 12/03 CARTA ****1234").
const STOPWORDS = new Set([
  'pagamento', 'pag', 'pos', 'carta', 'addebito', 'bonifico', 'sdd', 'del', 'della',
  'di', 'da', 'a', 'il', 'la', 'lo', 'e', 'per', 'presso', 'op', 'operazione', 'n',
])

export function normalizeDescription(text: string | null | undefined): string[] {
  if (!text) return []
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((w) => w.length > 1 && !STOPWORDS.has(w) && !/^\d+$/.test(w))
}

/** Similarità 0..1 tra due descrizioni (Jaccard sulle parole significative). */
export function descriptionSimilarity(a: string | null | undefined, b: string | null | undefined): number {
  const wa = new Set(normalizeDescription(a))
  const wb = new Set(normalizeDescription(b))
  if (wa.size === 0 || wb.size === 0) return 0
  let common = 0
  for (const w of wa) if (wb.has(w)) common++
  return common / (wa.size + wb.size - common)
}

interface Entry<T> { t: T; day: number; cents: number }

export function findPossibleDuplicates<T extends DuplicateCandidate>(
  transactions: T[],
  dismissed: ReadonlySet<string> = new Set(),
): DuplicateGroup<T>[] {
  const entries: Entry<T>[] = transactions
    .map((t) => ({ t, day: dayNumber(t.date), cents: cents(t.amount) }))
    .sort((x, y) => x.day - y.day || (x.t.id < y.t.id ? -1 : 1))
  const used = new Set<string>()
  const groups: DuplicateGroup<T>[] = []

  // Due transazioni possono stare nello stesso gruppo?
  const compatible = (a: T, b: T) => {
    if (a.type !== b.type) return false
    // Rate dello stesso piano: importi uguali per costruzione, non doppioni
    if (a.installment_plan_id && a.installment_plan_id === b.installment_plan_id) return false
    if (a.import_source && a.import_source === b.import_source &&
      a.external_id && b.external_id && a.external_id !== b.external_id) return false
    return !dismissed.has(duplicatePairKey(a.id, b.id))
  }

  const push = (members: Entry<T>[], reason: DuplicateReason) => {
    const items = members.map((m) => m.t)
    const ids = items.map((t) => t.id).sort()
    const pairKeys: string[] = []
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) pairKeys.push(`${ids[i]}|${ids[j]}`)
    items.forEach((t) => used.add(t.id))
    groups.push({ key: ids.join('|'), items, reason, dayGap: members[members.length - 1].day - members[0].day, pairKeys })
  }

  // Step con importo uguale: gruppi in cui ogni membro è compatibile con tutti
  // gli altri e la distanza tra primo e ultimo giorno non supera maxGap.
  const equalStep = (maxGap: number, reason: DuplicateReason) => {
    const buckets = new Map<string, Entry<T>[]>()
    for (const e of entries) {
      if (used.has(e.t.id)) continue
      const k = `${e.t.type}|${e.cents}`
      const list = buckets.get(k)
      if (list) list.push(e)
      else buckets.set(k, [e])
    }
    for (const list of buckets.values()) {
      const clusters: Entry<T>[][] = []
      for (const e of list) {
        const target = clusters.find((c) => e.day - c[0].day <= maxGap && c.every((m) => compatible(m.t, e.t)))
        if (target) target.push(e)
        else clusters.push([e])
      }
      clusters.filter((c) => c.length > 1).forEach((c) => push(c, reason))
    }
  }

  // Step con importo simile: solo coppie, prima quelle con scarto d'importo e
  // distanza in giorni minori.
  const similarStep = (maxGap: number, reason: DuplicateReason) => {
    const free = entries.filter((e) => !used.has(e.t.id))
    const candidates: { a: Entry<T>; b: Entry<T>; amountGap: number; dayGap: number }[] = []
    for (let i = 0; i < free.length; i++) {
      for (let j = i + 1; j < free.length; j++) {
        const dayGap = free[j].day - free[i].day
        if (dayGap > maxGap) break
        const a = free[i].t
        const b = free[j].t
        if (!compatible(a, b)) continue
        const amountGap = relativeGap(a.amount, b.amount)
        if (amountGap > DESCRIPTION_AMOUNT_TOLERANCE) continue
        if (descriptionSimilarity(a.description, b.description) < DESCRIPTION_SIMILARITY_MIN) continue
        candidates.push({ a: free[i], b: free[j], amountGap, dayGap })
      }
    }
    candidates.sort((x, y) => x.amountGap - y.amountGap || x.dayGap - y.dayGap)
    for (const c of candidates) {
      if (used.has(c.a.t.id) || used.has(c.b.t.id)) continue
      push([c.a, c.b], reason)
    }
  }

  equalStep(0, 'same_day_equal')
  similarStep(0, 'same_day_similar')
  equalStep(EQUAL_MAX_DAY_GAP, 'near_equal')
  similarStep(SIMILAR_MAX_DAY_GAP, 'near_similar')
  // In lista: per step, poi in ordine di data
  const rank: Record<DuplicateReason, number> = { same_day_equal: 0, same_day_similar: 1, near_equal: 2, near_similar: 3 }
  const first = (g: DuplicateGroup<T>) => g.items[0].date
  return groups.sort((x, y) => rank[x.reason] - rank[y.reason] || first(x).localeCompare(first(y)))
}

/**
 * Indice di colore (0/1) per riga: cambia a ogni cambio di data tra righe
 * consecutive dell'elenco, non a ogni giorno di calendario. Due giorni con
 * transazioni separati da un giorno vuoto hanno quindi colori diversi.
 */
export function dayBandIndexes(dates: string[]): number[] {
  const bands: number[] = []
  let band = 0
  dates.forEach((date, i) => {
    if (i > 0 && date !== dates[i - 1]) band = 1 - band
    bands.push(band)
  })
  return bands
}

export interface PairComparison {
  /** Elemento con l'importo più alto; null se gli importi coincidono (al centesimo). */
  higher: 'a' | 'b' | null
  /** Vero se le descrizioni differiscono (ignorando maiuscole e spazi). */
  descriptionsDiffer: boolean
}

const compactText = (s: string | null | undefined) => (s ?? '').trim().replace(/\s+/g, ' ').toLowerCase()

/** Differenze da evidenziare in una coppia di possibili doppioni. */
export function comparePair(
  a: { amount: number | string; description?: string | null },
  b: { amount: number | string; description?: string | null }
): PairComparison {
  const ca = Math.round(Number(a.amount) * 100)
  const cb = Math.round(Number(b.amount) * 100)
  return {
    higher: ca === cb ? null : ca > cb ? 'a' : 'b',
    descriptionsDiffer: compactText(a.description) !== compactText(b.description),
  }
}
