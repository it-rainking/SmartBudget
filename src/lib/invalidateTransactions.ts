import type { QueryClient } from '@tanstack/react-query'

// Tutte le query calcolate dai movimenti. Una nuova query che legge
// `transactions` va aggiunta qui, non nelle singole mutation.
const TRANSACTION_QUERY_KEYS = [
  'transactions',
  'monthly_kpis',
  'annual_data',
  'actual_amounts',
  'installment_plans',
  'recurring_expenses',
] as const

/** Da chiamare dopo ogni scrittura su `transactions`. */
export function invalidateTransactionQueries(queryClient: QueryClient) {
  for (const key of TRANSACTION_QUERY_KEYS) queryClient.invalidateQueries({ queryKey: [key] })
}
