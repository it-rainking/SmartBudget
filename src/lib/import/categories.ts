// Categoria in cui finisce un movimento importato. Ogni riga di transactions
// richiede una categoria (category_id NOT NULL): senza una regola che la
// assegni si usa "Non categorizzato" del tipo giusto, creata al primo uso.

import type { CategoryKey } from './types'

export interface CategoryDef {
  name: string
  icon: string
  color: string
}

export const CATEGORY_DEFAULTS: Record<CategoryKey, CategoryDef> = {
  investimenti: { name: 'Investimenti', icon: '📈', color: '#10b981' },
  satispay: { name: 'Satispay', icon: '📱', color: '#ef4444' },
}

/** Stessi valori di seed_categories.sql per le spese. */
export const UNCATEGORIZED: CategoryDef = { name: 'Non categorizzato', icon: '❓', color: '#a1a1aa' }

export function categoryDefFor(categoryKey?: CategoryKey | null): CategoryDef {
  return categoryKey ? CATEGORY_DEFAULTS[categoryKey] : UNCATEGORIZED
}
