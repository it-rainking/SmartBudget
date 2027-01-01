import { describe, expect, it } from 'vitest'
import { daysBetween, formatGoalPercent, goalDeadline, goalPercent, isGoalReached, monthsLeft, overallProgress } from '@/lib/goals'

const g = (current_amount: number, target_amount: number) => ({ current_amount, target_amount })

describe('avanzamento', () => {
  it('100% solo a obiettivo raggiunto', () => {
    expect(goalPercent(g(996, 1000))).toBe(99)
    expect(goalPercent(g(999.99, 1000))).toBe(99)
    expect(isGoalReached(g(999.99, 1000))).toBe(false)
    expect(goalPercent(g(1000, 1000))).toBe(100)
    expect(goalPercent(g(1500, 1000))).toBe(100)
  })
  it('percentuali esatte non perdono un punto per gli arrotondamenti', () => {
    expect(goalPercent(g(0.29, 1))).toBe(29)
    expect(goalPercent(g(0.57, 1))).toBe(57)
    expect(isGoalReached(g(0.1 + 0.2, 0.3))).toBe(true)
  })
  it('appena iniziato, vuoto, target nullo', () => {
    expect(formatGoalPercent(g(1, 1000))).toBe('<1%')
    expect(formatGoalPercent(g(0, 1000))).toBe('0%')
    expect(formatGoalPercent(g(10, 0))).toBe('0%')
  })
  it("l'eccedenza di un obiettivo non fa avanzare gli altri", () => {
    const o = overallProgress([g(1500, 1000), g(0, 1000)])
    expect(o).toEqual({ target_amount: 2000, current_amount: 1000, saved: 1500, excess: 500 })
    expect(goalPercent(o)).toBe(50)
  })
})

describe('scadenza', () => {
  it('il giorno della scadenza è ancora utile', () => {
    expect(goalDeadline('2026-12-31', '2026-12-25')).toEqual({ status: 'soon', label: 'Scade tra 6 giorni' })
    expect(goalDeadline('2026-12-31', '2026-12-30').label).toBe('Scade domani')
    expect(goalDeadline('2026-12-31', '2026-12-31')).toEqual({ status: 'soon', label: 'Scade oggi' })
    expect(goalDeadline('2026-12-31', '2027-01-01')).toEqual({ status: 'overdue', label: 'Scaduto ieri' })
    expect(goalDeadline('2026-12-31', '2027-01-10').label).toBe('Scaduto da 10 giorni')
    expect(goalDeadline('2027-06-30', '2026-12-25')).toEqual({ status: 'later', label: null })
  })
  it("il cambio dell'ora non sposta i giorni", () => {
    expect(daysBetween('2026-10-24', '2026-10-26')).toBe(2)
    expect(daysBetween('2026-03-28', '2026-03-30')).toBe(2)
  })
  it('mesi utili per versare', () => {
    expect(monthsLeft('2026-12-31', '2026-12-25')).toBe(1)
    expect(monthsLeft('2026-12-31', '2026-12-31')).toBe(1)
    expect(monthsLeft('2026-06-15', '2026-01-15')).toBe(5)
    expect(monthsLeft('2026-06-30', '2026-01-15')).toBe(6)
    expect(monthsLeft('2027-01-10', '2026-12-25')).toBe(1)
    expect(monthsLeft('2026-12-24', '2026-12-25')).toBe(0)
  })
})
