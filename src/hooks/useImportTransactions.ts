'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { invalidateTransactionQueries } from '@/lib/invalidateTransactions'
import { addDays } from '@/lib/utils'
import { findImportedInstallmentDuplicates, INSTALLMENT_IMPORT_TOLERANCE_DAYS } from '@/lib/installments'
import type { ParsedTransaction } from '@/lib/importParsers'
import { fetchAllRows } from '@/lib/supabaseFetchAll'
import { IMPORT_BATCH_SIZE, batchError, chunk, type TxType, type UncategorizedTx } from '@/lib/import'
import { UNCATEGORIZED_DEF, ensureCategory } from '@/hooks/useImportStatement'

export interface ImportTransactionsResult {
  inserted: number
  skipped: number
  /** Righe finite in "Non categorizzato", per la sezione "Assegna categorie". */
  uncategorized: UncategorizedTx[]
}

// ─── Import Mutation ───────────────────────────────────────────────────────────

export function useImportTransactions() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (rows: ParsedTransaction[]): Promise<ImportTransactionsResult> => {
      const { data: auth } = await supabase.auth.getUser()
      if (!auth.user) throw new Error('Non autenticato')

      // Rilevamento duplicati: query transazioni esistenti nell'intervallo di date delle righe
      const dates = rows.map(r => r.date)
      const minDate = dates.reduce((a, b) => (a < b ? a : b))
      const maxDate = dates.reduce((a, b) => (a > b ? a : b))

      const userId = auth.user.id
      const existing = await fetchAllRows((from, to) =>
        supabase
          .from('transactions')
          .select('date, amount, description')
          .eq('user_id', userId)
          .gte('date', minDate)
          .lte('date', maxDate)
          .order('id')
          .range(from, to)
      )

      const existingKeys = new Set(
        existing.map(t =>
          `${t.date}|${t.amount}|${(t.description ?? '').toLowerCase().trim()}`
        )
      )

      // Le rate PayPal registrate dal form ricompaiono nell'estratto conto con
      // un'altra descrizione e qualche giorno di scarto: vanno riconosciute a
      // parte, altrimenti la stessa rata verrebbe contata due volte.
      const existingInstallments = await fetchAllRows((from, to) =>
        supabase
          .from('transactions')
          .select('id, date, amount, type')
          .eq('user_id', userId)
          .not('installment_plan_id', 'is', null)
          .gte('date', addDays(minDate, -INSTALLMENT_IMPORT_TOLERANCE_DAYS))
          .lte('date', addDays(maxDate, INSTALLMENT_IMPORT_TOLERANCE_DAYS))
          .order('id')
          .range(from, to)
      )

      const exactUnique = rows.filter(r => {
        const key = `${r.date}|${r.amount}|${r.description.toLowerCase().trim()}`
        return !existingKeys.has(key)
      })
      const installmentDuplicates = findImportedInstallmentDuplicates(
        exactUnique,
        existingInstallments.map(t => ({ ...t, amount: Number(t.amount) }))
      )
      const unique = exactUnique.filter((_, i) => !installmentDuplicates.has(i))

      if (unique.length === 0) return { inserted: 0, skipped: rows.length, uncategorized: [] }

      // "Non categorizzato" per ogni tipo senza categoria: category_id è NOT
      // NULL, e una sola entrata senza categoria faceva fallire tutto l'insert.
      const fallbackIds: Record<TxType, string | null> = { income: null, expense: null, saving: null }
      for (const type of new Set(unique.filter(r => !r.category_id).map(r => r.type))) {
        fallbackIds[type] = await ensureCategory(userId, type, UNCATEGORIZED_DEF)
        if (!fallbackIds[type]) throw new Error('Impossibile creare la categoria "Non categorizzato": riprova o assegna una categoria alle righe')
      }

      const inserts = unique.map(r => ({
        user_id: auth.user!.id,
        date: r.date,
        type: r.type,
        amount: r.amount,
        description: r.description || null,
        payment_method: r.payment_method || null,
        // Usa category_id se fornita dal CSV/AI, altrimenti fallback alla categoria default
        category_id: r.category_id || fallbackIds[r.type]!,
        subcategory_id: r.subcategory_id ?? null,
        tags: r.tags ?? null,
        notes: r.notes ?? null,
        is_exceptional: r.is_exceptional ?? false,
      }))

      let inserted = 0
      const uncategorized: UncategorizedTx[] = []
      const fallbackSet = new Set(Object.values(fallbackIds).filter(Boolean))
      const batches = chunk(inserts, IMPORT_BATCH_SIZE)
      for (let b = 0; b < batches.length; b++) {
        const { data, error } = await supabase
          .from('transactions')
          .insert(batches[b])
          .select('id, type, description, amount, category_id')
        if (error) {
          const from = b * IMPORT_BATCH_SIZE + 1
          throw batchError(error, { from, to: from + batches[b].length - 1, total: inserts.length, insertedBefore: inserted })
        }
        inserted += data?.length ?? 0
        for (const t of data ?? []) {
          if (fallbackSet.has(t.category_id)) uncategorized.push({ id: t.id, type: t.type as TxType, description: t.description, amount: Number(t.amount) })
        }
      }

      return { inserted, skipped: rows.length - unique.length, uncategorized }
    },
    // Anche dopo un errore: i blocchi già inseriti restano nel database
    onSettled: () => {
      invalidateTransactionQueries(queryClient)
      queryClient.invalidateQueries({ queryKey: ['income_categories'] })
      queryClient.invalidateQueries({ queryKey: ['expense_categories'] })
      queryClient.invalidateQueries({ queryKey: ['saving_categories'] })
    },
  })
}
