'use client'

import { useMemo } from 'react'
import { History } from 'lucide-react'
import { useCategoryHistory } from '@/hooks/useCategoryConsistency'
import { buildCategoryIndex, checkCategoryChoice, type ConsistencyType } from '@/lib/categoryConsistency'

interface HintCategory {
  id: string
  name: string
  icon?: string | null
}

interface CategoryHintProps {
  type: ConsistencyType
  description: string
  categoryId: string
  /** Categorie selezionabili per il tipo corrente. */
  categories: HintCategory[]
  onPick: (categoryId: string) => void
  className?: string
}

const isUncategorized = (name: string) => name.trim().toLowerCase() === 'non categorizzato'

/**
 * Controllo ex ante della categoria: confronta la scelta con quella usata di
 * solito per lo stesso esercente e propone di correggerla, o la suggerisce se
 * non è ancora scelta. Nessuna chiamata AI: lo storico basta ed è immediato.
 */
export function CategoryHint({ type, description, categoryId, categories, onPick, className }: CategoryHintProps) {
  const hasText = description.trim().length >= 3
  const { data: history } = useCategoryHistory(hasText)

  // Chiave stringa: alcuni form passano un array nuovo a ogni render
  const excludedKey = categories.filter((c) => isUncategorized(c.name)).map((c) => c.id).join(',')
  const index = useMemo(() => {
    if (!history) return null
    return buildCategoryIndex(history, new Set(excludedKey ? excludedKey.split(',') : []))
  }, [history, excludedKey])

  if (!hasText || !index) return null
  const check = checkCategoryChoice(index, type, description, categoryId || null)
  if (!check) return null
  const suggested = categories.find((c) => c.id === check.suggestedCategoryId)
  if (!suggested) return null // categoria disattivata o di un altro tipo
  const chosen = categories.find((c) => c.id === categoryId)
  const label = `${suggested.icon ? `${suggested.icon} ` : ''}${suggested.name}`

  if (check.status === 'suggest') {
    return (
      <div className={`flex items-center justify-between gap-3 text-sm ${className ?? ''}`} role="status">
        <span className="flex items-center gap-1.5 text-zinc-600 dark:text-zinc-400 min-w-0">
          <History size={14} className="shrink-0" aria-hidden="true" />
          <span className="truncate">Di solito: {label} ({check.suggestedCount} su {check.total})</span>
        </span>
        <button
          type="button"
          onClick={() => onPick(suggested.id)}
          className="shrink-0 px-2.5 py-1 rounded-md text-xs font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 dark:text-emerald-300 dark:bg-emerald-900/30 dark:hover:bg-emerald-900/50"
        >
          Usa
        </button>
      </div>
    )
  }

  return (
    <div
      className={`p-3 rounded-lg border border-amber-200 bg-amber-50 dark:border-amber-900/40 dark:bg-amber-900/15 text-sm ${className ?? ''}`}
      role="status"
    >
      <p className="text-amber-900 dark:text-amber-200">
        Per questo esercente hai usato {label} {check.suggestedCount} volte su {check.total}
        {chosen ? `, ${chosen.name} ${check.chosenCount === 0 ? 'mai' : `${check.chosenCount} ${check.chosenCount === 1 ? 'volta' : 'volte'}`}` : ''}.
      </p>
      <div className="flex flex-wrap gap-2 mt-2">
        <button
          type="button"
          onClick={() => onPick(suggested.id)}
          className="px-3 py-1.5 rounded-md text-xs font-medium bg-amber-600 hover:bg-amber-700 text-white"
        >
          Usa {suggested.name}
        </button>
        <span className="self-center text-xs text-amber-800/80 dark:text-amber-300/80">oppure salva con {chosen?.name ?? 'la scelta attuale'}</span>
      </div>
    </div>
  )
}
