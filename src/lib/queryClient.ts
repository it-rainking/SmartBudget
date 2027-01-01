import { QueryClient } from '@tanstack/react-query'

// Se la rete non risponde, il client Supabase ha già riprovato 3 volte (circa
// 7 secondi) e restituisce un errore con `code` vuoto. Ripartire da capo
// raddoppierebbe l'attesa prima di avvisare l'utente.
function isExhaustedNetworkError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === ''
}

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5, // 5 minutes
      retry: (failures, error) => failures < 1 && !isExhaustedNetworkError(error),
      refetchOnWindowFocus: false,
    },
  },
})
