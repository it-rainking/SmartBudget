// Quale saldo mostrare per il mese selezionato. Logica pura, testata in
// tests/finance/balance.test.ts.

export interface BalanceSnapshot {
  period: 'past' | 'current' | 'future'
  /** Mese in corso: saldo a oggi. Altri mesi: saldo a fine mese. */
  balance: number
  /** Mese in corso: saldo a fine mese con i movimenti già inseriti con data
   *  futura. null se coincide con quello di oggi o se il mese non è in corso. */
  endOfMonth: number | null
  /** Curva giornaliera, fino a oggi nel mese in corso */
  dailyValues: number[]
}

const cents = (n: number) => Math.round(n * 100)

export function balanceSnapshot(
  { dailyBalances, openingBalance }: { dailyBalances: number[]; openingBalance: number },
  /** YYYY-MM */
  month: string,
  /** YYYY-MM-DD */
  today: string,
): BalanceSnapshot {
  const thisMonth = today.slice(0, 7)
  const period = month < thisMonth ? 'past' : month > thisMonth ? 'future' : 'current'
  const closing = dailyBalances.at(-1) ?? openingBalance
  if (period !== 'current') return { period, balance: closing, endOfMonth: null, dailyValues: dailyBalances }

  const dailyValues = dailyBalances.slice(0, Number(today.slice(8, 10)))
  const balance = dailyValues.at(-1) ?? openingBalance
  return { period, balance, endOfMonth: cents(closing) === cents(balance) ? null : closing, dailyValues }
}
