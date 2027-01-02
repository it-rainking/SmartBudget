'use client'

import { useMemo } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { useInvoices } from '@/hooks/useInvoices'
import { useGoals } from '@/hooks/useGoals'
import { goalPercent, isGoalReached } from '@/lib/goals'
import { useMonthlyKPIs } from '@/hooks/useTransactions'
import { useMonthlyBudget } from '@/hooks/useBudget'
import { useSettings } from '@/hooks/useSettings'
import { describeChange, isIncomeMeaningful } from '@/lib/finance/monthly'
import { getLocalDateString, daysBetween, formatCurrency } from '@/lib/utils'

export interface AppNotification {
  id: string
  type: 'warning' | 'info' | 'success'
  icon: string
  title: string
  body: string
}

export function useNotifications() {
  const today = new Date()
  const month = today.getMonth() + 1
  const year = today.getFullYear()
  const todayStr = getLocalDateString(today)

  const { data: invoices } = useInvoices()
  const { data: goals } = useGoals()
  const { data: kpis } = useMonthlyKPIs(month, year)
  const { data: budget } = useMonthlyBudget(month, year)
  const { data: settings } = useSettings()
  const currency = settings?.currency || 'EUR'

  const notifications = useMemo<AppNotification[]>(() => {
    const items: AppNotification[] = []
    const fmt = (n: number) => formatCurrency(n, currency)

    // Fatture in scadenza nei prossimi 7 giorni
    invoices?.forEach(inv => {
      if (inv.status === 'paid' || inv.status === 'cancelled') return
      const diff = daysBetween(todayStr, inv.due_date)
      if (diff >= 0 && diff <= 7) {
        items.push({
          id: `inv-due-${inv.id}`,
          type: diff <= 2 ? 'warning' : 'info',
          icon: diff <= 2 ? '⚠️' : '📅',
          title: diff === 0 ? 'Fattura in scadenza oggi' : `Fattura in scadenza tra ${diff} giorni`,
          body: `${inv.name} — €${inv.amount.toFixed(2)}`,
        })
      }
    })

    // Fatture scadute
    const overdue = invoices?.filter(inv => inv.status === 'overdue') ?? []
    if (overdue.length > 0) {
      items.push({
        id: 'invoices-overdue',
        type: 'warning',
        icon: '🔴',
        title: `${overdue.length} fattura${overdue.length > 1 ? 'e' : ''} scaduta${overdue.length > 1 ? '' : ''}`,
        body: overdue.map(i => i.name).join(', '),
      })
    }

    // Obiettivi quasi completati (>= 90%)
    goals?.filter(g => !g.is_completed).forEach(g => {
      if (goalPercent(g) >= 90) {
        items.push({
          id: `goal-near-${g.id}`,
          type: 'success',
          icon: '🏆',
          title: isGoalReached(g) ? 'Obiettivo raggiunto!' : 'Obiettivo quasi raggiunto!',
          body: `${g.name}: ${goalPercent(g)}% completato`,
        })
      }
    })

    // Budget mensile sforato
    if (kpis && budget) {
      const budgetedExpenses = (budget.items ?? [])
        .filter(i => i.category_type === 'expense')
        .reduce((s, i) => s + i.planned_amount, 0)
      // Confronto sulle sole spese ordinarie: una spesa una tantum marcata
      // come eccezionale non deve far scattare l'alert di budget sforato.
      if (budgetedExpenses > 0 && kpis.ordinaryExpenses > budgetedExpenses * 1.1) {
        items.push({
          id: 'budget-overrun',
          type: 'warning',
          icon: '📊',
          title: 'Budget spese superato',
          body: `${fmt(kpis.ordinaryExpenses)} di spese su ${fmt(budgetedExpenses)} pianificati (${describeChange(kpis.ordinaryExpenses, budgetedExpenses, fmt)})`,
        })
      }
    }

    // Saldo negativo questo mese, valutato a condizioni normali: i movimenti
    // eccezionali sono esclusi, così un acquisto straordinario non genera un
    // falso allarme. Il saldo ordinario tiene già conto, se necessario,
    // dell'entrata tipica stimata quando lo stipendio non è ancora arrivato —
    // vedi kpis.isIncomeEstimated in useMonthlyKPIs.
    if (kpis && kpis.ordinaryBalance < 0) {
      const ordinaryOutflow = kpis.ordinaryExpenses + kpis.ordinarySavings + kpis.ordinaryDebts
      if (!kpis.isIncomeEstimated && !isIncomeMeaningful(kpis.ordinaryIncome, ordinaryOutflow)) {
        // Entrate assenti o di pochi euro e nessuno storico da cui stimarle:
        // manca un dato, non è detto che il mese sia in rosso
        items.push({
          id: 'missing-income',
          type: 'info',
          icon: '💼',
          title: 'Entrate del mese non ancora registrate',
          body: `Finora ${formatCurrency(kpis.ordinaryIncome, currency)}: registra lo stipendio per avere un saldo netto attendibile`,
        })
      } else {
        items.push({
          id: 'negative-balance',
          type: 'warning',
          icon: '📉',
          title: 'Saldo mensile negativo',
          body: kpis.isIncomeEstimated
            ? `Anche stimando entrate per ${formatCurrency(kpis.projectedIncome, currency)} (finora ${formatCurrency(kpis.ordinaryIncome, currency)}), le uscite superano il saldo previsto`
            : `Le uscite superano le entrate questo mese`,
        })
      }
    }

    return items
  }, [invoices, goals, kpis, budget, todayStr, currency])

  return notifications
}

// Notifiche persistite nel DB (tabella notifications)
export function usePersistedNotifications() {
  return useQuery({
    queryKey: ['notifications'],
    queryFn: async () => {
      const { data: auth } = await supabase.auth.getUser()
      if (!auth.user) return []
      const { data, error } = await supabase
        .from('notifications')
        .select('*')
        .eq('user_id', auth.user.id)
        .eq('is_read', false)
        .order('created_at', { ascending: false })
        .limit(20)
      if (error) throw error
      return data ?? []
    },
  })
}

// Segna una notifica DB come letta
export function useMarkNotificationRead() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('notifications')
        .update({ is_read: true, read_at: new Date().toISOString() })
        .eq('id', id)
      if (error) throw error
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  })
}
