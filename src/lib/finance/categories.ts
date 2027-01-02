// Ripartizione delle spese per categoria: la somma delle voci è sempre il
// totale delle spese, comprese quelle senza categoria e quelle di categorie
// disattivate. Logica pura, testata in tests/finance/categories.test.ts.
import { UNCATEGORIZED_NAME } from '@/lib/import/rows'
import type { ExpenseCategory } from '@/types'

/** Chiave della voce che riunisce le spese senza categoria. */
export const UNCATEGORIZED_ID = '__uncategorized__'

export interface CategoryTotal {
  id: string
  name: string
  icon: string | null
  color: string
  /** Categoria disattivata: ha ancora spese nel mese ma non è più selezionabile */
  inactive: boolean
  total: number
  exceptional: number
  /** Valori di `transactions.category_id` riuniti in questa voce */
  categoryIds: (string | null)[]
}

type CategoryInfo = Pick<ExpenseCategory, 'id' | 'name' | 'icon' | 'color' | 'is_active'>
interface ExpenseRow {
  amount: number
  category_id: string | null
  is_exceptional: boolean
}

export const isUncategorizedName = (name: string) =>
  name.trim().toLowerCase() === UNCATEGORIZED_NAME.toLowerCase()

/**
 * Totali per categoria, dal più alto. "Non categorizzato" riunisce le spese
 * senza categoria, quelle della categoria omonima creata dagli import e quelle
 * di una categoria non trovata, come nel filtro di /transazioni.
 */
export function categoryTotals(expenses: ExpenseRow[], categories: CategoryInfo[]): CategoryTotal[] {
  const byId = new Map(categories.map((c) => [c.id, c]))
  const totals = new Map<string, CategoryTotal>()

  for (const row of expenses) {
    const found = row.category_id ? byId.get(row.category_id) : undefined
    const category = found && !isUncategorizedName(found.name) ? found : null
    const key = category?.id ?? UNCATEGORIZED_ID
    let entry = totals.get(key)
    if (!entry) {
      entry = {
        id: key,
        name: category?.name ?? UNCATEGORIZED_NAME,
        icon: category?.icon ?? null,
        color: category?.color || '#71717a',
        inactive: category?.is_active === false,
        total: 0,
        exceptional: 0,
        categoryIds: [],
      }
      totals.set(key, entry)
    }
    entry.total += row.amount
    if (row.is_exceptional) entry.exceptional += row.amount
    if (!entry.categoryIds.includes(row.category_id)) entry.categoryIds.push(row.category_id)
  }

  return [...totals.values()].filter((c) => c.total > 0).sort((a, b) => b.total - a.total)
}

/** Prima categoria vera: "Non categorizzato" non dice dove vanno i soldi. */
export function topCategoryOf(totals: CategoryTotal[]): CategoryTotal | null {
  return totals.find((c) => c.id !== UNCATEGORIZED_ID) ?? null
}
