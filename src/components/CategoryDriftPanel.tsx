'use client'

import { useState } from 'react'
import { ListChecks, RefreshCw, ChevronDown, ChevronUp } from 'lucide-react'
import {
  useCategoryDriftAnalysis,
  useReassignCategory,
  type DriftGroupResult,
} from '@/hooks/useCategoryConsistency'
import { useExpenseCategories, useIncomeCategories } from '@/hooks/useCategories'
import { useSettings } from '@/hooks/useSettings'
import { useToast } from '@/components/Toast'
import { classNames, formatCurrency, formatDate } from '@/lib/utils'

const IGNORED_KEY = 'smartbudget:category-drift-ignored'

const VERDICT_LABEL = { fix: 'Probabile errore', review: 'Da verificare', keep: 'Uso misto legittimo' } as const
const VERDICT_STYLE = {
  fix: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300',
  review: 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300',
  keep: 'bg-zinc-100 text-zinc-600 dark:bg-zinc-700 dark:text-zinc-300',
} as const

// Gruppi ignorati: per esercente + categoria dominante, così un gruppo che cambia
// dominante torna a essere proposto. Preferenza del solo browser corrente.
function readIgnored(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(IGNORED_KEY) ?? '[]') as string[])
  } catch {
    return new Set()
  }
}
function writeIgnored(s: Set<string>) {
  try {
    localStorage.setItem(IGNORED_KEY, JSON.stringify([...s]))
  } catch { /* storage non disponibile */ }
}
const ignoreKey = (g: DriftGroupResult) => `${g.id}|${g.dominant_category_id}`

interface Cat { id: string; name: string; icon?: string | null }

function GroupCard({
  group,
  categories,
  fmt,
  onFixed,
  onIgnore,
}: {
  group: DriftGroupResult
  categories: Cat[]
  fmt: (n: number) => string
  onFixed: (ids: string[]) => void
  onIgnore: () => void
}) {
  const { showToast } = useToast()
  const reassign = useReassignCategory()
  const [open, setOpen] = useState(group.verdict === 'fix')
  const [target, setTarget] = useState(group.dominant_category_id)
  // Con giudizio "da verificare" nessuna riga è preselezionata: va scelto a mano
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(group.verdict === 'review' ? [] : group.outliers.map((o) => o.id)),
  )

  const nameOf = (id: string | null) => {
    if (!id) return 'Senza categoria'
    const c = categories.find((x) => x.id === id)
    return c ? `${c.icon ? `${c.icon} ` : ''}${c.name}` : 'Categoria non attiva'
  }
  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const allSelected = selected.size === group.outliers.length
  const targetName = categories.find((c) => c.id === target)?.name ?? 'categoria'

  async function apply() {
    const ids = [...selected]
    try {
      await reassign.mutateAsync({ ids, categoryId: target })
      showToast(`${ids.length} ${ids.length === 1 ? 'movimento spostato' : 'movimenti spostati'} in ${targetName}`, 'success')
      onFixed(ids)
    } catch (err) {
      showToast(`Correzione non riuscita: ${err instanceof Error ? err.message : 'errore'}`, 'error')
    }
  }

  return (
    <div className="rounded-lg border border-zinc-100 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800/50">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full flex items-start justify-between gap-3 p-3.5 text-left"
      >
        <div className="min-w-0">
          <p className="text-sm font-medium text-zinc-900 dark:text-white truncate">{group.samples[0] ?? group.merchant}</p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
            Di solito {nameOf(group.dominant_category_id)} ({group.dominant_count} su {group.total}) · {group.outliers.length}{' '}
            {group.outliers.length === 1 ? 'movimento altrove' : 'movimenti altrove'}
          </p>
          {group.verdict && (
            <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
              <span className={classNames('px-1.5 py-0.5 rounded font-medium', VERDICT_STYLE[group.verdict])}>{VERDICT_LABEL[group.verdict]}</span>
              {group.reason && <span className="text-zinc-600 dark:text-zinc-400">{group.reason}</span>}
            </p>
          )}
        </div>
        {open ? <ChevronUp size={16} className="shrink-0 text-zinc-400 mt-0.5" /> : <ChevronDown size={16} className="shrink-0 text-zinc-400 mt-0.5" />}
      </button>

      {open && (
        <div className="px-3.5 pb-3.5 space-y-3">
          <label className="flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-400">
            <input
              type="checkbox"
              checked={allSelected}
              onChange={() => setSelected(new Set(allSelected ? [] : group.outliers.map((o) => o.id)))}
            />
            Seleziona tutti
          </label>
          <ul className="divide-y divide-zinc-100 dark:divide-zinc-700 rounded-md border border-zinc-100 dark:border-zinc-700 bg-white dark:bg-zinc-800">
            {group.outliers.map((o) => (
              <li key={o.id}>
                <label className="flex items-center gap-3 px-3 py-2 text-sm cursor-pointer">
                  <input type="checkbox" checked={selected.has(o.id)} onChange={() => toggle(o.id)} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-zinc-800 dark:text-zinc-200">{o.description}</span>
                    <span className="block text-xs text-zinc-500 dark:text-zinc-400">
                      {formatDate(o.date)} · {nameOf(o.category_id)}
                    </span>
                  </span>
                  <span className="shrink-0 tabular-nums text-zinc-700 dark:text-zinc-300">{fmt(o.amount)}</span>
                </label>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              aria-label="Categoria di destinazione"
              className="min-w-0 flex-1 sm:flex-none px-3 py-2 rounded-lg border border-zinc-300 dark:border-zinc-600 bg-white dark:bg-zinc-700 text-sm text-zinc-900 dark:text-white"
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{c.icon} {c.name}</option>
              ))}
            </select>
            <button
              type="button"
              onClick={apply}
              disabled={selected.size === 0 || reassign.isPending || !categories.some((c) => c.id === target)}
              className="px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white text-sm font-medium"
            >
              {reassign.isPending ? 'Salvataggio...' : `Sposta ${selected.size} in ${targetName}`}
            </button>
            <button
              type="button"
              onClick={onIgnore}
              className="px-3 py-2 rounded-lg text-sm text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-700"
            >
              Va bene così
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

/**
 * Coerenza delle categorie: elenca gli esercenti con movimenti finiti in
 * categorie diverse da quella abituale (o senza categoria), con il giudizio
 * dell'AI su quali sono errori, e permette di correggerli in blocco.
 */
export function CategoryDriftPanel() {
  const { showToast } = useToast()
  const analysis = useCategoryDriftAnalysis()
  const { data: expenseCategories } = useExpenseCategories()
  const { data: incomeCategories } = useIncomeCategories()
  const { data: settings } = useSettings()
  const fmt = (n: number) => formatCurrency(n, settings?.currency || 'EUR')
  const [ignored, setIgnored] = useState<Set<string>>(() => (typeof window === 'undefined' ? new Set() : readIgnored()))
  const [fixedIds, setFixedIds] = useState<Set<string>>(new Set())
  const [showKeep, setShowKeep] = useState(false)

  async function analyze() {
    setFixedIds(new Set())
    try {
      await analysis.mutateAsync()
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Analisi non riuscita', 'error')
    }
  }

  const groups = (analysis.data?.groups ?? [])
    .map((g) => ({ ...g, outliers: g.outliers.filter((o) => !fixedIds.has(o.id)) }))
    .filter((g) => g.outliers.length > 0 && !ignored.has(ignoreKey(g)))
  const actionable = groups.filter((g) => g.verdict !== 'keep')
  const keep = groups.filter((g) => g.verdict === 'keep')
  const outlierCount = actionable.reduce((n, g) => n + g.outliers.length, 0)

  function ignore(g: DriftGroupResult) {
    const next = new Set(ignored)
    next.add(ignoreKey(g))
    setIgnored(next)
    writeIgnored(next)
  }

  const catsFor = (g: DriftGroupResult): Cat[] => (g.type === 'income' ? incomeCategories : expenseCategories) ?? []

  return (
    <div id="coerenza-categorie" className="bg-white dark:bg-zinc-800 rounded-xl p-6 shadow-sm border border-zinc-100 dark:border-zinc-700">
      <div className="flex items-start justify-between gap-4 mb-4">
        <div>
          <h2 className="text-sm font-semibold text-zinc-700 dark:text-zinc-300 uppercase tracking-wide flex items-center gap-1.5">
            <ListChecks size={14} className="text-emerald-500" />
            Coerenza categorie
          </h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
            Trova i movimenti dello stesso esercente finiti in categorie diverse da quella abituale
          </p>
        </div>
        <button
          type="button"
          onClick={analyze}
          disabled={analysis.isPending}
          className="flex-shrink-0 flex items-center gap-1.5 px-3.5 py-2 bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white rounded-lg text-xs font-medium transition-colors"
        >
          <RefreshCw size={13} className={analysis.isPending ? 'animate-spin' : ''} />
          {analysis.isPending ? 'Analisi...' : analysis.isSuccess ? 'Rianalizza' : 'Analizza'}
        </button>
      </div>

      {analysis.isPending && (
        <div className="space-y-2.5">
          {[1, 2, 3].map((i) => <div key={i} className="h-16 bg-zinc-100 dark:bg-zinc-700 rounded-lg animate-pulse" />)}
        </div>
      )}

      {analysis.isSuccess && !analysis.isPending && (
        <>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mb-3">
            {analysis.data.analyzed_transactions} movimenti degli ultimi 12 mesi
            {actionable.length > 0 && ` · ${actionable.length} esercenti con ${outlierCount} movimenti da controllare`}
            {!analysis.data.ai_available && ' · giudizio AI non disponibile, gruppi calcolati sullo storico'}
          </p>

          {actionable.length > 0 ? (
            <div className="space-y-2">
              {actionable.map((g) => (
                <GroupCard
                  key={g.id}
                  group={g}
                  categories={catsFor(g)}
                  fmt={fmt}
                  onFixed={(ids) => setFixedIds((prev) => new Set([...prev, ...ids]))}
                  onIgnore={() => ignore(g)}
                />
              ))}
            </div>
          ) : (
            <p className="text-sm text-center py-6 text-zinc-500 dark:text-zinc-400">Nessuna assegnazione incoerente da correggere.</p>
          )}

          {keep.length > 0 && (
            <div className="mt-4">
              <button
                type="button"
                onClick={() => setShowKeep((v) => !v)}
                className="text-xs text-zinc-500 hover:text-zinc-700 dark:text-zinc-400 dark:hover:text-zinc-200"
              >
                {showKeep ? 'Nascondi' : 'Mostra'} {keep.length} {keep.length === 1 ? 'esercente' : 'esercenti'} con uso misto legittimo
              </button>
              {showKeep && (
                <div className="space-y-2 mt-2">
                  {keep.map((g) => (
                    <GroupCard
                      key={g.id}
                      group={g}
                      categories={catsFor(g)}
                      fmt={fmt}
                      onFixed={(ids) => setFixedIds((prev) => new Set([...prev, ...ids]))}
                      onIgnore={() => ignore(g)}
                    />
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}
