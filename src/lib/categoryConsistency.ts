// Coerenza delle categorie assegnate (logica pura, testata in tests/categories/).
// Due usi:
// - ex ante: mentre si inserisce un movimento, confronta la categoria scelta con
//   quella usata di solito per lo stesso esercente (checkCategoryChoice);
// - ex post: trova i gruppi di movimenti dello stesso esercente finiti in
//   categorie diverse da quella dominante (findCategoryDrift).
// L'esercente è riconosciuto dalle prime parole significative della descrizione.

import { normalizeDescription } from '@/lib/duplicates'

export type ConsistencyType = 'income' | 'expense' | 'saving' | 'debt'

export interface HistoryRow {
  id?: string
  type: ConsistencyType
  category_id: string | null
  description: string | null
  date?: string
  amount?: number
}

// Soglie: la categoria dominante deve avere almeno MIN_DOMINANT_COUNT usi e
// coprire almeno MIN_DOMINANT_SHARE dei movimenti dell'esercente.
export const MIN_DOMINANT_COUNT = 3
export const MIN_DOMINANT_SHARE = 0.6
// Se la categoria scelta copre già questa quota, non è un errore ma un uso misto
export const ACCEPTED_SHARE = 0.25

/** Chiave dell'esercente: prime due parole significative ("esselunga milano"). */
export function merchantKey(description: string | null | undefined): string {
  return normalizeDescription(description).slice(0, 2).join(' ')
}

/** Chiave larga: solo la prima parola ("esselunga"), se abbastanza distintiva. */
export function merchantHead(description: string | null | undefined): string {
  const first = normalizeDescription(description)[0] ?? ''
  return first.length >= 4 ? first : ''
}

export interface MerchantStats {
  key: string
  total: number
  counts: Map<string, number> // category_id → usi
}

export interface CategoryIndex {
  byKey: Map<string, MerchantStats>
  byHead: Map<string, MerchantStats>
}

const indexKey = (type: ConsistencyType, k: string) => `${type}|${k}`

function addTo(map: Map<string, MerchantStats>, key: string, categoryId: string) {
  const s = map.get(key) ?? { key, total: 0, counts: new Map<string, number>() }
  s.total++
  s.counts.set(categoryId, (s.counts.get(categoryId) ?? 0) + 1)
  map.set(key, s)
}

/** Indice esercente → categorie usate, per tipo di movimento. */
export function buildCategoryIndex(rows: HistoryRow[], excludeCategoryIds: Set<string> = new Set()): CategoryIndex {
  const byKey = new Map<string, MerchantStats>()
  const byHead = new Map<string, MerchantStats>()
  for (const r of rows) {
    if (!r.category_id || excludeCategoryIds.has(r.category_id)) continue
    const key = merchantKey(r.description)
    if (!key) continue
    addTo(byKey, indexKey(r.type, key), r.category_id)
    const head = merchantHead(r.description)
    if (head) addTo(byHead, indexKey(r.type, head), r.category_id)
  }
  return { byKey, byHead }
}

function dominantOf(s: MerchantStats): { categoryId: string; count: number; share: number } {
  let best = ''
  let bestCount = 0
  for (const [id, n] of s.counts) {
    if (n > bestCount) { best = id; bestCount = n }
  }
  return { categoryId: best, count: bestCount, share: s.total ? bestCount / s.total : 0 }
}

export interface CategoryCheck {
  status: 'suggest' | 'mismatch'
  suggestedCategoryId: string
  suggestedCount: number
  total: number
  /** Usi della categoria scelta per lo stesso esercente (solo mismatch). */
  chosenCount: number
}

/**
 * Confronta la categoria scelta con lo storico dell'esercente.
 * - nessuna categoria scelta → "suggest" con la dominante, se netta;
 * - categoria diversa dalla dominante e usata di rado → "mismatch";
 * - altrimenti null (nessun avviso).
 */
export function checkCategoryChoice(
  index: CategoryIndex,
  type: ConsistencyType,
  description: string,
  chosenCategoryId: string | null | undefined,
): CategoryCheck | null {
  const key = merchantKey(description)
  if (!key) return null
  let stats = index.byKey.get(indexKey(type, key))
  if (!stats || stats.total < MIN_DOMINANT_COUNT) {
    const head = merchantHead(description)
    const wide = head ? index.byHead.get(indexKey(type, head)) : undefined
    if (wide && wide.total >= MIN_DOMINANT_COUNT) stats = wide
  }
  if (!stats) return null

  const dom = dominantOf(stats)
  if (dom.count < MIN_DOMINANT_COUNT || dom.share < MIN_DOMINANT_SHARE) return null

  if (!chosenCategoryId) {
    return { status: 'suggest', suggestedCategoryId: dom.categoryId, suggestedCount: dom.count, total: stats.total, chosenCount: 0 }
  }
  if (chosenCategoryId === dom.categoryId) return null
  const chosenCount = stats.counts.get(chosenCategoryId) ?? 0
  if (chosenCount / stats.total >= ACCEPTED_SHARE) return null
  return { status: 'mismatch', suggestedCategoryId: dom.categoryId, suggestedCount: dom.count, total: stats.total, chosenCount }
}

export interface DriftGroup {
  /** Identificativo stabile del gruppo: tipo + esercente. */
  id: string
  type: ConsistencyType
  merchant: string
  dominantCategoryId: string
  dominantCount: number
  total: number
  /** Movimenti fuori dalla categoria dominante (anche quelli senza categoria). */
  outliers: HistoryRow[]
  /** Categorie degli outlier con i conteggi ('' = senza categoria). */
  outlierCategories: { categoryId: string; count: number }[]
  /** Descrizioni di esempio, per il controllo AI e per l'interfaccia. */
  samples: string[]
}

/**
 * Gruppi esercente con assegnazioni disperse: una categoria dominante netta e
 * almeno un movimento altrove. I movimenti senza categoria (o in una categoria
 * "Non categorizzato", passata in uncategorizedIds) contano come outlier ma non
 * pesano sulla dominante. Ordinati per numero di outlier.
 */
export function findCategoryDrift(rows: HistoryRow[], uncategorizedIds: Set<string> = new Set()): DriftGroup[] {
  const groups = new Map<string, HistoryRow[]>()
  for (const r of rows) {
    const key = merchantKey(r.description)
    if (!key) continue
    const k = indexKey(r.type, key)
    const list = groups.get(k)
    if (list) list.push(r)
    else groups.set(k, [r])
  }

  const out: DriftGroup[] = []
  for (const [k, list] of groups) {
    const categorized = list.filter((r) => r.category_id && !uncategorizedIds.has(r.category_id))
    if (categorized.length < MIN_DOMINANT_COUNT) continue
    const counts = new Map<string, number>()
    for (const r of categorized) counts.set(r.category_id!, (counts.get(r.category_id!) ?? 0) + 1)
    const dom = dominantOf({ key: k, total: categorized.length, counts })
    if (dom.count < MIN_DOMINANT_COUNT || dom.share < MIN_DOMINANT_SHARE) continue

    const outliers = list.filter((r) => r.category_id !== dom.categoryId)
    if (outliers.length === 0) continue

    const oc = new Map<string, number>()
    for (const r of outliers) {
      const id = r.category_id && !uncategorizedIds.has(r.category_id) ? r.category_id : ''
      oc.set(id, (oc.get(id) ?? 0) + 1)
    }
    const samples = [...new Set(list.map((r) => (r.description ?? '').trim()).filter(Boolean))].slice(0, 4)
    const [type, merchant] = [list[0].type, k.slice(k.indexOf('|') + 1)]
    out.push({
      id: k,
      type,
      merchant,
      dominantCategoryId: dom.categoryId,
      dominantCount: dom.count,
      total: list.length,
      outliers: [...outliers].sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '')),
      outlierCategories: [...oc.entries()].map(([categoryId, count]) => ({ categoryId, count })).sort((a, b) => b.count - a.count),
      samples,
    })
  }
  return out.sort((a, b) => b.outliers.length - a.outliers.length || b.total - a.total)
}
