'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { SPICCIOLI_CATEGORY_NAME } from '@/lib/spiccioli'
import { addDays } from '@/lib/utils'
import {
  IMPORT_BATCH_SIZE,
  UNCATEGORIZED_NAME,
  UPDATE_ID_CHUNK,
  batchError,
  buildImportRows,
  chunk,
  describeInvalidRows,
  errorMessage,
  isSelected,
  type CategoryKey,
  type ExistingTransaction,
  type ReviewItem,
  type StatementCandidate,
  type TxType,
  type UncategorizedTx,
} from '@/lib/import'

const PAGE = 1000
const MARGIN_DAYS = 3
const MIGRATION_HINT = 'Esegui prima la migrazione supabase/migrate_import_source.sql nel SQL Editor di Supabase'

const CATEGORY_TABLE = { income: 'income_categories', expense: 'expense_categories', saving: 'saving_categories' } as const

type CategoryDef = { name: string; icon: string; color: string }
const CATEGORY_DEFAULTS: Record<CategoryKey, CategoryDef> = {
  investimenti: { name: 'Investimenti', icon: '📈', color: '#10b981' },
  satispay: { name: 'Satispay', icon: '📱', color: '#ef4444' },
  spiccioli: { name: SPICCIOLI_CATEGORY_NAME, icon: '🪙', color: '#0ea5e9' },
}
export const UNCATEGORIZED_DEF: CategoryDef = { name: UNCATEGORIZED_NAME, icon: '❔', color: '#a1a1aa' }

/**
 * Transazioni dell'utente nel periodo dell'estratto (±3 giorni), per il
 * confronto doppioni. Paginata: l'API restituisce al massimo 1000 righe.
 */
export async function fetchExistingForImport(candidates: StatementCandidate[]): Promise<ExistingTransaction[]> {
  const { data: auth } = await supabase.auth.getUser()
  if (!auth.user) throw new Error('Non autenticato')
  if (candidates.length === 0) return []

  const dates = candidates.map(c => c.date).sort()
  const from = addDays(dates[0], -MARGIN_DAYS)
  const to = addDays(dates[dates.length - 1], MARGIN_DAYS)

  const out: ExistingTransaction[] = []
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await supabase
      .from('transactions')
      .select('id, date, amount, type, description, external_id, installment_plan_id')
      .eq('user_id', auth.user.id)
      .gte('date', from)
      .lte('date', to)
      .order('date')
      .order('id')
      .range(offset, offset + PAGE - 1)
    if (error) {
      if (error.code === '42703' || /external_id/.test(error.message)) throw new Error(MIGRATION_HINT)
      throw error
    }
    out.push(...(data ?? []).map(t => ({ ...t, amount: Number(t.amount) })))
    if (!data || data.length < PAGE) break
  }
  return out
}

/** Id della categoria con quel nome (case-insensitive), creata se manca. */
export async function ensureCategory(userId: string, type: TxType, def: CategoryDef): Promise<string | null> {
  const table = CATEGORY_TABLE[type]
  const { data: found } = await supabase
    .from(table)
    .select('id')
    .eq('user_id', userId)
    .eq('is_active', true)
    .ilike('name', def.name)
    .limit(1)
  if (found && found.length > 0) return found[0].id
  const { data: created, error } = await supabase
    .from(table)
    .insert({ user_id: userId, name: def.name, icon: def.icon, color: def.color, sort_order: 99 })
    .select('id')
    .single()
  if (error) return null
  return created.id
}

export interface ImportStatementInput {
  items: ReviewItem[]
  included: ReadonlySet<string>
}

export interface ImportStatementResult {
  inserted: number
  replaced: number
  alreadyPresent: number
  /** Movimenti appena importati finiti in "Non categorizzato", da assegnare. */
  uncategorized: UncategorizedTx[]
}

export function useImportStatement() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({ items, included }: ImportStatementInput): Promise<ImportStatementResult> => {
      const { data: auth } = await supabase.auth.getUser()
      if (!auth.user) throw new Error('Non autenticato')
      const userId = auth.user.id

      const selected = items.filter(i => isSelected(i, included))
      const toInsert = selected.filter(i => !(i.match && i.decision === 'replace'))
      const toReplace = selected.filter(i => i.match && i.decision === 'replace')

      // Categorie concordate (Investimenti, Satispay, Spiccioli), create al primo uso.
      const categoryIds = new Map<string, string | null>()
      for (const item of toInsert) {
        if (!item.categoryKey) continue
        const k = `${item.type}|${item.categoryKey}`
        if (!categoryIds.has(k)) categoryIds.set(k, await ensureCategory(userId, item.type, CATEGORY_DEFAULTS[item.categoryKey]))
      }

      // "Non categorizzato" per ogni tipo presente: category_id è NOT NULL,
      // e le entrate senza categoria facevano fallire l'intero lotto.
      const fallbackIds: Record<TxType, string | null> = { income: null, expense: null, saving: null }
      for (const type of new Set(toInsert.map(i => i.type))) {
        fallbackIds[type] = await ensureCategory(userId, type, UNCATEGORIZED_DEF)
      }

      const { rows, invalid } = buildImportRows(toInsert, { userId, categoryIds, fallbackIds })
      if (invalid.length > 0) throw new Error(describeInvalidRows(invalid))

      let inserted = 0
      const uncategorized: UncategorizedTx[] = []
      const fallbackSet = new Set(Object.values(fallbackIds).filter(Boolean))
      const batches = chunk(rows, IMPORT_BATCH_SIZE)
      for (let b = 0; b < batches.length; b++) {
        const { data, error } = await supabase
          .from('transactions')
          .upsert(batches[b], { onConflict: 'user_id,external_id', ignoreDuplicates: true })
          .select('id, type, description, amount, category_id')
        if (error) {
          if (error.code === '42703' || error.code === 'PGRST204' || error.code === '42P10') throw new Error(MIGRATION_HINT)
          const from = b * IMPORT_BATCH_SIZE + 1
          throw batchError(error, { from, to: from + batches[b].length - 1, total: rows.length, insertedBefore: inserted })
        }
        inserted += data?.length ?? 0
        for (const t of data ?? []) {
          if (fallbackSet.has(t.category_id)) {
            uncategorized.push({ id: t.id, type: t.type as TxType, description: t.description, amount: Number(t.amount) })
          }
        }
      }

      // "Sostituisci": la riga esistente prende i dati della banca e
      // conserva categoria, note e tag scelti dall'utente.
      let replaced = 0
      for (const i of toReplace) {
        const { error } = await supabase
          .from('transactions')
          .update({
            date: i.date,
            amount: i.amount,
            description: i.description || null,
            import_source: i.source,
            external_id: i.external_id,
          })
          .eq('id', i.match!.id)
          .eq('user_id', userId)
        if (error) throw new Error(`Aggiornamento di "${i.description}": ${errorMessage(error)}`)
        replaced++
      }

      return { inserted, replaced, alreadyPresent: rows.length - inserted, uncategorized }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['transactions'] })
      queryClient.invalidateQueries({ queryKey: ['monthly_kpis'] })
      queryClient.invalidateQueries({ queryKey: ['annual_data'] })
      queryClient.invalidateQueries({ queryKey: ['income_categories'] })
      queryClient.invalidateQueries({ queryKey: ['expense_categories'] })
      queryClient.invalidateQueries({ queryKey: ['saving_categories'] })
    },
  })
}

export interface AssignCategoryInput {
  ids: string[]
  categoryId: string
}

/** Assegna una categoria a movimenti appena importati (sezione "Assegna categorie"). */
export function useAssignImportedCategory() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({ ids, categoryId }: AssignCategoryInput): Promise<number> => {
      const { data: auth } = await supabase.auth.getUser()
      if (!auth.user) throw new Error('Non autenticato')
      let updated = 0
      for (const part of chunk(ids, UPDATE_ID_CHUNK)) {
        const { data, error } = await supabase
          .from('transactions')
          .update({ category_id: categoryId })
          .in('id', part)
          .eq('user_id', auth.user.id)
          .select('id')
        if (error) throw new Error(errorMessage(error))
        updated += data?.length ?? 0
      }
      return updated
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['transactions'] })
      queryClient.invalidateQueries({ queryKey: ['monthly_kpis'] })
      queryClient.invalidateQueries({ queryKey: ['annual_data'] })
    },
  })
}
