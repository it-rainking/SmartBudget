'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import type { HistoryRow } from '@/lib/categoryConsistency'

const HISTORY_MONTHS = 12
const HISTORY_LIMIT = 3000

/**
 * Storico leggero (tipo, categoria, descrizione) degli ultimi 12 mesi, per il
 * controllo ex ante della categoria nei form. Chiave sotto ['transactions'] così
 * si aggiorna con le stesse invalidazioni dei movimenti.
 */
export function useCategoryHistory(enabled = true) {
  return useQuery({
    queryKey: ['transactions', 'category_history'],
    enabled,
    queryFn: async (): Promise<HistoryRow[]> => {
      const since = new Date()
      since.setMonth(since.getMonth() - HISTORY_MONTHS)
      const { data, error } = await supabase
        .from('transactions')
        .select('type, category_id, description')
        .not('category_id', 'is', null)
        .not('description', 'is', null)
        .gte('date', since.toISOString().slice(0, 10))
        .order('date', { ascending: false })
        .limit(HISTORY_LIMIT)
      if (error) throw error
      return (data ?? []) as HistoryRow[]
    },
  })
}

export interface DriftOutlier {
  id: string
  date: string
  amount: number
  description: string
  category_id: string | null
}

export interface DriftGroupResult {
  id: string
  type: 'income' | 'expense'
  merchant: string
  dominant_category_id: string
  dominant_count: number
  total: number
  samples: string[]
  verdict: 'fix' | 'review' | 'keep' | null
  reason: string | null
  outliers: DriftOutlier[]
}

export interface CategoryDriftResult {
  groups: DriftGroupResult[]
  ai_available: boolean
  analyzed_transactions: number
}

/** Analisi delle assegnazioni disperse (calcolo + giudizio AI lato server). */
export function useCategoryDriftAnalysis() {
  return useMutation({
    mutationFn: async (): Promise<CategoryDriftResult> => {
      const res = await fetch('/api/ai/category-drift', { method: 'POST' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error((data as { error?: string }).error ?? 'Analisi non riuscita')
      return data as CategoryDriftResult
    },
  })
}

/**
 * Sposta i movimenti indicati nella categoria scelta. La sottocategoria viene
 * azzerata: apparteneva alla categoria vecchia.
 */
export function useReassignCategory() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ ids, categoryId }: { ids: string[]; categoryId: string }) => {
      // A blocchi: una lista di id troppo lunga supera la lunghezza dell'URL
      for (let i = 0; i < ids.length; i += 100) {
        const { error } = await supabase
          .from('transactions')
          .update({ category_id: categoryId, subcategory_id: null })
          .in('id', ids.slice(i, i + 100))
        if (error) throw error
      }
      return ids.length
    },
    onSuccess: () => {
      for (const key of ['transactions', 'monthly_kpis', 'annual_data', 'actual_amounts', 'budget_items']) {
        queryClient.invalidateQueries({ queryKey: [key] })
      }
    },
  })
}
