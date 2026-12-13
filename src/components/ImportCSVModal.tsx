'use client'

import { useState, useRef, useMemo } from 'react'
import { useImportTransactions, type ImportTransactionsResult } from '@/hooks/useImportTransactions'
import { parseCSV, parseOFX, resolveCategoryNames, findSimilarTransactions, type ParsedTransaction, type ParseRowError } from '@/lib/importParsers'
import { useToast } from '@/components/Toast'
import { useSettings } from '@/hooks/useSettings'
import { useExpenseCategories, useIncomeCategories, useSavingCategories } from '@/hooks/useCategories'
import { formatCurrency, formatDate } from '@/lib/utils'
import { Modal } from '@/components/ui/Modal'
import { decodeCsvBuffer } from '@/lib/decodeCsvBuffer'
import { StatementReview } from '@/components/StatementReview'
import { AssignImportedCategories } from '@/components/AssignImportedCategories'
import { fetchExistingForImport, useImportStatement, type ImportStatementResult } from '@/hooks/useImportStatement'
import { classifyAgainstExisting, defaultIncluded, errorMessage, isSelected, parseStatementFile, type DuplicateDecision, type ReviewItem, type StatementSource } from '@/lib/import'

const TYPE_LABELS = { income: 'Entrata', expense: 'Spesa', saving: 'Risparmio' }
const TYPE_COLORS = { income: 'text-emerald-600', expense: 'text-red-600', saving: 'text-blue-600' }
// Massimo di descrizioni accettato da /api/ai/categorize per richiesta
const AI_BATCH = 100

const EXAMPLE_CSV = `data,tipo,importo,descrizione,categoria,sottocategoria,metodo,tag,note,eccezionale
2026-01-15,entrata,2500,Stipendio gennaio,Stipendio,,bonifico,,,no
2026-01-20,spesa,85.50,Spesa supermercato,Alimentari,Conad,carta,,,no
2026-01-22,risparmio,300,Fondo emergenza,Investimenti,,bonifico,,,no
2026-02-01,spesa,1200,Affitto,Casa,Affitto,bonifico,casa,,no
2026-02-10,spesa,950,Riparazione auto dopo un incidente,Trasporti,Manutenzione Auto,carta,,Preventivo carrozzeria Rossi,si`

interface Props {
  onClose: () => void
}

export function ImportCSVModal({ onClose }: Props) {
  const { data: settings } = useSettings()
  const { data: expenseCategories } = useExpenseCategories()
  const { data: incomeCategories } = useIncomeCategories()
  const { data: savingCategories } = useSavingCategories()
  const importTx = useImportTransactions()
  const { showToast } = useToast()
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [rows, setRows] = useState<ParsedTransaction[]>([])
  const [parseError, setParseError] = useState<string | null>(null)
  const [parseErrors, setParseErrors] = useState<ParseRowError[]>([])
  const [showParseErrors, setShowParseErrors] = useState(false)
  const [unmatchedCategories, setUnmatchedCategories] = useState<string[]>([])
  const [fileName, setFileName] = useState<string | null>(null)
  const [step, setStep] = useState<'upload' | 'preview' | 'review' | 'done'>('upload')
  // Estratto conto riconosciuto (Fineco, Revolut): flusso con revisione doppioni
  const importStatement = useImportStatement()
  const [statement, setStatement] = useState<{ source: StatementSource; warnings: string[]; errors: { location: string; reason: string }[] } | null>(null)
  const [reviewItems, setReviewItems] = useState<ReviewItem[]>([])
  const [included, setIncluded] = useState<Set<string>>(new Set())
  const [isAnalyzing, setIsAnalyzing] = useState(false)
  const [statementResult, setStatementResult] = useState<ImportStatementResult | null>(null)
  const [importResult, setImportResult] = useState<ImportTransactionsResult | null>(null)
  const [isCategorizingAI, setIsCategorizingAI] = useState(false)

  const currency = settings?.currency || 'EUR'
  const fmt = (n: number) => formatCurrency(n, currency)


  const similarMatches = useMemo(() => findSimilarTransactions(rows), [rows])

  async function handleFile(file: File) {
    setParseError(null)
    setParseErrors([])
    setShowParseErrors(false)
    setUnmatchedCategories([])
    setFileName(file.name)
    const isOFX = /\.(ofx|qfx|qif)$/i.test(file.name)

    if (!isOFX) {
      setIsAnalyzing(true)
      try {
        const bytes = new Uint8Array(await file.arrayBuffer())
        const parsed = parseStatementFile(file.name, bytes, { baseCurrency: currency })
        if (parsed) {
          if (parsed.candidates.length === 0) {
            setParseError(parsed.errors[0]?.reason ?? 'Nessun movimento trovato nel file')
            return
          }
          const existing = await fetchExistingForImport(parsed.candidates)
          const items = classifyAgainstExisting(parsed.candidates, existing)
          setStatement({ source: parsed.source, warnings: parsed.warnings, errors: parsed.errors })
          setReviewItems(items)
          setIncluded(defaultIncluded(items))
          setStep('review')
          return
        }
      } catch (err) {
        setParseError(err instanceof Error ? err.message : 'Errore nella lettura del file')
        return
      } finally {
        setIsAnalyzing(false)
      }
    }

    const reader = new FileReader()
    reader.onload = (e) => {
      // Molte banche esportano in Windows-1252: forzare UTF-8 corrompe gli accenti
      const text = decodeCsvBuffer(e.target?.result as ArrayBuffer)
      const { transactions, errors } = isOFX ? parseOFX(text) : parseCSV(text)
      setParseErrors(errors)
      if (transactions.length === 0) {
        setParseError(
          errors.length > 0
            ? `Nessuna riga valida trovata: ${errors.length} righe scartate. Controlla i dettagli sotto.`
            : 'Nessuna riga valida trovata. Controlla il formato del file.'
        )
        return
      }
      // Risolve i nomi di categoria/sottocategoria del CSV contro le categorie
      // reali dell'utente (case-insensitive) per popolare category_id/subcategory_id.
      const { rows: resolved, unmatched } = resolveCategoryNames(transactions, {
        income: (incomeCategories ?? []).map(c => ({ id: c.id, name: c.name })),
        expense: (expenseCategories ?? []).map(c => ({
          id: c.id,
          name: c.name,
          subcategories: (c.subcategories ?? []).map(s => ({ id: s.id, name: s.name })),
        })),
        saving: (savingCategories ?? []).map(c => ({ id: c.id, name: c.name })),
      })
      setUnmatchedCategories(unmatched)
      setRows(resolved)
      setStep('preview')
    }
    reader.readAsArrayBuffer(file)
  }

  function toggleMany(ids: string[], value: boolean) {
    setIncluded(prev => {
      const next = new Set(prev)
      ids.forEach(id => (value ? next.add(id) : next.delete(id)))
      return next
    })
  }

  function setDecision(externalId: string, decision: DuplicateDecision) {
    setReviewItems(prev => prev.map(i => (i.external_id === externalId ? { ...i, decision } : i)))
  }

  const statementSelected = useMemo(() => reviewItems.filter(i => isSelected(i, included)).length, [reviewItems, included])

  async function handleImportStatement() {
    try {
      const result = await importStatement.mutateAsync({ items: reviewItems, included })
      setStatementResult(result)
      showToast(`${result.inserted + result.replaced} movimenti importati`, 'success')
      setStep('done')
    } catch (err) {
      showToast(errorMessage(err, 'Errore durante l\'importazione'), 'error')
    }
  }

  function resetStatement() {
    setStep('upload')
    setStatement(null)
    setReviewItems([])
    setIncluded(new Set())
    setFileName(null)
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault()
    const file = e.dataTransfer.files[0]
    if (file) handleFile(file)
  }

  function removeRow(index: number) {
    setRows(r => r.filter((_, i) => i !== index))
  }

  async function handleImport() {
    if (rows.length === 0) return
    try {
      const result = await importTx.mutateAsync(rows)
      setImportResult(result)
      if (result.skipped > 0) {
        showToast(`${result.inserted} importate, ${result.skipped} duplicate saltate`, 'info')
      } else {
        showToast(`${result.inserted} transazioni importate`, 'success')
      }
      setStep('done')
    } catch (err) {
      showToast(errorMessage(err, 'Errore durante l\'importazione'), 'error')
    }
  }

  // AI auto-categorization
  async function handleAICategorize() {
    const allCategories = [
      ...(expenseCategories ?? []).map(c => ({ id: c.id, name: c.name })),
      ...(incomeCategories ?? []).map(c => ({ id: c.id, name: c.name })),
    ]
    if (!allCategories.length) {
      showToast('Nessuna categoria disponibile', 'error')
      return
    }

    // Righe con descrizione e senza categoria. I risparmi restano fuori: l'AI
    // conosce solo le categorie di spesa ed entrata.
    const needsCategory = (r: ParsedTransaction) => !!r.description && r.category_id === undefined && r.type !== 'saving'
    // Ogni descrizione una volta sola: le ripetizioni non consumano il limite per richiesta
    const descriptions = [...new Set(rows.filter(needsCategory).map(r => r.description))]
    if (!descriptions.length) {
      showToast('Tutte le righe hanno già una categoria', 'info')
      return
    }

    setIsCategorizingAI(true)
    const found = new Map<string, { category_id: string; category_name: string }>()
    let failure: string | null = null
    try {
      for (let i = 0; i < descriptions.length && !failure; i += AI_BATCH) {
        const batch = descriptions.slice(i, i + AI_BATCH)
        const res = await fetch('/api/ai/categorize', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ descriptions: batch, categories: allCategories }),
        })
        const data = await res.json()
        if (!res.ok) {
          failure = data.error || 'Errore AI'
          break
        }
        // Le risposte sono nello stesso ordine delle descrizioni inviate: si
        // ricollegano per posizione, perché il server tronca i testi lunghi.
        // NONE (category_id null) non si applica: la spesa finirà in "Non categorizzato".
        ;(data.suggestions ?? []).forEach((s: { category_id: string | null; category_name: string }, j: number) => {
          if (s.category_id && batch[j] !== undefined) found.set(batch[j], { category_id: s.category_id, category_name: s.category_name })
        })
      }
    } catch {
      failure = 'Errore connessione AI'
    } finally {
      setIsCategorizingAI(false)
    }

    if (found.size > 0) {
      setRows(prev => prev.map(r => (needsCategory(r) && found.has(r.description) ? { ...r, ...found.get(r.description)! } : r)))
    }
    if (failure) {
      showToast(found.size > 0 ? `${failure}: categorie applicate solo in parte` : failure, 'error')
    } else {
      showToast(found.size > 0 ? `Categoria suggerita per ${found.size} descrizioni su ${descriptions.length}` : 'Nessuna categoria adatta trovata', found.size > 0 ? 'success' : 'info')
    }
  }

  function downloadExample() {
    const blob = new Blob([EXAMPLE_CSV], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'smartbudget-esempio.csv'
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <Modal open onClose={onClose} labelledBy="import-modal-title" size="2xl" dismissOnBackdrop={false} className="flex flex-col">

      {/* Header */}
      <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-100 dark:border-zinc-700 flex-shrink-0">
        <div>
          <h2 id="import-modal-title" className="text-lg font-semibold text-zinc-900 dark:text-white">Importa transazioni</h2>
          {step === 'preview' && (
            <p className="text-xs text-zinc-500 dark:text-zinc-400">{fileName} — {rows.length} righe trovate</p>
          )}
          {step === 'review' && (
            <p className="text-xs text-zinc-500 dark:text-zinc-400">{fileName} — {reviewItems.length} movimenti</p>
          )}
        </div>
        <button onClick={onClose} aria-label="Chiudi" className="text-zinc-500 dark:text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200">✕</button>
      </div>

      <div className="flex-1 overflow-y-auto">

        {/* Step: Upload */}
        {step === 'upload' && (
          <div className="p-6 space-y-4">
            {/* Drop zone */}
            <div
              role="button"
              tabIndex={0}
              aria-label="Seleziona un file da importare"
              onDragOver={e => e.preventDefault()}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInputRef.current?.click() } }}
              className="border-2 border-dashed border-zinc-300 dark:border-zinc-600 rounded-xl p-10 text-center cursor-pointer hover:border-emerald-400 hover:bg-emerald-50/50 dark:hover:bg-emerald-900/10 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
            >
              <div className="text-4xl mb-3">{isAnalyzing ? '⏳' : '📂'}</div>
              <p className="font-medium text-zinc-700 dark:text-zinc-300">{isAnalyzing ? 'Analisi del file e controllo doppioni...' : 'Trascina qui il file'}</p>
              <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">Estratto Fineco (.xlsx) o Revolut (.csv), CSV, OFX / QFX — oppure clicca per selezionare</p>
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.txt,.ofx,.qfx,.qif,.xlsx"
                className="hidden"
                onChange={e => { const f = e.target.files?.[0]; if (f) handleFile(f) }}
              />
            </div>

            {parseError && (
              <div className="px-4 py-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg text-sm text-red-700 dark:text-red-400 space-y-2">
                <p>{parseError}</p>
                {parseErrors.length > 0 && (
                  <ul className="text-xs space-y-1 max-h-48 overflow-y-auto border-t border-red-200 dark:border-red-800 pt-2">
                    {parseErrors.map((e, i) => (
                      <li key={i}>
                        <span className="font-semibold">{e.location}</span>: {e.reason}
                        {e.raw ? <span className="text-red-500 dark:text-red-500/80"> — &quot;{e.raw}&quot;</span> : null}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {/* Format guide */}
            <div className="bg-zinc-50 dark:bg-zinc-700/40 rounded-xl p-4 space-y-3">
              <p className="text-xs font-semibold text-zinc-600 dark:text-zinc-300 uppercase tracking-wide">Formati supportati</p>
              <div className="space-y-2">
                <div>
                  <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300">Estratti conto Fineco e Revolut</p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Fineco: export movimenti in .xlsx. Revolut: estratto conto in .csv, caricato così come lo scarichi (non salvarlo da Excel).
                    Prima dell&apos;import vedi doppioni, giroconti e addebiti carta scartati, e decidi tu cosa tenere.
                  </p>
                </div>
                <div>
                  <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">CSV (separatore , o ;)</p>
                  <div className="grid grid-cols-2 gap-1 text-xs">
                    {[
                      ['data / date', 'YYYY-MM-DD o DD/MM/YYYY'],
                      ['tipo / type', 'entrata · spesa · risparmio; se manca decide il segno'],
                      ['importo / amount', 'numero (con ; la virgola è il decimale)'],
                      ['descrizione', 'opzionale'],
                      ['categoria', 'opzionale — nome esatto di una tua categoria'],
                      ['sottocategoria', 'opzionale — solo per le spese'],
                      ['metodo', 'opzionale'],
                      ['tag', 'opzionale — più tag separati da |'],
                      ['note', 'opzionale'],
                      ['eccezionale', 'opzionale — si/no'],
                    ].map(([col, val]) => (
                      <div key={col} className="contents">
                        <span className="font-mono text-emerald-600 dark:text-emerald-400">{col}</span>
                        <span className="text-zinc-500 dark:text-zinc-400">{val}</span>
                      </div>
                    ))}
                  </div>
                  <button onClick={downloadExample} className="text-xs text-emerald-600 dark:text-emerald-400 underline mt-1">
                    Scarica file di esempio
                  </button>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-2">
                    Il nome in <span className="font-mono">categoria</span>/<span className="font-mono">sottocategoria</span> deve
                    corrispondere esattamente (senza maiuscole) a una categoria già creata su SmartBudget: le righe non riconosciute
                    restano senza categoria e puoi assegnarla dopo con &quot;Categorizza con AI&quot; o modificandole manualmente.
                  </p>
                </div>
                <div>
                  <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300">OFX / QFX</p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">Formato bancario standard — esportato direttamente dalla tua banca</p>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Step: Preview */}
        {step === 'preview' && (
          <div className="p-6 space-y-4">
            {/* AI categorize button */}
            <div className="flex items-center justify-between">
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Rivedi le transazioni prima di importare. Puoi rimuovere le righe indesiderate.
              </p>
              <button
                onClick={handleAICategorize}
                disabled={isCategorizingAI}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-violet-50 dark:bg-violet-900/20 text-violet-700 dark:text-violet-400 border border-violet-200 dark:border-violet-800 hover:bg-violet-100 dark:hover:bg-violet-900/30 disabled:opacity-50 transition-colors"
              >
                {isCategorizingAI ? (
                  <><span className="animate-spin">⟳</span> Categorizzando...</>
                ) : (
                  <>✨ Categorizza con AI</>
                )}
              </button>
            </div>

            {parseErrors.length > 0 && (
              <div className="px-4 py-3 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-lg text-sm text-amber-700 dark:text-amber-400">
                <button
                  onClick={() => setShowParseErrors(s => !s)}
                  className="flex items-center justify-between w-full font-medium text-left"
                >
                  <span>⚠️ {parseErrors.length} righe scartate durante la lettura del file</span>
                  <span>{showParseErrors ? '▲' : '▼'}</span>
                </button>
                {showParseErrors && (
                  <ul className="mt-2 space-y-1 text-xs max-h-40 overflow-y-auto border-t border-amber-200 dark:border-amber-800 pt-2">
                    {parseErrors.map((e, i) => (
                      <li key={i}>
                        <span className="font-semibold">{e.location}</span>: {e.reason}
                        {e.raw ? <span className="text-amber-600/80 dark:text-amber-500/80"> — &quot;{e.raw}&quot;</span> : null}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {unmatchedCategories.length > 0 && (
              <div className="px-4 py-3 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-lg text-xs text-amber-700 dark:text-amber-400">
                ⚠️ Categorie nel file non riconosciute: <span className="font-medium">{unmatchedCategories.join(', ')}</span>.
                Le righe corrispondenti resteranno senza categoria — puoi usare &quot;Categorizza con AI&quot; qui sotto o assegnarla dopo l&apos;import.
              </div>
            )}

            {similarMatches.size > 0 && (
              <div className="px-4 py-3 bg-orange-50 dark:bg-orange-900/20 border border-orange-200 dark:border-orange-800 rounded-lg text-xs text-orange-700 dark:text-orange-400">
                🔁 {similarMatches.size} transazioni hanno un importo uguale o molto simile (differenza &lt;5%) ad un&apos;altra riga nello stesso giorno del mese — evidenziate in tabella, verifica che non siano doppioni.
              </div>
            )}

            <div className="overflow-x-auto rounded-lg border border-zinc-100 dark:border-zinc-700">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-zinc-50 dark:bg-zinc-700/40 border-b border-zinc-100 dark:border-zinc-700">
                    {['Data', 'Tipo', 'Importo', 'Descrizione', 'Categoria', ''].map(h => (
                      <th key={h} className="px-3 py-2.5 text-left text-xs font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wide">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-50 dark:divide-zinc-700/50">
                  {rows.map((row, i) => {
                    const matches = similarMatches.get(i)
                    return (
                      <tr
                        key={i}
                        className={matches
                          ? 'bg-orange-50/60 dark:bg-orange-900/10 hover:bg-orange-50 dark:hover:bg-orange-900/20'
                          : 'hover:bg-zinc-50 dark:hover:bg-zinc-700/30'}
                      >
                        <td className="px-3 py-2 text-zinc-700 dark:text-zinc-300 whitespace-nowrap">{row.date}</td>
                        <td className={`px-3 py-2 font-medium whitespace-nowrap ${TYPE_COLORS[row.type]}`}>
                          {TYPE_LABELS[row.type]}
                          {row.is_exceptional && (
                            <span className="ml-1" title="Movimento eccezionale — escluso da medie e trend">⚡</span>
                          )}
                        </td>
                        <td className="px-3 py-2 font-medium text-zinc-800 dark:text-zinc-200 whitespace-nowrap">
                          {fmt(row.amount)}
                          {matches && (
                            <span
                              className="ml-1.5 inline-flex items-center text-orange-500 dark:text-orange-400 cursor-help align-middle"
                              title={`Possibile doppione — importo simile a: ${matches
                                .map(m => `${fmt(m.amount)} il ${formatDate(m.date)}${m.description ? ` (${m.description})` : ''}`)
                                .join('; ')}`}
                            >
                              🔁
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-zinc-600 dark:text-zinc-400 max-w-[150px] truncate">{row.description || '—'}</td>
                        <td className="px-3 py-2 max-w-[150px]">
                          {row.category_id && row.category_name ? (
                            <span
                              className="text-xs px-1.5 py-0.5 rounded bg-violet-50 dark:bg-violet-900/20 text-violet-700 dark:text-violet-400 inline-block truncate max-w-full align-middle"
                              title={row.subcategory_name ? `${row.category_name} › ${row.subcategory_name}` : row.category_name}
                            >
                              ✨ {row.subcategory_id && row.subcategory_name ? `${row.category_name} › ${row.subcategory_name}` : row.category_name}
                            </span>
                          ) : row.category_name ? (
                            <span
                              className="text-xs px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-400 inline-block truncate max-w-full align-middle"
                              title={`"${row.category_name}" non corrisponde a nessuna categoria — resterà senza categoria`}
                            >
                              ⚠️ {row.category_name}
                            </span>
                          ) : (
                            <span className="text-xs text-zinc-500 dark:text-zinc-400">—</span>
                          )}
                        </td>
                        <td className="px-3 py-2">
                          <button onClick={() => removeRow(i)} aria-label={`Rimuovi la riga del ${row.date}`} className="text-zinc-300 hover:text-red-500 dark:text-zinc-600 dark:hover:text-red-400 transition-colors">✕</button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            {rows.length === 0 && (
              <p className="text-center text-sm text-zinc-500 dark:text-zinc-400 py-4">
                Tutte le righe sono state rimosse.{' '}
                <button onClick={() => setStep('upload')} className="text-emerald-600 dark:text-emerald-400 underline">Carica un altro file</button>
              </p>
            )}
          </div>
        )}

        {/* Step: Review estratto conto */}
        {step === 'review' && statement && (
          <StatementReview
            source={statement.source}
            items={reviewItems}
            included={included}
            warnings={statement.warnings}
            errors={statement.errors}
            currency={currency}
            onToggle={(id, v) => toggleMany([id], v)}
            onToggleMany={toggleMany}
            onDecision={setDecision}
          />
        )}

        {/* Step: Done */}
        {step === 'done' && (
          <div className="p-6 sm:p-12 text-center">
            <div className="text-5xl mb-4">✅</div>
            <h3 className="text-lg font-semibold text-zinc-800 dark:text-zinc-200 mb-1">Importazione completata</h3>
            {statementResult && (
              <div className="text-sm text-zinc-500 dark:text-zinc-400 space-y-1 mt-2">
                <p>{statementResult.inserted} movimenti importati</p>
                {statementResult.replaced > 0 && <p>{statementResult.replaced} transazioni esistenti aggiornate</p>}
                {statementResult.alreadyPresent > 0 && (
                  <p className="text-amber-600 dark:text-amber-400">{statementResult.alreadyPresent} già presenti, saltati</p>
                )}
              </div>
            )}
            {(statementResult ?? importResult)?.uncategorized.length ? (
              <div className="mt-6">
                <AssignImportedCategories items={(statementResult ?? importResult)!.uncategorized} currency={currency} />
              </div>
            ) : null}
            {importResult && (
              <div className="text-sm text-zinc-500 dark:text-zinc-400 space-y-1 mt-2">
                <p>{importResult.inserted} transazioni importate</p>
                {importResult.skipped > 0 && (
                  <p className="text-amber-600 dark:text-amber-400">{importResult.skipped} duplicate saltate (stesso giorno, importo e descrizione, o rate PayPal già registrate)</p>
                )}
              </div>
            )}
          </div>
        )}

      </div>

      {/* Footer */}
      <div className="flex items-center justify-between px-6 py-4 border-t border-zinc-100 dark:border-zinc-700 flex-shrink-0">
        {step === 'upload' && (
          <button onClick={onClose} className="px-4 py-2 text-sm text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white transition-colors">
            Annulla
          </button>
        )}
        {step === 'preview' && (
          <>
            <button onClick={() => { setStep('upload'); setRows([]); setFileName(null) }} className="px-4 py-2 text-sm text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white transition-colors">
              ← Indietro
            </button>
            <button
              onClick={handleImport}
              disabled={rows.length === 0 || importTx.isPending}
              className="px-5 py-2 bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white rounded-lg text-sm font-medium transition-colors"
            >
              {importTx.isPending ? 'Importazione...' : `Importa ${rows.length} transazioni`}
            </button>
          </>
        )}
        {step === 'review' && (
          <>
            <button onClick={resetStatement} className="px-4 py-2 text-sm text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white transition-colors">
              ← Indietro
            </button>
            <button
              onClick={handleImportStatement}
              disabled={statementSelected === 0 || importStatement.isPending}
              className="px-5 py-2 bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white rounded-lg text-sm font-medium transition-colors"
            >
              {importStatement.isPending ? 'Importazione...' : `Importa ${statementSelected} movimenti`}
            </button>
          </>
        )}
        {step === 'done' && (
          <div className="w-full flex justify-center">
            <button onClick={onClose} className="px-5 py-2 bg-emerald-500 hover:bg-emerald-600 text-white rounded-lg text-sm font-medium transition-colors">
              Chiudi
            </button>
          </div>
        )}
      </div>

    </Modal>
  )
}
