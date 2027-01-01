import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'
import { checkRateLimit } from '@/lib/rateLimit'
import { fetchAllRows } from '@/lib/supabaseFetchAll'
import { callClaudeTool, MODEL_SMALL, type ClaudeTool } from '@/lib/ai/claude'
import { findCategoryDrift, type HistoryRow } from '@/lib/categoryConsistency'

const LOOKBACK_MONTHS = 12
const TX_LIMIT = 5000
const MAX_GROUPS_AI = 40
const RATE_LIMIT = 10
const RATE_WINDOW_MS = 10 * 60 * 1000
const UNCATEGORIZED = 'non categorizzato'

const SYSTEM = `Controlli la coerenza delle categorie assegnate dai movimenti di un utente italiano.
Per ogni gruppo ricevi un esercente, la categoria in cui l'utente lo mette di solito e le altre categorie in cui sono finiti alcuni movimenti.
Decidi per ogni gruppo:
- "fix": i movimenti fuori categoria sono quasi certamente errori di assegnazione (es. un supermercato in "Shopping" quando di solito è "Alimentari"), oppure sono senza categoria;
- "review": plausibile in entrambi i sensi, l'utente deve guardare i singoli movimenti;
- "keep": l'esercente vende cose diverse o la descrizione è generica (marketplace, bonifici a persone, prelievi), la varietà è legittima.
Il motivo è una frase breve in italiano, senza ripetere i numeri.`

// POST /api/ai/category-drift
// Trova i gruppi di movimenti dello stesso esercente assegnati a categorie diverse
// dalla dominante (calcolo deterministico in src/lib/categoryConsistency.ts) e
// chiede a Claude di giudicare quali sono errori e quali varietà legittima.
// Senza ANTHROPIC_API_KEY restituisce comunque i gruppi, con ai_available=false.
export async function POST() {
  const cookieStore = await cookies()
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { cookies: { getAll: () => cookieStore.getAll(), setAll: () => {} } }
  )
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Non autorizzato' }, { status: 401 })

  if (!checkRateLimit(`ai:category-drift:${user.id}`, RATE_LIMIT, RATE_WINDOW_MS)) {
    return NextResponse.json({ error: 'Troppe richieste, riprova più tardi' }, { status: 429 })
  }

  const since = new Date()
  since.setMonth(since.getMonth() - LOOKBACK_MONTHS)
  const [expRes, incRes, transactions] = await Promise.all([
    supabase.from('expense_categories').select('id, name').eq('user_id', user.id),
    supabase.from('income_categories').select('id, name').eq('user_id', user.id),
    // A pagine: una sola richiesta si fermerebbe a 1000 righe senza avvisare
    fetchAllRows(
      (from, to) =>
        supabase
          .from('transactions')
          .select('id, type, category_id, description, date, amount')
          .eq('user_id', user.id)
          .in('type', ['expense', 'income'])
          .not('description', 'is', null)
          .gte('date', since.toISOString().slice(0, 10))
          .order('date', { ascending: false })
          .order('id')
          .range(from, to),
      TX_LIMIT
    ).catch(() => null),
  ])
  if (!transactions) return NextResponse.json({ error: 'Lettura movimenti non riuscita' }, { status: 500 })

  const cats = [...(expRes.data ?? []), ...(incRes.data ?? [])]
  const nameById = new Map(cats.map((c) => [c.id, c.name]))
  const uncategorizedIds = new Set(cats.filter((c) => c.name.trim().toLowerCase() === UNCATEGORIZED).map((c) => c.id))

  const rows: HistoryRow[] = transactions.map((t) => ({
    id: t.id,
    type: t.type as HistoryRow['type'],
    category_id: t.category_id,
    description: t.description,
    date: t.date,
    amount: Number(t.amount),
  }))
  const groups = findCategoryDrift(rows, uncategorizedIds)

  type Verdict = { verdict: 'fix' | 'review' | 'keep'; reason: string }
  const verdicts = new Map<string, Verdict>()
  const apiKey = process.env.ANTHROPIC_API_KEY
  let aiAvailable = Boolean(apiKey)

  if (apiKey && groups.length > 0) {
    const reviewed = groups.slice(0, MAX_GROUPS_AI)
    const label = (id: string) => (id ? nameById.get(id) ?? 'categoria sconosciuta' : 'senza categoria')
    const lines = reviewed.map((g, i) => {
      const others = g.outlierCategories.map((o) => `${label(o.categoryId)} ×${o.count}`).join(', ')
      return `${i + 1}. esercente "${g.merchant}" (${g.type === 'income' ? 'entrata' : 'spesa'}) — di solito: ${label(g.dominantCategoryId)} ×${g.dominantCount} — altrove: ${others} — esempi: ${g.samples.map((s) => `"${s.slice(0, 60)}"`).join(', ')}`
    })
    const tool: ClaudeTool = {
      name: 'judge_groups',
      description: 'Giudica ogni gruppo di assegnazioni.',
      input_schema: {
        type: 'object',
        properties: {
          groups: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                n: { type: 'integer' },
                verdict: { type: 'string', enum: ['fix', 'review', 'keep'] },
                reason: { type: 'string' },
              },
              required: ['n', 'verdict', 'reason'],
            },
          },
        },
        required: ['groups'],
      },
    }
    try {
      const out = await callClaudeTool<{ groups: { n: number; verdict: Verdict['verdict']; reason: string }[] }>({
        apiKey,
        model: MODEL_SMALL,
        system: SYSTEM,
        prompt: `Gruppi da giudicare:\n${lines.join('\n')}`,
        tool,
        maxTokens: 3000,
      })
      if (out.ok) {
        for (const j of out.input.groups ?? []) {
          const g = reviewed[j.n - 1]
          if (g) verdicts.set(g.id, { verdict: j.verdict, reason: String(j.reason ?? '').slice(0, 200) })
        }
      } else {
        aiAvailable = false
      }
    } catch {
      aiAvailable = false
    }
  }

  // Ordine: prima gli errori certi, poi da verificare, poi i non giudicati, infine "keep"
  const rank = { fix: 0, review: 1, none: 2, keep: 3 } as const
  const result = groups
    .map((g) => {
      const v = verdicts.get(g.id)
      return {
        id: g.id,
        type: g.type,
        merchant: g.merchant,
        dominant_category_id: g.dominantCategoryId,
        dominant_count: g.dominantCount,
        total: g.total,
        samples: g.samples,
        verdict: v?.verdict ?? null,
        reason: v?.reason ?? null,
        outliers: g.outliers.map((r) => ({
          id: r.id!,
          date: r.date ?? '',
          amount: r.amount ?? 0,
          description: r.description ?? '',
          category_id: r.category_id && !uncategorizedIds.has(r.category_id) ? r.category_id : null,
        })),
      }
    })
    .sort((a, b) => rank[a.verdict ?? 'none'] - rank[b.verdict ?? 'none'])

  return NextResponse.json({ groups: result, ai_available: aiAvailable, analyzed_transactions: rows.length })
}
