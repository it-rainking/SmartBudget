import { describe, expect, it } from 'vitest'
import { categoryTotals, topCategoryOf, UNCATEGORIZED_ID } from '@/lib/finance/categories'

const cat = (id: string, name: string, is_active = true) => ({ id, name, icon: null, color: '#111111', is_active })
const row = (category_id: string | null, amount: number, is_exceptional = false) => ({ category_id, amount, is_exceptional })

describe('categoryTotals', () => {
  const categories = [cat('ali', 'Alimentari'), cat('old', 'Palestra', false), cat('nc', 'Non categorizzato')]
  const rows = [row('ali', 100), row('old', 40), row(null, 500), row('nc', 25, true), row('sparita', 10), row('ali', 5)]

  it('la somma delle voci è il totale delle spese', () => {
    const sum = categoryTotals(rows, categories).reduce((s, c) => s + c.total, 0)
    expect(sum).toBe(rows.reduce((s, r) => s + r.amount, 0))
  })

  it('riunisce senza categoria, categoria omonima e categoria non trovata', () => {
    const entry = categoryTotals(rows, categories)[0]
    expect(entry).toMatchObject({ id: UNCATEGORIZED_ID, name: 'Non categorizzato', total: 535, exceptional: 25 })
    expect(entry.categoryIds).toEqual([null, 'nc', 'sparita'])
  })

  it('tiene le categorie disattivate e le segnala', () => {
    const totals = categoryTotals(rows, categories)
    expect(totals.find((c) => c.id === 'old')).toMatchObject({ total: 40, inactive: true })
    expect(totals.find((c) => c.id === 'ali')).toMatchObject({ total: 105, inactive: false })
  })

  it('la categoria top non è mai "Non categorizzato"', () => {
    expect(topCategoryOf(categoryTotals(rows, categories))?.id).toBe('ali')
    expect(topCategoryOf(categoryTotals([row(null, 5)], categories))).toBeNull()
  })

  it('nessuna spesa: nessuna voce', () => {
    expect(categoryTotals([], categories)).toEqual([])
  })
})
