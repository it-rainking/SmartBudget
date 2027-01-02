'use client'

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { isAuthSessionMissingError } from '@supabase/supabase-js'
import { supabase } from '@/lib/supabase'
import type { Settings } from '@/types'

export function useSettings() {
  return useQuery({
    queryKey: ['settings'],
    queryFn: async () => {
      const { data: user, error: authError } = await supabase.auth.getUser()
      // Rete assente ≠ impostazioni assenti: con null i form partirebbero dai
      // valori predefiniti e salvando sovrascriverebbero quelli veri
      if (authError && !isAuthSessionMissingError(authError)) throw authError
      if (!user.user) return null

      const { data, error } = await supabase
        .from('settings')
        .select('*')
        .eq('user_id', user.user.id)
        .single()

      if (error) {
        if (error.code === 'PGRST116') return null
        throw error
      }
      return data as Settings
    },
  })
}

export function useUpdateSettings() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (updates: Partial<Omit<Settings, 'id' | 'user_id' | 'created_at' | 'updated_at'>>) => {
      const { data: user } = await supabase.auth.getUser()
      if (!user.user) throw new Error('Non autenticato')

      const { data, error } = await supabase
        .from('settings')
        .update(updates)
        .eq('user_id', user.user.id)
        .select()
        .single()

      if (error) throw error
      return data as Settings
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['settings'] })
      // Il saldo disponibile parte da initial_balance
      queryClient.invalidateQueries({ queryKey: ['monthly_kpis'] })
    },
  })
}

export function useCompleteOnboarding() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({ initialBalance, currency }: { initialBalance: number; currency: string }) => {
      const { data: user } = await supabase.auth.getUser()
      if (!user.user) throw new Error('Non autenticato')

      // Supabase restituisce l'errore, non lo lancia: senza controllo
      // l'onboarding risultava completato anche senza categorie
      const { error: categoriesError } = await supabase.rpc('create_default_categories', { p_user_id: user.user.id })
      if (categoriesError) throw categoriesError

      const { data, error } = await supabase
        .from('settings')
        .update({
          initial_balance: initialBalance,
          currency,
          onboarding_completed: true,
        })
        .eq('user_id', user.user.id)
        .select()
        .single()

      if (error) throw error
      return data as Settings
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['settings'] })
      // Il saldo disponibile parte da initial_balance
      queryClient.invalidateQueries({ queryKey: ['monthly_kpis'] })
      queryClient.invalidateQueries({ queryKey: ['income_categories'] })
      queryClient.invalidateQueries({ queryKey: ['expense_categories'] })
      queryClient.invalidateQueries({ queryKey: ['saving_categories'] })
    },
  })
}
