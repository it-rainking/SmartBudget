import { describe, expect, it } from 'vitest'
import { categoryDefFor } from '@/lib/import'
import { errorMessage } from '@/lib/utils'

describe('categoryDefFor', () => {
  it('senza regola il movimento va in "Non categorizzato"', () => {
    expect(categoryDefFor(undefined).name).toBe('Non categorizzato')
    expect(categoryDefFor(null).name).toBe('Non categorizzato')
  })

  it('con una regola usa la categoria concordata', () => {
    expect(categoryDefFor('investimenti').name).toBe('Investimenti')
    expect(categoryDefFor('satispay').name).toBe('Satispay')
  })
})

describe('errorMessage', () => {
  it('legge il testo di un Error', () => {
    expect(errorMessage(new Error('boom'), 'x')).toBe('boom')
  })

  it('legge message e details di un errore Supabase (non istanza di Error)', () => {
    const pg = { code: '23502', message: 'null value in column "category_id" violates not-null constraint', details: 'Failing row', hint: null }
    expect(errorMessage(pg, 'x')).toBe('null value in column "category_id" violates not-null constraint (Failing row)')
  })

  it('usa il testo di riserva per valori senza messaggio', () => {
    expect(errorMessage(null, 'Errore generico')).toBe('Errore generico')
    expect(errorMessage({}, 'Errore generico')).toBe('Errore generico')
  })
})
