'use client'

import { useState } from 'react'
import { ChevronLeft, ChevronRight, TrendingUp, TrendingDown, PiggyBank, Wallet, Trophy, AlertTriangle, ArrowUpCircle, ArrowDownCircle } from 'lucide-react'
import { Line, Bar } from '@/components/charts/LazyCharts'
import { DashboardLayout } from '@/components/DashboardLayout'
import { LoadError } from '@/components/ui'
import { useAnnualData, type MonthlyAnnualData } from '@/hooks/useAnnualData'
import { useSettings } from '@/hooks/useSettings'
import { describeChange } from '@/lib/finance/monthly'
import { formatCurrency } from '@/lib/utils'

// Campi numerici di un mese usati dalle card "mesi notevoli"
type NumericMonthField =
  | 'income' | 'expenses' | 'savings' | 'balance'
  | 'ordinaryIncome' | 'ordinaryExpenses' | 'ordinaryBalance'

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
  const incomplete = yearQuery.isError || prevQuery.isError
  const { data: settings } = useSettings()

  const currency = settings?.currency || 'EUR'
  const fmt = (n: number) => formatCurrency(n, currency)
  const labels = data?.months.map(m => m.label) ?? []

  // Serie e totali selezionati in base alla modalità (reale vs ordinaria)
  const seriesIncome  = (m: MonthlyAnnualData) => excludeExceptional ? m.ordinaryIncome   : m.income
  const seriesExpense = (m: MonthlyAnnualData) => excludeExceptional ? m.ordinaryExpenses : m.expenses
  const seriesSaving  = (m: MonthlyAnnualData) => excludeExceptional ? m.ordinarySavings  : m.savings
  const seriesBalance = (m: MonthlyAnnualData) => excludeExceptional ? m.ordinaryBalance  : m.balance

  const trendTotals = (excludeExceptional ? data?.ordinaryTotals : data?.totals)
  const prevTrendTotals = (excludeExceptional ? prevData?.ordinaryTotals : prevData?.totals)
  const highlights = excludeExceptional ? data?.ordinaryHighlights : data?.highlights
  const hasExceptional = !!data?.hasExceptional || !!prevData?.hasExceptional

  // Line chart: Entrate, Spese, Risparmi trend
  const lineData = {
    labels,
    datasets: [
      {
        label: 'Entrate',
        data: data?.months.map(seriesIncome) ?? [],
        borderColor: '#10b981',
        backgroundColor: '#10b98120',
        tension: 0.4,
        fill: false,
        pointRadius: 3,
        pointHoverRadius: 6,
      },
      {
        label: 'Spese',
        data: data?.months.map(seriesExpense) ?? [],
        borderColor: '#ef4444',
        backgroundColor: '#ef444420',
        tension: 0.4,
        fill: false,
        pointRadius: 3,
        pointHoverRadius: 6,
      },
      {
        label: 'Risparmi',
        data: data?.months.map(seriesSaving) ?? [],
        borderColor: '#3b82f6',
        backgroundColor: '#3b82f620',
        tension: 0.4,
        fill: false,
        pointRadius: 3,
        pointHoverRadius: 6,
      },
    ],
  }

  // Bar chart: Saldo netto mensile
  const balanceData = {
    labels,
    datasets: [{
      label: 'Saldo netto',
      data: data?.months.map(seriesBalance) ?? [],
      backgroundColor: data?.months.map(m =>
        seriesBalance(m) >= 0 ? '#10b98166' : '#ef444466'
      ) ?? [],
      borderColor: data?.months.map(m =>
        seriesBalance(m) >= 0 ? '#10b981' : '#ef4444'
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

  const hasData = (data?.totals.income ?? 0) > 0 || (data?.totals.expenses ?? 0) > 0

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
            onRetry={() => { if (failed || yearQuery.isError) yearQuery.refetch(); if (prevQuery.isError) prevQuery.refetch() }}
          />
        )}

        {!failed && <>
        {/* Annual KPI cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { label: 'Entrate totali',  value: data?.totals.income   ?? 0, exceptional: data?.exceptionalTotals.income   ?? 0, color: 'text-emerald-600', Icon: TrendingUp,   iconColor: 'text-emerald-500' },
            { label: 'Spese totali',    value: data?.totals.expenses ?? 0, exceptional: data?.exceptionalTotals.expenses ?? 0, color: 'text-red-600',     Icon: TrendingDown, iconColor: 'text-red-500' },
            { label: 'Risparmi totali', value: data?.totals.savings  ?? 0, exceptional: data?.exceptionalTotals.savings  ?? 0, color: 'text-blue-600',    Icon: PiggyBank,    iconColor: 'text-blue-500' },
            { label: 'Saldo netto',     value: data?.totals.balance  ?? 0, exceptional: 0, color: (data?.totals.balance ?? 0) >= 0 ? 'text-zinc-900 dark:text-white' : 'text-red-600', Icon: Wallet, iconColor: 'text-zinc-500 dark:text-zinc-400' },
          ].map(card => (
            <div key={card.label} className="bg-white dark:bg-zinc-800 rounded-xl p-5 shadow-sm border border-zinc-100 dark:border-zinc-700">
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400 uppercase tracking-wide leading-tight">{card.label}</span>
                <card.Icon size={16} className={card.iconColor} />
              </div>
              {isLoading
                ? <div className="h-7 w-24 bg-zinc-200 dark:bg-zinc-700 rounded animate-pulse" />
                : <p className={`text-xl font-bold ${card.color}`}>{fmt(card.value)}</p>
              }
              {!isLoading && card.exceptional > 0 && (
                <p className="text-xs text-amber-600 dark:text-amber-400 mt-1">
                  ⚡ di cui {fmt(card.exceptional)} eccezionali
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
              { label: 'Mese migliore',    value: highlights?.bestMonth,  color: 'text-emerald-600', Icon: Trophy,          iconColor: 'text-emerald-500', field: (excludeExceptional ? 'ordinaryBalance'  : 'balance')  as NumericMonthField },
              { label: 'Mese peggiore',    value: highlights?.worstMonth, color: 'text-red-600',     Icon: AlertTriangle,   iconColor: 'text-amber-500',   field: (excludeExceptional ? 'ordinaryBalance'  : 'balance')  as NumericMonthField },
              { label: 'Picco entrate',    value: highlights?.topIncome,  color: 'text-emerald-600', Icon: ArrowUpCircle,   iconColor: 'text-emerald-500', field: (excludeExceptional ? 'ordinaryIncome'   : 'income')   as NumericMonthField },
              { label: 'Picco spese',      value: highlights?.topExpense, color: 'text-red-600',     Icon: ArrowDownCircle, iconColor: 'text-red-500',     field: (excludeExceptional ? 'ordinaryExpenses' : 'expenses') as NumericMonthField },
            ].map(item => (
              <div key={item.label} className="bg-white dark:bg-zinc-800 rounded-xl p-4 shadow-sm border border-zinc-100 dark:border-zinc-700">
                <div className="flex items-center gap-2 mb-2">
                  <item.Icon size={14} className={item.iconColor} />
                  <span className="text-xs text-zinc-500 dark:text-zinc-400">{item.label}</span>
                </div>
                <p className="text-sm font-bold text-zinc-800 dark:text-zinc-200">{item.value?.label}</p>
                <p className={`text-base font-bold ${item.color}`}>{fmt(item.value?.[item.field] ?? 0)}</p>
              </div>
            ))}
          </div>
        )}

        {/* Line chart */}
        {!isLoading && hasData && (
          <div className="bg-white dark:bg-zinc-800 rounded-xl p-6 shadow-sm border border-zinc-100 dark:border-zinc-700">
            <h3 className="text-sm font-semibold text-zinc-700 dark:text-zinc-300 mb-4">
              Trend Entrate / Spese / Risparmi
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
                    {['Mese','Entrate','Spese','Risparmi','Saldo'].map(h => (
                      <th key={h} className="px-4 py-3 text-left text-xs font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wide">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-50 dark:divide-zinc-700/50">
                  {data?.months.map(m => {
                    const hasActivity = m.income > 0 || m.expenses > 0 || m.savings > 0
                    return (
                      <tr key={m.month} className={`hover:bg-zinc-50 dark:hover:bg-zinc-700/30 transition-colors ${!hasActivity ? 'opacity-40' : ''}`}>
                        <td className="px-4 py-3 font-medium text-zinc-700 dark:text-zinc-300">
                          {m.label}
                          {(m.exceptionalIncome + m.exceptionalExpenses + m.exceptionalSavings) > 0 && (
                            <span
                              title={`Include movimenti eccezionali: ${fmt(m.exceptionalIncome)} entrate, ${fmt(m.exceptionalExpenses)} spese`}
                              className="ml-1.5 text-amber-500"
                            >
                              ⚡
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-emerald-600 font-medium">{m.income > 0 ? fmt(m.income) : '—'}</td>
                        <td className="px-4 py-3 text-red-600 font-medium">{m.expenses > 0 ? fmt(m.expenses) : '—'}</td>
                        <td className="px-4 py-3 text-blue-600 font-medium">{m.savings > 0 ? fmt(m.savings) : '—'}</td>
                        <td className={`px-4 py-3 font-bold ${m.balance >= 0 ? 'text-zinc-800 dark:text-zinc-200' : 'text-red-600'}`}>
                          {hasActivity ? fmt(m.balance) : '—'}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-zinc-200 dark:border-zinc-600 bg-zinc-50 dark:bg-zinc-700/30">
                    <td className="px-4 py-3 font-bold text-zinc-700 dark:text-zinc-300">Totale</td>
                    <td className="px-4 py-3 font-bold text-emerald-600">{fmt(data?.totals.income ?? 0)}</td>
                    <td className="px-4 py-3 font-bold text-red-600">{fmt(data?.totals.expenses ?? 0)}</td>
                    <td className="px-4 py-3 font-bold text-blue-600">{fmt(data?.totals.savings ?? 0)}</td>
                    <td className={`px-4 py-3 font-bold ${(data?.totals.balance ?? 0) >= 0 ? 'text-zinc-800 dark:text-zinc-200' : 'text-red-600'}`}>
                      {fmt(data?.totals.balance ?? 0)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        )}

        {/* Anno precedente: confronto delta */}
        {!isLoading && hasData && prevData && (prevData.totals.income > 0 || prevData.totals.expenses > 0) && (() => {
          // Il confronto anno su anno segue la modalità scelta: di default
          // esclude i movimenti eccezionali, che falserebbero la variazione %.
          const items = [
            { label: 'Entrate',  curr: trendTotals?.income   ?? 0, prev: prevTrendTotals?.income   ?? 0, color: 'text-emerald-600' },
            { label: 'Spese',    curr: trendTotals?.expenses ?? 0, prev: prevTrendTotals?.expenses ?? 0, color: 'text-red-600' },
            { label: 'Risparmi', curr: trendTotals?.savings  ?? 0, prev: prevTrendTotals?.savings  ?? 0, color: 'text-blue-600' },
            { label: 'Saldo',    curr: trendTotals?.balance  ?? 0, prev: prevTrendTotals?.balance  ?? 0, color: 'text-zinc-700 dark:text-zinc-300' },
          ]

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
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 divide-x divide-zinc-100 dark:divide-zinc-700">
                {items.map(item => {
                  // Percentuale, "×3,8" o differenza in valuta se la base è trascurabile
                  const text = describeChange(item.curr, item.prev, fmt, { signed: false })
                  const flat = text === '0%'
                  const up = item.curr > item.prev
                  const good = item.label === 'Spese' ? !up : up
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
