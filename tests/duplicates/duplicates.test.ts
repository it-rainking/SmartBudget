import { describe, expect, it } from 'vitest'
import {
  comparePair,
  dayBandIndexes,
  descriptionSimilarity,
  duplicatePairKey,
  findPossibleDuplicates,
} from '@/lib/duplicates'

const tx = (id: string, date: string, amount: number, description = '', type = 'expense', installment_plan_id: string | null = null) =>
  ({ id, date, amount, description, type, installment_plan_id })

describe('dayBandIndexes', () => {
  it('alterna al cambio di data, ignorando i giorni vuoti', () => {
    expect(dayBandIndexes(['2026-10-09', '2026-10-09', '2026-10-07', '2026-10-05', '2026-10-05']))
      .toEqual([0, 0, 1, 0, 0])
  })
  it('elenco vuoto', () => {
    expect(dayBandIndexes([])).toEqual([])
  })
})

describe('descriptionSimilarity', () => {
  it('ignora maiuscole, numeri e parole da estratto conto', () => {
    expect(descriptionSimilarity('PAGAMENTO POS 12/03 ESSELUNGA', 'Esselunga')).toBe(1)
  })
  it('descrizioni vuote non sono simili', () => {
    expect(descriptionSimilarity('', '')).toBe(0)
  })
})

describe('findPossibleDuplicates', () => {
  const ids = (groups: { items: { id: string }[] }[]) => groups.map((g) => g.items.map((t) => t.id))

  it('step 1: stesso importo nello stesso giorno, anche a gruppi di 3', () => {
    const groups = findPossibleDuplicates([
      tx('a', '2026-10-01', 4.5), tx('b', '2026-10-01', 4.5), tx('c', '2026-10-01', 4.5),
    ])
    expect(ids(groups)).toEqual([['a', 'b', 'c']])
    expect(groups[0].reason).toBe('same_day_equal')
    expect(groups[0].pairKeys).toEqual(['a|b', 'a|c', 'b|c'])
  })

  it('caso reale: ogni transazione in un solo gruppo, prima lo stesso giorno', () => {
    const groups = findPossibleDuplicates([
      tx('a14', '2026-11-14', 4.5, 'To Robo portfolio'),
      tx('b14', '2026-11-14', 5, 'To Robo portfolio'),
      tx('a15', '2026-11-15', 5, 'To Robo portfolio'),
      tx('b15', '2026-11-15', 4.7, 'To Robo portfolio'),
    ])
    expect(ids(groups)).toEqual([['a14', 'b14'], ['a15', 'b15']])
    expect(groups.every((g) => g.reason === 'same_day_similar')).toBe(true)
  })

  it('step 2: importo simile nello stesso giorno richiede descrizione simile', () => {
    expect(findPossibleDuplicates([tx('a', '2026-10-01', 1.5, 'Bar Roma'), tx('b', '2026-10-01', 1.6, 'Caffè Milano')])).toHaveLength(0)
  })

  it('step 2: con tre importi simili sceglie la coppia più vicina', () => {
    const groups = findPossibleDuplicates([
      tx('a', '2026-10-01', 4.25, 'Robo'), tx('b', '2026-10-01', 4.5, 'Robo'), tx('c', '2026-10-01', 4.55, 'Robo'),
    ])
    expect(ids(groups)).toEqual([['b', 'c']])
  })

  it('step 3: stesso importo entro 3 giorni, non oltre', () => {
    const groups = findPossibleDuplicates([tx('a', '2026-10-02', 42.5), tx('b', '2026-10-05', 42.5)])
    expect(groups).toHaveLength(1)
    expect(groups[0].reason).toBe('near_equal')
    expect(groups[0].dayGap).toBe(3)
    expect(findPossibleDuplicates([tx('a', '2026-10-01', 42.5), tx('b', '2026-10-05', 42.5)])).toHaveLength(0)
  })

  it('lo stesso giorno ha la precedenza sui giorni vicini', () => {
    const groups = findPossibleDuplicates([
      tx('x', '2026-10-01', 10), tx('a', '2026-10-02', 10), tx('b', '2026-10-02', 10),
    ])
    expect(ids(groups)).toEqual([['a', 'b']])
    expect(groups[0].reason).toBe('same_day_equal')
  })

  it('step 4: importo simile e descrizione simile entro 2 giorni, non oltre', () => {
    const groups = findPossibleDuplicates([
      tx('a', '2026-10-01', 50, 'Amazon EU ordine'),
      tx('b', '2026-10-03', 52, 'AMAZON EU'),
    ])
    expect(groups).toHaveLength(1)
    expect(groups[0].reason).toBe('near_similar')
    expect(findPossibleDuplicates([
      tx('a', '2026-10-01', 50, 'Amazon EU ordine'),
      tx('b', '2026-10-04', 52, 'AMAZON EU'),
    ])).toHaveLength(0)
  })

  it('stessa fonte di import con external_id diversi: movimenti distinti', () => {
    const imp = (id: string, ext: string, source = 'revolut') => ({ ...tx(id, '2026-11-23', 1.43, 'EasyPark'), import_source: source, external_id: ext })
    expect(findPossibleDuplicates([imp('a', 'e1'), imp('b', 'e2')])).toHaveLength(0)
    expect(findPossibleDuplicates([imp('a', 'e1'), imp('b', 'e2', 'fineco')])).toHaveLength(1)
    expect(findPossibleDuplicates([imp('a', 'e1'), tx('b', '2026-11-23', 1.43, 'EasyPark')])).toHaveLength(1)
  })

  it('una coppia scartata libera le transazioni per gli step successivi', () => {
    const list = [tx('a', '2026-10-01', 20), tx('b', '2026-10-01', 20), tx('c', '2026-10-02', 20)]
    expect(ids(findPossibleDuplicates(list, new Set([duplicatePairKey('b', 'a')])))).toEqual([['a', 'c']])
  })

  it('tipi diversi e rate dello stesso piano sono esclusi', () => {
    expect(findPossibleDuplicates([tx('a', '2026-10-01', 20), tx('b', '2026-10-01', 20, '', 'income')])).toHaveLength(0)
    expect(findPossibleDuplicates([tx('a', '2026-10-01', 20, '', 'expense', 'p'), tx('b', '2026-10-01', 20, '', 'expense', 'p')])).toHaveLength(0)
  })
})

describe('comparePair', () => {
  it('indica quale importo è più alto', () => {
    expect(comparePair({ amount: 10 }, { amount: 12.5 }).higher).toBe('b')
    expect(comparePair({ amount: '20.00' }, { amount: 19.99 }).higher).toBe('a')
  })

  it('nessun più alto se gli importi coincidono al centesimo', () => {
    expect(comparePair({ amount: 10.001 }, { amount: 10 }).higher).toBeNull()
  })

  it('descrizioni diverse ignorando maiuscole e spazi', () => {
    expect(comparePair({ amount: 1, description: ' Esselunga  Milano' }, { amount: 1, description: 'esselunga milano' }).descriptionsDiffer).toBe(false)
    expect(comparePair({ amount: 1, description: 'Esselunga' }, { amount: 1, description: 'Esselunga Milano' }).descriptionsDiffer).toBe(true)
    expect(comparePair({ amount: 1, description: null }, { amount: 1, description: '' }).descriptionsDiffer).toBe(false)
  })
})
