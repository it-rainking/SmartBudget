import { describe, expect, it } from 'vitest'
import { balanceSnapshot } from '@/lib/finance/balance'

// 30 giorni: 1000 a inizio mese, −100 il giorno 10, −800 il giorno 27
const daily = Array.from({ length: 30 }, (_, i) => (i < 9 ? 1000 : i < 26 ? 900 : 100))
const data = { dailyBalances: daily, openingBalance: 1000 }

describe('balanceSnapshot', () => {
  it('mese in corso: si ferma a oggi e indica la fine del mese a parte', () => {
    const s = balanceSnapshot(data, '2026-11', '2026-11-15')
    expect(s).toMatchObject({ period: 'current', balance: 900, endOfMonth: 100 })
    expect(s.dailyValues).toHaveLength(15)
  })

  it('un movimento di oggi conta già oggi', () => {
    expect(balanceSnapshot(data, '2026-11', '2026-11-27')).toMatchObject({ balance: 100, endOfMonth: null })
  })

  it('senza movimenti futuri non ripete lo stesso importo, nemmeno per errori di arrotondamento', () => {
    const rounding = { dailyBalances: [0.3, 0.1 + 0.2], openingBalance: 0 }
    expect(balanceSnapshot(rounding, '2026-11', '2026-11-01').endOfMonth).toBeNull()
  })

  it('mesi passati e futuri: saldo a fine mese, curva intera', () => {
    expect(balanceSnapshot(data, '2026-11', '2026-12-05')).toMatchObject({ period: 'past', balance: 100, endOfMonth: null })
    const future = balanceSnapshot(data, '2026-11', '2026-10-05')
    expect(future).toMatchObject({ period: 'future', balance: 100, endOfMonth: null })
    expect(future.dailyValues).toHaveLength(30)
  })
})
