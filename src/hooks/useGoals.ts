'use client'

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import type { Goal } from '@/types'
import type { InsertTables, UpdateTables } from '@/types/database'
import { isGoalReached } from '@/lib/goals'

export function useGoals() {
  return useQuery({
    queryKey: ['goals'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('goals')
        .select('*')
        .order('created_at', { ascending: false })

      if (error) throw error
      return data as Goal[]
    },
  })
}

export function useCreateGoal() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (data: Omit<InsertTables<'goals'>, 'user_id'>) => {
      const { data: auth } = await supabase.auth.getUser()
      if (!auth.user) throw new Error('Non autenticato')

      const { data: goal, error } = await supabase
        .from('goals')
        .insert({ ...data, user_id: auth.user.id })
        .select()
        .single()

      if (error) throw error
      return goal as Goal
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['goals'] }),
  })
}

export function useAddGoalProgress() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({ id, amount, currentAmount, targetAmount }: { id: string; amount: number; currentAmount: number; targetAmount: number }) => {
      if (isNaN(amount) || amount === 0) throw new Error('Importo non valido')
      const newAmount = Math.max(0, Math.round((currentAmount + amount) * 100) / 100)
      const reached = isGoalReached({ current_amount: newAmount, target_amount: targetAmount })
      const { data, error } = await supabase
        .from('goals')
        .update({
          current_amount: newAmount,
          ...(reached ? { is_completed: true, completed_at: new Date().toISOString() } : {}),
        })
        .eq('id', id)
        .select()
        .single()

      if (error) throw error
      return data as Goal
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['goals'] }),
  })
}

export function useCompleteGoal() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({ id, currentAmount }: { id: string; currentAmount: number }) => {
      const { data, error } = await supabase
        .from('goals')
        .update({
          is_completed: true,
          completed_at: new Date().toISOString(),
          current_amount: currentAmount,
        })
        .eq('id', id)
        .select()
        .single()

      if (error) throw error
      return data as Goal
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['goals'] }),
  })
}

export function useUpdateGoal() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async ({ id, data }: { id: string; data: UpdateTables<'goals'> }) => {
      const { data: goal, error } = await supabase
        .from('goals')
        .update(data)
        .eq('id', id)
        .select()
        .single()

      if (error) throw error
      return goal as Goal
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['goals'] }),
  })
}

export function useDeleteGoal() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('goals').delete().eq('id', id)
      if (error) throw error
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['goals'] }),
  })
}
