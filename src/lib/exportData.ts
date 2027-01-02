import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/types/database'
import { fetchAllRows } from '@/lib/supabaseFetchAll'

// Tutte le tabelle con dati dell'utente. Una tabella nuova con user_id va
// aggiunta qui, altrimenti manca dall'export.
// [chiave nel file, tabella, colonna di ordinamento (univoca), colonne]
const USER_TABLES = [
  ['transactions', 'transactions', 'id', '*'],
  ['income_categories', 'income_categories', 'id', '*'],
  ['expense_categories', 'expense_categories', 'id', '*'],
  ['expense_subcategories', 'expense_subcategories', 'id', '*'],
  ['saving_categories', 'saving_categories', 'id', '*'],
  ['recurring_expenses', 'recurring_expenses', 'id', '*'],
  ['invoices', 'invoices', 'id', '*'],
  ['goals', 'goals', 'id', '*'],
  ['debts', 'debt_items', 'id', '*'],
  ['budgets', 'monthly_budgets', 'id', '*, monthly_budget_items(*)'],
  ['assets', 'assets', 'id', '*'],
  ['holdings', 'holdings', 'id', '*'],
  ['manual_prices', 'manual_prices', 'id', '*'],
  ['pension_comparison', 'pension_comparisons', 'user_id', '*'],
  ['dismissed_duplicates', 'dismissed_duplicates', 'id', '*'],
  ['notifications', 'notifications', 'id', '*'],
] as const

/**
 * Dati dell'utente, tabella per tabella. Se una lettura fallisce fallisce tutto:
 * un elenco vuoto al posto di un errore farebbe sembrare completo un file che
 * non lo è.
 */
export async function collectUserData(client: SupabaseClient<Database>, userId: string): Promise<Record<string, unknown[]>> {
  const entries = await Promise.all(
    USER_TABLES.map(async ([key, table, orderBy, columns]) => {
      const rows = await fetchAllRows<unknown>((from, to) =>
        // Il nome variabile fa perdere a supabase-js il tipo delle righe, che qui non serve
        client.from(table as 'transactions').select(columns as '*').eq('user_id', userId).order(orderBy).range(from, to)
      )
      return [key, rows] as const
    })
  )
  return Object.fromEntries(entries)
}
