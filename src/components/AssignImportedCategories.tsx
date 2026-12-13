'use client'

import { useMemo, useState } from 'react'
import { useExpenseCategories, useIncomeCategories, useSavingCategories } from '@/hooks/useCategories'
import { useAssignImportedCategory } from '@/hooks/useImportStatement'
import { useToast } from '@/components/Toast'
import { formatCurrency } from '@/lib/utils'
import { UNCATEGORIZED_NAME, errorMessage, groupUncategorized, type TxType, type UncategorizedTx } from '@/lib/import'

// Massimo di descrizioni accettato da /api/ai/categorize per richiesta
const AI_BATCH = 100
const TYPE_LABELS: Record<TxType, string> = { income: 'Entrata', expense: 'Spesa', saving: 'Risparmio' }
const TYPE_COLORS: Record<TxType, string> = { income: 'text-emerald-600', expense: 'text-red-600', saving: 'text-blue-600' }

interface Props {
  items: UncategorizedTx[]
  currency: string
}

/**
 * Dopo l'import di un estratto: i movimenti finiti in "Non categorizzato",
 * raggruppati per descrizione, con una categoria da scegliere per gruppo.
 */
export function AssignImportedCategories({ items, currency }: Props) {
  const { data: expenseCategories } = useExpenseCategories()
  const { data: incomeCategories } = useIncomeCategories()
  const { data: savingCategories } = useSavingCategories()
  const assign = useAssignImportedCategory()
  const { showToast } = useToast()

  const groups = useMemo(() => groupUncategorized(items), [items])
  const [choice, setChoice] = useState<Record<string, string>>({})
  const [saved, setSaved] = useState<Set<string>>(new Set())
  const [savingKey, setSavingKey] = useState<string | null>(null)
  const [isSuggesting, setIsSuggesting] = useState(false)

  const options = useMemo(() => {
    const real = (list: { id: string; name: string }[] | undefined) =>
      (list ?? []).filter(c => c.name.trim().toLowerCase() !== UNCATEGORIZED_NAME.toLowerCase()).map(c => ({ id: c.id, name: c.name }))
    return { income: real(incomeCategories), expense: real(expenseCategories), saving: real(savingCategories) } as Record<TxType, { id: string; name: string }[]>
  }, [incomeCategories, expenseCategories, savingCategories])

  const pending = groups.filter(g => !saved.has(g.key))
  const fmt = (n: number) => formatCurrency(n, currency)

  async function save(key: string) {
    const group = groups.find(g => g.key === key)
    const categoryId = choice[key]
    if (!group || !categoryId) return
    setSavingKey(key)
    try {
      await assign.mutateAsync({ ids: group.ids, categoryId })
      setSaved(prev => new Set(prev).add(key))
    } catch (err) {
      showToast(errorMessage(err, 'Errore nel salvataggio della categoria'), 'error')
    } finally {
      setSavingKey(null)
    }
  }

  async function saveAll() {
    for (const g of pending) {
      if (choice[g.key]) await save(g.key)
    }
  }

  // Suggerimenti AI: solo spese ed entrate (l'AI non conosce i risparmi).
  // Precompilano il menu, il salvataggio resta all'utente.
  async function suggest() {
    const targets = pending.filter(g => g.type !== 'saving' && !choice[g.key] && g.description !== '(senza descrizione)')
    if (targets.length === 0) {
      showToast('Nessun gruppo da suggerire', 'info')
      return
    }
    const categories = [...options.expense, ...options.income]
    if (categories.length === 0) {
      showToast('Nessuna categoria disponibile', 'error')
      return
    }
    setIsSuggesting(true)
    const found: Record<string, string> = {}
    let failure: string | null = null
    try {
      for (let i = 0; i < targets.length && !failure; i += AI_BATCH) {
        const batch = targets.slice(i, i + AI_BATCH)
        const res = await fetch('/api/ai/categorize', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ descriptions: batch.map(g => g.description), categories }),
        })
        const data = await res.json()
        if (!res.ok) { failure = data.error || 'Errore AI'; break }
        // Risposte nello stesso ordine delle descrizioni inviate; vale solo
        // una categoria del tipo giusto (entrata per entrate, spesa per spese).
        ;(data.suggestions ?? []).forEach((s: { category_id: string | null }, j: number) => {
          const g = batch[j]
          if (g && s.category_id && options[g.type].some(c => c.id === s.category_id)) found[g.key] = s.category_id
        })
      }
    } catch {
      failure = 'Errore connessione AI'
    } finally {
      setIsSuggesting(false)
    }
    const n = Object.keys(found).length
    if (n > 0) setChoice(prev => ({ ...found, ...prev }))
    if (failure) showToast(n > 0 ? `${failure}: suggerimenti parziali` : failure, 'error')
    else showToast(n > 0 ? `Suggerita una categoria per ${n} gruppi su ${targets.length}: controlla e salva` : 'Nessuna categoria adatta trovata', n > 0 ? 'success' : 'info')
  }

  if (groups.length === 0) return null

  if (pending.length === 0) {
    return (
      <div className="px-4 py-3 rounded-lg bg-emerald-50 dark:bg-emerald-900/20 text-sm text-emerald-700 dark:text-emerald-400">
        Tutte le categorie sono state assegnate.
      </div>
    )
  }

  const pendingTx = pending.reduce((n, g) => n + g.ids.length, 0)
  const ready = pending.filter(g => choice[g.key]).length

  return (
    <section className="text-left space-y-3" aria-labelledby="assign-categories-title">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h4 id="assign-categories-title" className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">Assegna categorie</h4>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            {pendingTx} movimenti in &quot;{UNCATEGORIZED_NAME}&quot;, in {pending.length} gruppi. Puoi farlo anche dopo da Transazioni, filtro &quot;{UNCATEGORIZED_NAME}&quot;.
          </p>
        </div>
        <button
          onClick={suggest}
          disabled={isSuggesting}
          className="px-3 py-1.5 text-xs font-medium rounded-lg bg-violet-50 dark:bg-violet-900/20 text-violet-700 dark:text-violet-400 border border-violet-200 dark:border-violet-800 hover:bg-violet-100 dark:hover:bg-violet-900/30 disabled:opacity-50 transition-colors"
        >
          {isSuggesting ? 'Suggerisco...' : '✨ Suggerisci con AI'}
        </button>
      </div>

      <ul className="divide-y divide-zinc-100 dark:divide-zinc-700 rounded-lg border border-zinc-100 dark:border-zinc-700 max-h-[50vh] overflow-y-auto">
        {pending.map(g => (
          <li key={g.key} className="p-3 flex flex-col sm:flex-row sm:items-center gap-2">
            <div className="min-w-0 flex-1">
              <p className="text-sm text-zinc-800 dark:text-zinc-200 truncate" title={g.description}>{g.description}</p>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                <span className={`font-medium ${TYPE_COLORS[g.type]}`}>{TYPE_LABELS[g.type]}</span> · {g.ids.length} {g.ids.length === 1 ? 'movimento' : 'movimenti'} · {fmt(g.total)}
              </p>
            </div>
            <div className="flex items-center gap-2 min-w-0">
              <select
                value={choice[g.key] ?? ''}
                onChange={e => setChoice(prev => ({ ...prev, [g.key]: e.target.value }))}
                aria-label={`Categoria per ${g.description}`}
                className="min-w-0 flex-1 sm:w-44 px-2 py-1.5 text-base sm:text-sm rounded-lg border border-zinc-200 dark:border-zinc-600 bg-white dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200"
              >
                <option value="">Scegli categoria</option>
                {options[g.type].map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <button
                onClick={() => save(g.key)}
                disabled={!choice[g.key] || savingKey !== null}
                className="px-3 py-1.5 text-xs font-medium rounded-lg bg-emerald-500 hover:bg-emerald-600 disabled:opacity-40 text-white transition-colors"
              >
                {savingKey === g.key ? '...' : 'Salva'}
              </button>
            </div>
          </li>
        ))}
      </ul>

      {ready > 1 && (
        <button
          onClick={saveAll}
          disabled={savingKey !== null}
          className="w-full px-3 py-2 text-sm font-medium rounded-lg border border-emerald-500 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 disabled:opacity-50 transition-colors"
        >
          Salva tutte le scelte ({ready})
        </button>
      )}
    </section>
  )
}
