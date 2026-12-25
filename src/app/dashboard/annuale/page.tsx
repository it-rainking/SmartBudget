'use client'

import { useState } from 'react'
import { CreditCard, ChevronLeft, ChevronRight, TrendingUp, TrendingDown, PiggyBank, Wallet, Trophy, AlertTriangle, ArrowUpCircle, ArrowDownCircle } from 'lucide-react'
import { Line, Bar } from '@/components/charts/LazyCharts'
import { DashboardLayout } from '@/components/DashboardLayout'
import { LoadError } from '@/components/ui'
import { useAnnualData } from '@/hooks/useAnnualData'
import { useSettings } from '@/hooks/useSettings'
import { hasMovements, type AnnualMode, type AnnualMonth, type Totals } from '@/lib/finance/annual'
import { describeChange } from '@/lib/finance/monthly'
import { formatCurrency, formatMonth } from '@/lib/utils'

export default function DashboardAnnualePage() {
  const currentYear = new Date().getFullYear()
  const [year, setYear] = useState(currentYear)
  // I grafici e i confronti mostrano di default l'andamento ordinario:
  // i movimenti marcati come eccezionali distorcono la lettura del trend.
  const [excludeExceptional, setExcludeExceptional] = useState(true)
  const yearQuery = useAnnualData(year)
  const { data, isLoading } = yearQuery
  const prevQuery = useAnnualData(year - 1)
  const { data: prevData } = prevQuery
  // Senza dati (errore o offline) si mostra un avviso, mai una pagina di zeri
  const failed = !isLoading && !data
  const incomplete = yearQuery.isError || prevQuery.isError || (!prevQuery.isLoading && !prevData)
  const { data: settings } = useSettings()

  const currency = settings?.currency || 'EUR'
  const fmt = (n: number) => formatCurrency(n, currency)
  const labels = data?.months.map(m => m.label) ?? []

  // Grafici, mesi notevoli e confronto seguono la modalità scelta
  const mode: AnnualMode = excludeExceptional ? 'ordinary' : 'real'
  const highlights = data?.highlights[mode]
  const hasExceptional = !!data?.hasExceptional || !!prevData?.hasExceptional
  const hasDebts = (data?.totals.real.debts ?? 0) > 0

  // Mesi futuri senza movimenti: nessun punto, non una linea che crolla a zero
  const series = (field: keyof Totals) => data?.months.map((m) =>
    m.period === 'future' && !hasMovements(m[mode]) ? null : m[mode][field]) ?? []

  // Line chart: Entrate, Spese, Risparmi trend
  const lineData = {
    labels,
    datasets: [
      {
        label: 'Entrate',
        data: series('income'),
        borderColor: '#10b981',
        backgroundColor: '#10b98120',
        tension: 0.4,
        fill: false,
        pointRadius: 3,
        pointHoverRadius: 6,
      },
      {
        label: 'Spese',
        data: series('expenses'),
        borderColor: '#ef4444',
        backgroundColor: '#ef444420',
        tension: 0.4,
        fill: false,
        pointRadius: 3,
        pointHoverRadius: 6,
      },
      {
        label: 'Risparmi',
        data: series('savings'),
        borderColor: '#3b82f6',
        backgroundColor: '#3b82f620',
        tension: 0.4,
        fill: false,
        pointRadius: 3,
        pointHoverRadius: 6,
      },
      ...(hasDebts ? [{
        label: 'Debiti',
        data: series('debts'),
        borderColor: '#f59e0b',
        backgroundColor: '#f59e0b20',
        tension: 0.4,
        fill: false,
        pointRadius: 3,
        pointHoverRadius: 6,
      }] : []),
    ],
  }

  // Bar chart: Saldo netto mensile
  const balanceData = {
    labels,
    datasets: [{
      label: 'Saldo netto',
      data: series('balance'),
      backgroundColor: data?.months.map(m =>
        m[mode].balance >= 0 ? '#10b98166' : '#ef444466'
      ) ?? [],
      borderColor: data?.months.map(m =>
        m[mode].balance >= 0 ? '#10b981' : '#ef4444'
      ) ?? [],
      borderWidth: 2,
      borderRadius: 6,
    }],
  }

  const chartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { position: 'top' as const, labels: { boxWidth: 12, padding: 16, font: { size: 12 } } },
      tooltip: { callbacks: { label: (ctx: { dataset: { label?: string }; parsed: { y: number | null } }) => ` ${ctx.dataset.label}: ${fmt(ctx.parsed.y ?? 0)}` } },
    },
    scales: {
      x: { grid: { display: false }, ticks: { font: { size: 11 } } },
      y: {
        grid: { color: 'rgba(0,0,0,0.04)' },
        ticks: { font: { size: 10 }, callback: (v: string | number) => fmt(Number(v)).replace(/\s/g, '') },
      },
    },
  }

  const hasData = !!data && hasMovements(data.totals.real)

  // Anno in corso: entrambi gli anni si fermano allo stesso giorno, altrimenti
  // si confronterebbero pochi mesi con dodici.
  const isCurrentYear = year === currentYear
  const comparison = data && prevData && {
    current: (isCurrentYear ? data.toDate : data.totals)[mode],
    previous: (isCurrentYear ? prevData.toDate : prevData.totals)[mode],
  }

  return (
    <DashboardLayout>
      <div className="space-y-6">

        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-zinc-900 dark:text-white">Dashboard Annuale</h1>
            <p className="text-zinc-600 dark:text-zinc-400">Panoramica dell&apos;anno {year}</p>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={() => setYear(y => y - 1)} aria-label="Anno precedente" className="p-1.5 rounded-lg border border-zinc-300 dark:border-zinc-600 text-zinc-600 dark:text-zinc-400 hover:border-emerald-500 hover:text-emerald-600 transition-colors"><ChevronLeft size={16} /></button>
            <span className="px-4 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-600 text-sm font-semibold text-zinc-800 dark:text-zinc-200 min-w-[70px] text-center">{year}</span>
            <button onClick={() => setYear(y => y + 1)} disabled={year >= currentYear} aria-label="Anno successivo" className="p-1.5 rounded-lg border border-zinc-300 dark:border-zinc-600 text-zinc-600 dark:text-zinc-400 hover:border-emerald-500 hover:text-emerald-600 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"><ChevronRight size={16} /></button>
          </div>
        </div>

        {(failed || incomplete) && (
          <LoadError
            title={failed ? `Non riesco a caricare i dati del ${year}` : 'Alcuni dati potrebbero essere incompleti o non aggiornati'}
            description={failed
              ? 'I tuoi movimenti non sono stati modificati. Controlla la connessione e riprova.'
              : 'Una parte delle informazioni non si è caricata.'}
            onRetry={() => { if (failed || yearQuery.isError) yearQuery.refetch(); if (!prevData || prevQuery.isError) prevQuery.refetch() }}
          />
        )}

        {!failed && <>
        {/* Annual KPI cards */}
        <div className={`grid grid-cols-2 gap-4 ${hasDebts ? 'lg:grid-cols-5' : 'lg:grid-cols-4'}`}>
          {([
            { label: 'Entrate totali',  field: 'income',   color: 'text-emerald-600', Icon: TrendingUp,   iconColor: 'text-emerald-500' },
            { label: 'Spese totali',    field: 'expenses', color: 'text-red-600',     Icon: TrendingDown, iconColor: 'text-red-500' },
            { label: 'Risparmi totali', field: 'savings',  color: 'text-blue-600',    Icon: PiggyBank,    iconColor: 'text-blue-500' },
            ...(hasDebts ? [{ label: 'Debiti totali', field: 'debts' as const, color: 'text-amber-600', Icon: CreditCard, iconColor: 'text-amber-500' }] : []),
            { label: 'Saldo netto',     field: 'balance',  color: (data?.totals.real.balance ?? 0) >= 0 ? 'text-zinc-900 dark:text-white' : 'text-red-600', Icon: Wallet, iconColor: 'text-zinc-500 dark:text-zinc-400' },
          ] as const).map((c) => ({
            ...c,
            value: data?.totals.real[c.field] ?? 0,
            exceptional: c.field === 'balance' || !data ? 0 : data.totals.real[c.field] - data.totals.ordinary[c.field],
            upcoming: c.field === 'balance' ? 0 : data?.upcoming[c.field] ?? 0,
                    })).map(card => (
            <div key={card.label} className={`${hasDebts && card.field === 'balance' ? 'col-span-2 lg:col-span-1 ' : ''}bg-white dark:bg-zinc-800 rounded-xl p-5 shadow-sm border border-zinc-100 dark:border-zinc-700`}>
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400 uppercase tracking-wide leading-tight">{card.label}</span>
                <card.Icon size={16} className={card.iconColor} />
              </div>
              {isLoading
                ? <div className="h-7 w-24 bg-zinc-200 dark:bg-zinc-700 rounded animate-pulse" />
                : <p className={`text-xl font-bold ${card.color}`}>{fmt(card.value)}</p>
              }
              {!isLoading && card.exceptional >= 0.005 && (
                <p className="text-xs text-amber-600 dark:text-amber-400 mt-1">
                  ⚡ di cui {fmt(card.exceptional)} eccezionali
                </p>
              )}
              {!isLoading && card.upcoming > 0 && (
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
                  di cui {fmt(card.upcoming)} con data futura
                </p>
              )}
            </div>
          ))}
        </div>

        {/* Modalità trend: reale vs condizioni normali */}
        {!isLoading && hasExceptional && (
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-amber-50 dark:bg-amber-900/10 border border-amber-200 dark:border-amber-900/30 rounded-xl px-5 py-3">
            <div>
              <p className="text-sm font-medium text-amber-800 dark:text-amber-300">
                Movimenti eccezionali {excludeExceptional ? 'esclusi' : 'inclusi'} da grafici e confronti
              </p>
              <p className="text-xs text-amber-700/80 dark:text-amber-400/80">
                Le card dei totali qui sopra mostrano sempre i valori reali.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setExcludeExceptional(v => !v)}
              aria-pressed={excludeExceptional}
              className="shrink-0 px-3 py-1.5 rounded-lg text-xs font-medium border border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/30 transition-colors"
            >
              {excludeExceptional ? 'Mostra valori reali' : 'Escludi eccezionali'}
            </button>
          </div>
        )}

        {/* Highlights */}
        {!isLoading && hasData && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { label: 'Mese migliore', month: highlights?.best,       Icon: Trophy,          iconColor: 'text-emerald-500', field: 'balance'  as const, empty: 'nessun mese concluso' },
              { label: 'Mese peggiore', month: highlights?.worst,      Icon: AlertTriangle,   iconColor: 'text-amber-500',   field: 'balance'  as const, empty: 'servono due mesi conclusi' },
              { label: 'Picco entrate', month: highlights?.topIncome,  Icon: ArrowUpCircle,   iconColor: 'text-emerald-500', field: 'income'   as const, empty: 'nessuna entrata' },
              { label: 'Picco spese',   month: highlights?.topExpense, Icon: ArrowDownCircle, iconColor: 'text-red-500',     field: 'expenses' as const, empty: 'nessuna spesa' },
            ].map(item => (
              <div key={item.label} className="bg-white dark:bg-zinc-800 rounded-xl p-4 shadow-sm border border-zinc-100 dark:border-zinc-700">
                <div className="flex items-center gap-2 mb-2">
                  <item.Icon size={14} className={item.iconColor} />
                  <span className="text-xs text-zinc-500 dark:text-zinc-400">{item.label}</span>
                </div>
                {item.month ? (
                  <>
                    <p className="text-sm font-bold text-zinc-800 dark:text-zinc-200">{item.month.label}</p>
                    <p className={`text-base font-bold ${item.field === 'expenses' || item.month[mode][item.field] < 0 ? 'text-red-600' : 'text-emerald-600'}`}>
                      {fmt(item.month[mode][item.field])}
                    </p>
                  </>
                ) : (
                  <>
                    <p className="text-sm font-bold text-zinc-800 dark:text-zinc-200">—</p>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">{item.empty}</p>
                  </>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Line chart */}
        {!isLoading && hasData && (
          <div className="bg-white dark:bg-zinc-800 rounded-xl p-6 shadow-sm border border-zinc-100 dark:border-zinc-700">
            <h3 className="text-sm font-semibold text-zinc-700 dark:text-zinc-300 mb-4">
              Andamento di entrate, spese{hasDebts ? ', risparmi e debiti' : ' e risparmi'}
              {hasExceptional && (
                <span className="ml-2 font-normal text-xs text-zinc-500 dark:text-zinc-400">
                  {excludeExceptional ? '· senza movimenti eccezionali' : '· valori reali'}
                </span>
              )}
            </h3>
            <div className="h-64">
              <Line data={lineData} options={chartOptions} />
            </div>
          </div>
        )}

        {/* Balance bar chart */}
        {!isLoading && hasData && (
          <div className="bg-white dark:bg-zinc-800 rounded-xl p-6 shadow-sm border border-zinc-100 dark:border-zinc-700">
            <h3 className="text-sm font-semibold text-zinc-700 dark:text-zinc-300 mb-4">
              Saldo netto mensile
              {hasExceptional && (
                <span className="ml-2 font-normal text-xs text-zinc-500 dark:text-zinc-400">
                  {excludeExceptional ? '· senza movimenti eccezionali' : '· valori reali'}
                </span>
              )}
            </h3>
            <div className="h-48">
              <Bar data={balanceData} options={{ ...chartOptions, plugins: { ...chartOptions.plugins, legend: { display: false } } }} />
            </div>
          </div>
        )}

        {/* Monthly table */}
        {!isLoading && hasData && (
          <div className="bg-white dark:bg-zinc-800 rounded-xl shadow-sm border border-zinc-100 dark:border-zinc-700 overflow-hidden">
            <div className="px-6 py-4 border-b border-zinc-100 dark:border-zinc-700">
              <h3 className="text-sm font-semibold text-zinc-700 dark:text-zinc-300">Dettaglio mensile</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-zinc-100 dark:border-zinc-700">
                    {['Mese', 'Entrate', 'Spese', 'Risparmi', ...(hasDebts ? ['Debiti'] : []), 'Saldo'].map(h => (
                      <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wide">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-50 dark:divide-zinc-700/50">
                  {data?.months.map((m) => <MonthRow key={m.month} month={m} hasDebts={hasDebts} fmt={fmt} />)}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-zinc-200 dark:border-zinc-600 bg-zinc-50 dark:bg-zinc-700/30">
                    <td className="px-4 py-3 font-bold text-zinc-700 dark:text-zinc-300">Totale</td>
                    <td className="px-4 py-3 font-bold text-emerald-600">{fmt(data?.totals.real.income ?? 0)}</td>
                    <td className="px-4 py-3 font-bold text-red-600">{fmt(data?.totals.real.expenses ?? 0)}</td>
                    <td className="px-4 py-3 font-bold text-blue-600">{fmt(data?.totals.real.savings ?? 0)}</td>
                    {hasDebts && <td className="px-4 py-3 font-bold text-amber-600">{fmt(data?.totals.real.debts ?? 0)}</td>}
                    <td className={`px-4 py-3 font-bold ${(data?.totals.real.balance ?? 0) >= 0 ? 'text-zinc-800 dark:text-zinc-200' : 'text-red-600'}`}>
                      {fmt(data?.totals.real.balance ?? 0)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        )}

        {/* Anno precedente: confronto delta */}
        {!isLoading && hasData && comparison && prevData?.firstMonth && (() => {
          // Di default senza movimenti eccezionali, che falserebbero la variazione
          const { current, previous } = comparison
          const items = [
            { label: 'Entrate',  field: 'income' as const,   color: 'text-emerald-600', lessIsBetter: false },
            { label: 'Spese',    field: 'expenses' as const, color: 'text-red-600', lessIsBetter: true },
            { label: 'Risparmi', field: 'savings' as const,  color: 'text-blue-600', lessIsBetter: false },
            ...(current.debts > 0 || previous.debts > 0
              ? [{ label: 'Debiti', field: 'debts' as const, color: 'text-amber-600', lessIsBetter: true }] : []),
            { label: 'Saldo',    field: 'balance' as const,  color: 'text-zinc-700 dark:text-zinc-300', lessIsBetter: false },
          ].map((item) => ({ ...item, curr: current[item.field], prev: previous[item.field] }))
          const comparable = hasMovements(previous)
          const startsLate = prevData.firstMonth > 1

          return (
            <div className="bg-white dark:bg-zinc-800 rounded-xl shadow-sm border border-zinc-100 dark:border-zinc-700 overflow-hidden">
              <div className="px-6 py-4 border-b border-zinc-100 dark:border-zinc-700">
                <h3 className="text-sm font-semibold text-zinc-700 dark:text-zinc-300">
                  Confronto con {year - 1}
                  {hasExceptional && (
                    <span className="ml-2 font-normal text-xs text-zinc-500 dark:text-zinc-400">
                      {excludeExceptional ? '· senza movimenti eccezionali' : '· valori reali'}
                    </span>
                  )}
                </h3>
                {(isCurrentYear || startsLate) && (
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                    {isCurrentYear && 'Da inizio anno a oggi, contro lo stesso periodo.'}
                    {startsLate && ` I movimenti registrati nel ${year - 1} partono da ${formatMonth(prevData.firstMonth, year - 1)}: il confronto è parziale.`}
                  </p>
                )}
              </div>
              {!comparable ? (
                <p className="px-6 py-6 text-sm text-zinc-500 dark:text-zinc-400">
                  Nessun movimento da confrontare{isCurrentYear ? ` nello stesso periodo del ${year - 1}` : ''}.
                </p>
              ) : (
              <div className={`grid grid-cols-2 ${items.length > 4 ? 'sm:grid-cols-5' : 'sm:grid-cols-4'} divide-x divide-zinc-100 dark:divide-zinc-700`}>
                {items.map(item => {
                  // Percentuale, "×3,8" o differenza in valuta se la base è trascurabile
                  const text = describeChange(item.curr, item.prev, fmt, { signed: false })
                  const flat = text === '0%'
                  const up = item.curr > item.prev
                  const good = item.lessIsBetter ? !up : up
                  return (
                    <div key={item.label} className="px-5 py-4">
                      <p className="text-xs text-zinc-500 dark:text-zinc-400 mb-1">{item.label}</p>
                      <p className={`text-sm font-bold ${item.color}`}>{fmt(item.curr)}</p>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">vs {fmt(item.prev)}</p>
                      {item.prev !== 0 && (
                        <span className={`inline-block mt-1 text-xs font-semibold px-1.5 py-0.5 rounded-full ${
                          flat ? 'bg-zinc-100 text-zinc-600 dark:bg-zinc-700 dark:text-zinc-300'
                            : good ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400'
                              : 'bg-red-100 text-red-600 dark:bg-red-900/30 dark:text-red-400'
                        }`}>
                          {flat ? '=' : up ? '▲' : '▼'} {text}
                        </span>
                      )}
                    </div>
                  )
                })}
              </div>
              )}
            </div>
          )
        })()}

        {/* Empty state */}
        {!isLoading && !hasData && (
          <div className="bg-white dark:bg-zinc-800 rounded-xl p-12 shadow-sm border border-zinc-100 dark:border-zinc-700 text-center">
            <TrendingUp size={44} className="text-zinc-300 dark:text-zinc-600 mx-auto mb-4" />
            <h3 className="text-lg font-semibold text-zinc-700 dark:text-zinc-300 mb-2">Nessun dato per il {year}</h3>
            <p className="text-zinc-500 dark:text-zinc-400 text-sm">Aggiungi transazioni per vedere le statistiche annuali</p>
          </div>
        )}
        </>}

      </div>
    </DashboardLayout>
  )
}

function MonthRow({ month: m, hasDebts, fmt }: { month: AnnualMonth; hasDebts: boolean; fmt: (n: number) => string }) {
  const { income, expenses, savings, debts, balance } = m.real
  const active = hasMovements(m.real)
  const amount = (n: number) => (n > 0 ? fmt(n) : '—')
  const exceptional = income - m.ordinary.income + expenses - m.ordinary.expenses
    + savings - m.ordinary.savings + debts - m.ordinary.debts

  return (
    <tr className={`hover:bg-zinc-50 dark:hover:bg-zinc-700/30 transition-colors ${active ? '' : 'opacity-40'}`}>
      <td className="px-4 py-3 font-medium text-zinc-700 dark:text-zinc-300 whitespace-nowrap">
        {m.label}
        {exceptional >= 0.005 && (
          <span title={`Include ${fmt(exceptional)} di movimenti eccezionali`} className="ml-1.5 text-amber-500">⚡</span>
        )}
        {m.period === 'current' && <span className="ml-1.5 text-xs font-normal text-zinc-500 dark:text-zinc-400">in corso</span>}
      </td>
      <td className="px-4 py-3 text-emerald-600 font-medium">{amount(income)}</td>
      <td className="px-4 py-3 text-red-600 font-medium">{amount(expenses)}</td>
      <td className="px-4 py-3 text-blue-600 font-medium">{amount(savings)}</td>
      {hasDebts && <td className="px-4 py-3 text-amber-600 font-medium">{amount(debts)}</td>}
      <td className={`px-4 py-3 font-bold ${balance >= 0 ? 'text-zinc-800 dark:text-zinc-200' : 'text-red-600'}`}>
        {active ? fmt(balance) : '—'}
      </td>
    </tr>
  )
}
