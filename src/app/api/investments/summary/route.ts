import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { buildInvestmentSummary } from '@/lib/investments/summary'
import type { Database } from '@/types/database'

// GET /api/investments/summary
// Riepilogo portafoglio: get_investment_summary() fa il join holdings <->
// assets <-> ultimo price_snapshot in una sola query; il calcolo sta in
// src/lib/investments/summary.ts.
//
// Valute: ogni posizione mantiene i valori nella propria valuta e riceve in più
// i valori convertiti nella valuta di riferimento dell'utente (settings.currency),
// usando i cambi aggiornati dal cron in `fx_rates`. Totali, pesi e ripartizione
// per classe sono calcolati sui valori convertiti, così sommano importi omogenei.
export async function GET() {
  const cookieStore = await cookies()
  const supabase = createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { cookies: { getAll: () => cookieStore.getAll(), setAll: () => {} } }
  )
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Non autorizzato' }, { status: 401 })

  const [summaryRes, settingsRes, fxRes] = await Promise.all([
    supabase.rpc('get_investment_summary', { p_user_id: user.id }),
    supabase.from('settings').select('currency').eq('user_id', user.id).maybeSingle(),
    supabase.from('fx_rates').select('base, quote, rate, fetched_at'),
  ])
  if (summaryRes.error) return NextResponse.json({ error: summaryRes.error.message }, { status: 500 })
  // Senza la valuta di riferimento i totali uscirebbero in euro per chiunque
  if (settingsRes.error) return NextResponse.json({ error: settingsRes.error.message }, { status: 500 })

  const rows = summaryRes.data ?? []

  // Valuta delle quotazioni usate: la funzione SQL non la restituisce. Si
  // rileggono le stesse righe (asset + istante), poche perché ogni giro del
  // cron le scrive tutte insieme.
  const fetchedAt = [...new Set(rows.map((r) => r.fetched_at).filter((v): v is string => !!v))]
  const priceCurrencies = new Map<string, string>()
  if (fetchedAt.length > 0) {
    const { data, error } = await supabase
      .from('price_snapshots')
      .select('asset_id, currency, fetched_at')
      .in('asset_id', rows.filter((r) => r.fetched_at).map((r) => r.asset_id))
      .in('fetched_at', fetchedAt)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    const usedAt = new Map(rows.map((r) => [r.asset_id, r.fetched_at && Date.parse(r.fetched_at)]))
    for (const s of data) {
      if (usedAt.get(s.asset_id) === Date.parse(s.fetched_at)) priceCurrencies.set(s.asset_id, s.currency)
    }
  }

  return NextResponse.json(
    buildInvestmentSummary(rows, fxRes.data ?? [], settingsRes.data?.currency, priceCurrencies)
  )
}
