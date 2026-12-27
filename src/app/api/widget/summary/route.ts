import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { incomeHistoryStart } from '@/lib/monthlyPlan'
import { secretsMatch } from '@/lib/security'
import { fetchAllRows } from '@/lib/supabaseFetchAll'
import { getMonthDateRange } from '@/lib/utils'
import { buildWidgetSummary } from '@/lib/widget/summary'
import type { Database } from '@/types/database'

export const dynamic = 'force-dynamic'

const MIN_TOKEN_LENGTH = 32
const NO_STORE = { 'Cache-Control': 'no-store' }

const fail = (error: string, status: number) => NextResponse.json({ error }, { status, headers: NO_STORE })

// GET /api/widget/summary
// Numeri del widget iOS, in sola lettura e per un solo utente (WIDGET_USER_ID).
// Il widget non ha una sessione: si presenta con WIDGET_TOKEN. La service role
// key scavalca la RLS, quindi OGNI query deve filtrare per user_id.
export async function GET(req: Request) {
  const token = process.env.WIDGET_TOKEN
  const authHeader = req.headers.get('authorization')
  // Una chiave corta si indovina: vale come non impostata
  if (!token || token.length < MIN_TOKEN_LENGTH || !authHeader || !secretsMatch(authHeader, `Bearer ${token}`)) {
    return fail('Unauthorized', 401)
  }

  const userId = process.env.WIDGET_USER_ID
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!userId || !supabaseUrl || !serviceRoleKey) {
    const missing = [
      !userId && 'WIDGET_USER_ID',
      !supabaseUrl && 'NEXT_PUBLIC_SUPABASE_URL',
      !serviceRoleKey && 'SUPABASE_SERVICE_ROLE_KEY',
    ].filter(Boolean)
    return fail(`Configurazione incompleta: ${missing.join(', ')}`, 500)
  }

  const supabase = createClient<Database>(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } })

  // Il server gira in UTC: dopo mezzanotte in Italia sarebbe ancora ieri
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Rome' })
  const [year, month] = today.split('-').map(Number)
  const { startDate, endDate } = getMonthDateRange(month, year)
  const prevStart = month === 1 ? `${year - 1}-12-01` : `${year}-${String(month - 1).padStart(2, '0')}-01`

  try {
    const [settings, expenseCats, savingCats, recurring, transactions, incomeHistory] = await Promise.all([
      supabase.from('settings').select('currency').eq('user_id', userId).maybeSingle(),
      supabase.from('expense_categories').select('id, spending_group').eq('user_id', userId),
      supabase.from('saving_categories').select('id, name').eq('user_id', userId),
      supabase.from('recurring_expenses').select('id, amount, start_date, is_active').eq('user_id', userId),
      fetchAllRows((from, to) =>
        supabase
          .from('transactions')
          .select('type, amount, date, category_id, payment_method, is_exceptional, is_recurring, recurring_expense_id, installment_plan_id')
          .eq('user_id', userId)
          .gte('date', prevStart)
          .lte('date', endDate)
          .order('id')
          .range(from, to)
      ),
      fetchAllRows((from, to) =>
        supabase
          .from('transactions')
          .select('date, amount')
          .eq('user_id', userId)
          .eq('type', 'income')
          .eq('is_exceptional', false)
          .gte('date', incomeHistoryStart(month, year))
          .lt('date', startDate)
          .order('id')
          .range(from, to)
      ),
    ])

    // Una lettura fallita non è un mese vuoto: meglio nessun numero che uno falso
    const readError = settings.error ?? expenseCats.error ?? savingCats.error ?? recurring.error
    if (readError) throw readError
    // Senza riga in settings l'ID non appartiene a un utente dell'app: gli zeri
    // sembrerebbero dati veri
    if (!settings.data) return fail('WIDGET_USER_ID non corrisponde a nessun utente', 500)

    const summary = buildWidgetSummary({
      today,
      currency: settings.data.currency || 'EUR',
      transactions: transactions.map((t) => ({
        type: t.type,
        amount: Number(t.amount),
        date: t.date,
        category_id: t.category_id,
        payment_method: t.payment_method,
        is_exceptional: !!t.is_exceptional,
        is_recurring: !!t.is_recurring,
        recurring_expense_id: t.recurring_expense_id ?? null,
        installment_plan_id: t.installment_plan_id ?? null,
      })),
      incomeHistory,
      expenseCategories: (expenseCats.data ?? []).map((c) => ({ id: c.id, spending_group: c.spending_group ?? null })),
      savingCategories: savingCats.data ?? [],
      recurringModels: recurring.data ?? [],
    })
    return NextResponse.json(summary, { headers: NO_STORE })
  } catch (e) {
    console.error('Widget: lettura dei dati fallita', e)
    return fail('Errore lettura dati', 500)
  }
}
