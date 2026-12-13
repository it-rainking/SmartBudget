import { describe, expect, it } from 'vitest'
import {
  IMPORT_BATCH_SIZE,
  batchError,
  buildImportRows,
  chunk,
  classifyAgainstExisting,
  defaultIncluded,
  describeInvalidRows,
  errorMessage,
  groupUncategorized,
  isSelected,
  isValidIsoDate,
  parseStatementFile,
  type ReviewItem,
} from '@/lib/import'

// CSV Revolut sintetico: spese, ricariche, bonifici in arrivo, rimborsi e
// Satispay, con il saldo progressivo coerente (il parser lo verifica).
function revolutCsv(n: number): string {
  const kinds = [
    ['Pagamento con carta', 'Esselunga', -42.3],
    ['Ricarica', 'Ricarica da carta', 200],
    ['Trasferimento', 'Bonifico da Mario Rossi', 150.5],
    ['Rimborso carta', 'Amazon', 12.99],
    ['Pagamento con carta', 'Satispay', -20],
    ['Pagamento con carta', 'Netflix', -12.99],
  ] as const
  let balance = 1000
  const lines = ['Tipo,Prodotto,Data di inizio,Data di completamento,Descrizione,Importo,Costo,Valuta,State,Saldo']
  for (let i = 0; i < n; i++) {
    const [kind, desc, amount] = kinds[i % kinds.length]
    balance = Math.round((balance + amount) * 100) / 100
    const day = new Date(Date.UTC(2025, 0, 1) + Math.floor(i / 3) * 86_400_000).toISOString().slice(0, 10)
    const min = String(i % 60).padStart(2, '0')
    lines.push(`${kind},Attuale,${day} 10:${min}:00,${day} 11:00:00,${desc},${amount.toFixed(2)},0.00,EUR,COMPLETATO,${balance.toFixed(2)}`)
  }
  return lines.join('\n')
}

const ctx = {
  userId: 'u1',
  categoryIds: new Map([['expense|satispay', 'cat-satispay'], ['saving|investimenti', 'cat-inv']]),
  fallbackIds: { income: 'nc-income', expense: 'nc-expense', saving: 'nc-saving' },
}

describe('import di 820 movimenti Revolut', () => {
  const parsed = parseStatementFile('revolut.csv', new TextEncoder().encode(revolutCsv(820)))!
  const items = classifyAgainstExisting(parsed.candidates, [])
  const included = defaultIncluded(items)
  const selected = items.filter(i => isSelected(i, included))

  it('legge tutte le righe', () => {
    expect(parsed.source).toBe('revolut')
    expect(parsed.candidates).toHaveLength(820)
    expect(selected.length).toBeGreaterThan(600)
  })

  it('ogni riga ha una categoria, anche le entrate (category_id è NOT NULL)', () => {
    const { rows, invalid } = buildImportRows(selected, ctx)
    expect(invalid).toEqual([])
    expect(rows).toHaveLength(selected.length)
    expect(rows.every(r => r.category_id)).toBe(true)
    expect(rows.filter(r => r.type === 'income').every(r => r.category_id === 'nc-income')).toBe(true)
    expect(rows.some(r => r.type === 'income')).toBe(true)
  })

  it('external_id unici e lotti da 200', () => {
    const { rows } = buildImportRows(selected, ctx)
    expect(new Set(rows.map(r => r.external_id)).size).toBe(rows.length)
    const batches = chunk(rows, IMPORT_BATCH_SIZE)
    expect(batches.every(b => b.length <= 200)).toBe(true)
    expect(batches.flat()).toHaveLength(rows.length)
  })
})

describe('buildImportRows: righe non valide', () => {
  const base: ReviewItem = {
    source: 'revolut', line: 2, external_id: 'x1', date: '2026-03-01', type: 'expense', amount: 10,
    description: 'Bar', payment_method: 'Carta', currency: 'EUR', status: 'import',
  }

  it('segnala data, importo e categoria mancante con la riga', () => {
    const { rows, invalid } = buildImportRows([
      base,
      { ...base, line: 3, external_id: 'x2', date: '2026-02-30' },
      { ...base, line: 4, external_id: 'x3', amount: Number.NaN },
      { ...base, line: 5, external_id: 'x4', type: 'income' },
    ], { ...ctx, fallbackIds: { income: null, expense: 'nc-expense', saving: null } })
    expect(rows).toHaveLength(1)
    expect(invalid.map(r => r.line)).toEqual([3, 4, 5])
    expect(describeInvalidRows(invalid)).toMatch(/^3 movimenti non validi, nessuno importato\. riga 3 \(Bar\): data non valida/)
  })

  it('date di calendario', () => {
    expect(isValidIsoDate('2024-02-29')).toBe(true)
    expect(isValidIsoDate('2025-02-29')).toBe(false)
    expect(isValidIsoDate('01/03/2026')).toBe(false)
  })
})

describe('messaggi di errore', () => {
  it('PostgrestError (oggetto semplice) non diventa più un errore generico', () => {
    const pg = { message: 'null value in column "category_id" of relation "transactions" violates not-null constraint', code: '23502', details: null, hint: null }
    expect(pg instanceof Error).toBe(false)
    expect(errorMessage(pg)).toMatch(/^campo obbligatorio mancante \(category_id\): .* \[23502\]$/)
  })

  it('rete, Error e valori sconosciuti', () => {
    expect(errorMessage(new TypeError('Failed to fetch'))).toMatch(/Connessione/)
    expect(errorMessage(new Error('boom'))).toBe('boom')
    expect(errorMessage(undefined, 'riserva')).toBe('riserva')
  })

  it('errore di lotto con intervallo e righe già importate', () => {
    const e = batchError({ message: 'timeout', code: '57014' }, { from: 401, to: 600, total: 683, insertedBefore: 400 })
    expect(e.message).toMatch(/^Movimenti 401-600 di 683: il database ha impiegato troppo tempo/)
    expect(e.message).toMatch(/I 400 movimenti precedenti sono già stati importati/)
  })
})

describe('groupUncategorized', () => {
  it('raggruppa per tipo e descrizione, dal gruppo più numeroso', () => {
    const groups = groupUncategorized([
      { id: '1', type: 'expense', description: 'Esselunga', amount: 10 },
      { id: '2', type: 'expense', description: ' esselunga ', amount: 5.5 },
      { id: '3', type: 'income', description: 'Esselunga', amount: 3 },
      { id: '4', type: 'expense', description: null, amount: 1 },
    ])
    expect(groups[0]).toMatchObject({ type: 'expense', description: 'Esselunga', ids: ['1', '2'], total: 15.5 })
    expect(groups).toHaveLength(3)
    expect(groups.find(g => g.ids.includes('4'))?.description).toBe('(senza descrizione)')
  })
})
