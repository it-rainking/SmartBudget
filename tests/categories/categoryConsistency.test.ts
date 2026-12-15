import { describe, expect, it } from 'vitest'
import {
  buildCategoryIndex,
  checkCategoryChoice,
  findCategoryDrift,
  merchantHead,
  merchantKey,
  type HistoryRow,
} from '@/lib/categoryConsistency'

const rows = (desc: string, cat: string | null, n: number, type: HistoryRow['type'] = 'expense'): HistoryRow[] =>
  Array.from({ length: n }, (_, i) => ({ id: `${desc}-${cat}-${i}`, type, category_id: cat, description: desc, date: `2026-10-${String(i + 1).padStart(2, '0')}` }))

describe('merchantKey', () => {
  it('ignora numeri, maiuscole e parole da estratto conto', () => {
    expect(merchantKey('Esselunga 123')).toBe('esselunga')
    expect(merchantKey('PAGAMENTO POS ESSELUNGA 456 MILANO')).toBe('esselunga milano')
    expect(merchantKey('123')).toBe('')
  })
  it('chiave larga solo per parole distintive', () => {
    expect(merchantHead('Esselunga Milano')).toBe('esselunga')
    expect(merchantHead('Bar Sport')).toBe('')
  })
})

describe('checkCategoryChoice', () => {
  const history = [...rows('Esselunga 1', 'alimentari', 47), ...rows('Esselunga 2', 'casa', 3)]
  const index = buildCategoryIndex(history)

  it('segnala una categoria diversa da quella abituale', () => {
    const r = checkCategoryChoice(index, 'expense', 'Esselunga 123', 'shopping')
    expect(r).toMatchObject({ status: 'mismatch', suggestedCategoryId: 'alimentari', suggestedCount: 47, total: 50, chosenCount: 0 })
  })
  it('nessun avviso se la scelta coincide con la dominante', () => {
    expect(checkCategoryChoice(index, 'expense', 'esselunga', 'alimentari')).toBeNull()
  })
  it('suggerisce la dominante se la categoria non è ancora scelta', () => {
    expect(checkCategoryChoice(index, 'expense', 'Esselunga', '')).toMatchObject({ status: 'suggest', suggestedCategoryId: 'alimentari' })
  })
  it('accetta un uso misto frequente', () => {
    const mixed = buildCategoryIndex([...rows('Amazon', 'casa', 6), ...rows('Amazon', 'svago', 4)])
    expect(checkCategoryChoice(mixed, 'expense', 'Amazon', 'svago')).toBeNull()
  })
  it('nessun avviso con storico insufficiente o tipo diverso', () => {
    expect(checkCategoryChoice(buildCategoryIndex(rows('Coop', 'alimentari', 2)), 'expense', 'Coop', 'casa')).toBeNull()
    expect(checkCategoryChoice(index, 'income', 'Esselunga', 'x')).toBeNull()
  })
  it('ripiega sulla prima parola quando la chiave esatta è nuova', () => {
    const r = checkCategoryChoice(index, 'expense', 'Esselunga Viale Monza', 'shopping')
    expect(r?.suggestedCategoryId).toBe('alimentari')
  })
  it('esclude la categoria "Non categorizzato" dallo storico', () => {
    const idx = buildCategoryIndex(rows('Lidl', 'nc', 10), new Set(['nc']))
    expect(checkCategoryChoice(idx, 'expense', 'Lidl', 'alimentari')).toBeNull()
  })
})

describe('findCategoryDrift', () => {
  it('elenca i movimenti fuori dalla categoria dominante, anche senza categoria', () => {
    const data = [
      ...rows('Esselunga 1', 'alimentari', 10),
      ...rows('Esselunga 2', 'shopping', 2),
      ...rows('Esselunga 3', null, 1),
      ...rows('Esselunga 4', 'nc', 1),
    ]
    const [g] = findCategoryDrift(data, new Set(['nc']))
    expect(g.merchant).toBe('esselunga')
    expect(g.dominantCategoryId).toBe('alimentari')
    expect(g.outliers).toHaveLength(4)
    expect(g.outlierCategories).toEqual([
      { categoryId: 'shopping', count: 2 },
      { categoryId: '', count: 2 },
    ])
    expect(g.total).toBe(14)
  })
  it('ignora gruppi senza dominante netta o senza outlier', () => {
    expect(findCategoryDrift([...rows('Amazon', 'casa', 5), ...rows('Amazon', 'svago', 5)])).toEqual([])
    expect(findCategoryDrift(rows('Coop', 'alimentari', 8))).toEqual([])
  })
  it('separa entrate e spese con la stessa descrizione', () => {
    const data = [...rows('Rossi', 'stipendio', 5, 'income'), ...rows('Rossi', 'casa', 1, 'expense')]
    expect(findCategoryDrift(data)).toEqual([])
  })
  it('ordina per numero di outlier', () => {
    const data = [
      ...rows('Coop', 'alimentari', 5), ...rows('Coop', 'casa', 1),
      ...rows('Eni', 'auto', 5), ...rows('Eni', 'casa', 3),
    ]
    expect(findCategoryDrift(data).map((g) => g.merchant)).toEqual(['eni', 'coop'])
  })
})
