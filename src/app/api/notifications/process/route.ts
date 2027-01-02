import { createClient, SupabaseClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { secretsMatch } from '@/lib/security'
import type { Database } from '@/types/database'
import { goalPercent, isGoalReached } from '@/lib/goals'

// Cron worker server-side: calcola notifiche automatiche, deduplica, persiste e invia
export async function POST(req: Request) {
  const cronSecret = process.env.CRON_SECRET
  const authHeader = req.headers.get('authorization')
  if (!cronSecret || !authHeader || !secretsMatch(authHeader, `Bearer ${cronSecret}`)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )

  // Recupera utenti con almeno un canale di notifica abilitato
  const { data: usersSettings, error: settingsError } = await supabase
    .from('settings')
    .select('user_id, notify_email, notify_telegram')
    .or('notify_email.eq.true,notify_telegram.eq.true')

  if (settingsError) {
    return NextResponse.json({ error: 'Lettura delle preferenze di notifica fallita' }, { status: 500 })
  }
  if (!usersSettings?.length) return NextResponse.json({ ok: true, processed: 0 })

  // Serve per chiamare /send: senza, le notifiche verrebbero registrate come
  // fatte ma mai spedite.
  const origin = process.env.NEXT_PUBLIC_APP_URL
  if (!origin) {
    return NextResponse.json({ error: 'NEXT_PUBLIC_APP_URL non configurata' }, { status: 500 })
  }

  const today = new Date().toISOString().split('T')[0]
  const results = await Promise.allSettled(
    usersSettings.map((s) => processUserNotifications(supabase, s.user_id as string, today, origin))
  )

  // Il motivo resta nei log del server: la risposta finisce nei log di GitHub
  // Actions, pubblici, e riporta solo i conteggi.
  const failures = results.filter((r) => r.status === 'rejected')
  for (const f of failures) console.error('[notifiche]', f.reason instanceof Error ? f.reason.message : f.reason)

  // Uno stato di errore fa fallire il workflow, altrimenti nessuno se ne accorge
  return NextResponse.json(
    { ok: failures.length === 0, processed: results.length - failures.length, failed: failures.length },
    { status: failures.length > 0 ? 502 : 200 }
  )
}

async function processUserNotifications(
  supabase: SupabaseClient<Database>,
  userId: string,
  today: string,
  origin: string
) {
  // 1. Recupera i dati necessari per il calcolo delle notifiche
  const [invoicesRes, goalsRes] = await Promise.all([
    supabase
      .from('invoices')
      .select('id,name,amount,due_date,status')
      .eq('user_id', userId),
    supabase
      .from('goals')
      .select('id,name,target_amount,current_amount,deadline,is_completed')
      .eq('user_id', userId)
      .eq('is_completed', false),
  ])
  const readError = invoicesRes.error ?? goalsRes.error
  if (readError) throw new Error(`Lettura dati fallita: ${readError.message}`)

  const notifications: Array<{
    type: 'bill_due' | 'goal_progress'
    title: string
    message: string
    data: Record<string, unknown>
  }> = []

  // Fatture in scadenza nei prossimi 3 giorni (escluse pagate/annullate)
  // Confronto su stringhe YYYY-MM-DD per evitare problemi di timezone con new Date('YYYY-MM-DD')
  const in3DaysStr = (() => {
    const d = new Date()
    d.setDate(d.getDate() + 3)
    return d.toISOString().split('T')[0]
  })()
  for (const inv of (invoicesRes.data ?? []) as Array<Record<string, unknown>>) {
    if (inv.status === 'paid' || inv.status === 'cancelled') continue
    const dueStr = inv.due_date as string
    if (dueStr >= today && dueStr <= in3DaysStr) {
      // Normalizza a mezzogiorno per calcolare daysLeft senza edge case DST
      const dueNoon = new Date(`${dueStr}T12:00:00`)
      const daysLeft = Math.round((dueNoon.getTime() - Date.now()) / 86400000)
      notifications.push({
        type: 'bill_due',
        title: `Fattura in scadenza: ${inv.name}`,
        message: daysLeft <= 0 ? 'Scade oggi!' : `Scade tra ${daysLeft} ${daysLeft === 1 ? 'giorno' : 'giorni'}`,
        data: { source_id: inv.id },
      })
    }
  }

  // Obiettivi al 90% o più di completamento
  for (const goal of (goalsRes.data ?? []) as Array<Record<string, unknown>>) {
    const amounts = { current_amount: Number(goal.current_amount) || 0, target_amount: Number(goal.target_amount) || 0 }
    const pct = goalPercent(amounts)
    if (pct >= 90) {
      notifications.push({
        type: 'goal_progress',
        title: `${isGoalReached(amounts) ? 'Obiettivo raggiunto' : 'Obiettivo quasi raggiunto'}: ${goal.name}`,
        message: `Sei al ${pct}% del tuo obiettivo!`,
        data: { source_id: goal.id },
      })
    }
  }

  if (!notifications.length) return

  // 2. Deduplicazione: scarta notifiche già generate nelle ultime 24h (stesso type + source_id)
  const since = new Date(Date.now() - 86400000).toISOString()
  const { data: recent, error: recentError } = await supabase
    .from('notifications')
    .select('type, data')
    .eq('user_id', userId)
    .gte('created_at', since)
  if (recentError) throw new Error(`Lettura notifiche recenti fallita: ${recentError.message}`)

  const recentKeys = new Set(
    (recent ?? []).map(
      (n) => `${n.type}:${(n.data as Record<string, unknown> | null)?.source_id ?? ''}`
    )
  )

  const newNotifs = notifications.filter(
    (n) => !recentKeys.has(`${n.type}:${n.data.source_id ?? ''}`)
  )
  if (!newNotifs.length) return

  // 3. Persisti le nuove notifiche
  // Senza salvataggio la deduplica non le vedrebbe e il giro successivo le
  // rimanderebbe: si invia solo ciò che è stato registrato.
  const { error: insertError } = await supabase
    .from('notifications')
    .insert(newNotifs.map((n) => ({ ...n, user_id: userId })))
  if (insertError) throw new Error(`Salvataggio notifiche fallito: ${insertError.message}`)

  // 4. Invia ogni notifica tramite i canali configurati (email/Telegram)
  const secret = process.env.CRON_SECRET!
  const outcomes = await Promise.allSettled(
    newNotifs.map(async (n) => {
      const res = await fetch(`${origin}/api/notifications/send`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${secret}`,
        },
        body: JSON.stringify({ user_id: userId, title: n.title, message: n.message }),
      })
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null
        throw new Error(body?.error ?? `HTTP ${res.status}`)
      }
    })
  )
  const undelivered = outcomes.filter((o) => o.status === 'rejected')
  if (undelivered.length > 0) {
    const reasons = [...new Set(undelivered.map((o) => (o.reason instanceof Error ? o.reason.message : String(o.reason))))]
    throw new Error(`${undelivered.length} notifiche su ${newNotifs.length} non consegnate (${reasons.join('; ')})`)
  }
}
