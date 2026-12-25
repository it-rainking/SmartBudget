'use client'

import { Bar } from '@/components/charts/LazyCharts'
import { BarChart3 } from 'lucide-react'
import { Section } from '@/components/ui'
import { formatShare, formatShareOfIncome } from '@/lib/finance/monthly'
import { formatCurrency } from '@/lib/utils'

interface IncomeSplitSectionProps {
  /** Entrate usate per il confronto: registrate o stimate */
  income: number
  isIncomeEstimated: boolean
  totalExpenses: number
  totalSavings: number
  totalDebts: number
  /** Quote sulle entrate; null = entrate troppo basse per calcolarle */
  expenseShare: number | null
  savingsShare: number | null
  debtShare: number | null
  currency: string
  className?: string
}

// Confronto entrate / spese / risparmi (barre) e ripartizione delle entrate
export function IncomeSplitSection({
  income,
  isIncomeEstimated,
  totalExpenses,
  totalSavings,
  totalDebts,
  expenseShare,
  savingsShare,
  debtShare,
  currency,
  className,
}: IncomeSplitSectionProps) {
  const fmt = (n: number) => formatCurrency(n, currency)
  const incomeColor = isIncomeEstimated ? '#f59e0b' : '#10b981'
  const outflow = totalExpenses + totalSavings + totalDebts
  const available = Math.round((income - outflow) * 100) / 100
  const canSplit = expenseShare !== null
  const rows = [
    { label: 'Spese', share: expenseShare, color: 'bg-red-500', value: totalExpenses },
    { label: 'Risparmi', share: savingsShare, color: 'bg-blue-500', value: totalSavings },
    ...(totalDebts > 0 ? [{ label: 'Debiti', share: debtShare, color: 'bg-amber-500', value: totalDebts }] : []),
    available >= 0
      ? { label: 'Disponibile', share: income > 0 ? available / income : null, color: 'bg-emerald-400', value: available }
      : { label: 'Oltre le entrate', share: income > 0 ? -available / income : null, color: 'bg-red-300', value: -available },
  ]
  // Con uscite oltre le entrate la scala è il totale uscite: altrimenti più
  // barre arriverebbero tutte in fondo pur valendo importi molto diversi
  const scale = Math.max(income, outflow)

  return (
    <Section
      storageKey="dashboard-income-split"
      title="Entrate, spese e risparmi"
      Icon={BarChart3}
      defaultOpen={false}
      className={className}
      summary={canSplit
        ? `Spese ${formatShare(expenseShare)} · risparmi ${formatShareOfIncome(savingsShare)}${isIncomeEstimated ? ' stimate' : ''}`
        : income > 0 ? 'Entrate troppo basse per calcolare le percentuali' : 'Nessuna entrata registrata nel mese'}
    >
      <div className="p-4 sm:p-5 space-y-5">
        <div className="h-44" data-no-swipe>
          <Bar
            aria-label="Confronto tra entrate, spese e risparmi del mese"
            data={{
              labels: [isIncomeEstimated ? 'Entrate (stima)' : 'Entrate', 'Spese', 'Risparmi'],
              datasets: [{
                data: [income, totalExpenses, totalSavings],
                backgroundColor: [incomeColor + 'cc', '#ef4444cc', '#3b82f6cc'],
                borderColor: [incomeColor, '#ef4444', '#3b82f6'],
                borderWidth: 2,
                borderRadius: 6,
              }],
            }}
            options={{
              responsive: true,
              maintainAspectRatio: false,
              plugins: {
                legend: { display: false },
                tooltip: { callbacks: { label: (ctx) => ` ${fmt(ctx.parsed.y ?? 0)}` } },
              },
              scales: {
                x: { grid: { display: false }, ticks: { color: '#a1a1aa', font: { size: 11 } } },
                y: {
                  grid: { color: 'rgba(161, 161, 170, 0.15)' },
                  border: { display: false },
                  ticks: { color: '#a1a1aa', font: { size: 11 }, callback: (v) => fmt(Number(v)).replace(/\s/g, '') },
                },
              },
            }}
          />
        </div>

        {canSplit ? (
          <div className="space-y-2.5">
            <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Ripartizione delle entrate {isIncomeEstimated ? 'stimate' : 'registrate'}
            </p>
            {rows.map((row) => (
              <div key={row.label} className="flex items-center gap-3">
                <span className="text-xs text-zinc-500 dark:text-zinc-400 w-24 shrink-0">{row.label}</span>
                <div className="flex-1 h-2 bg-zinc-100 dark:bg-zinc-700 rounded-full overflow-hidden">
                  <div className={`h-full ${row.color} rounded-full`} style={{ width: `${(row.value / scale) * 100}%` }} />
                </div>
                <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400 w-14 shrink-0 text-right">{formatShare(row.share)}</span>
                <span className="hidden sm:block text-xs text-zinc-500 dark:text-zinc-400 w-24 text-right">{fmt(row.value)}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
            Entrate del mese {fmt(income)}, uscite {fmt(outflow)} (spese, risparmi e debiti). Se manca lo stipendio,
            registralo: le percentuali compariranno da sole.
          </p>
        )}
      </div>
    </Section>
  )
}
