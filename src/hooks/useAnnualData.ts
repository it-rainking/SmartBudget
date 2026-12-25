'use client'

import { useQuery } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { fetchAllRows } from '@/lib/supabaseFetchAll'
import { aggregateYear } from '@/lib/finance/annual'
import { getLocalDateString } from '@/lib/utils'

export function useAnnualData(year: number) {
  // Nella chiave perché decide mesi conclusi e confronto a parità di giorno
  const today = getLocalDateString()

  return useQuery({
    queryKey: ['annual_data', year, today],
    queryFn: async () => {
      const rows = await fetchAllRows((from, to) =>
        supabase
          .from('transactions')
          .select('type, amount, date, is_exceptional')
          .gte('date', `${year}-01-01`)
          .lte('date', `${year}-12-31`)
          .order('id')
          .range(from, to)
      )
      return aggregateYear(rows, year, today)
    },
  })
}
