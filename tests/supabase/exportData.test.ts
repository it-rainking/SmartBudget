import { readFileSync } from 'fs'
import { describe, expect, it } from 'vitest'
import { collectUserData } from '@/lib/exportData'

// Client finto: registra tabella e utente, restituisce una riga per tabella
function fakeClient(failing?: string) {
  const seen: string[] = []
  const client = {
    from: (table: string) => {
      const q = {
        select: () => q,
        eq: (column: string, value: string) => { seen.push(`${table}.${column}=${value}`); return q },
        order: () => q,
        range: () => Promise.resolve(table === failing ? { data: null, error: new Error('rete') } : { data: [{ table }], error: null }),
      }
      return q
    },
  }
  return { client: client as unknown as Parameters<typeof collectUserData>[0], seen }
}

describe('collectUserData', () => {
  it('copre ogni tabella dello schema con user_id, filtrata per utente', async () => {
    const schema = readFileSync('supabase/schema.sql', 'utf8')
    const tables = [...schema.matchAll(/CREATE TABLE public\.(\w+) \(([\s\S]*?)\n\);/g)]
      .filter(([, , body]) => /^\s+user_id UUID/m.test(body))
      .map(([, name]) => name)
      // settings è già nel file, le voci di budget sono annidate nei budget
      .filter((name) => !['settings', 'monthly_budget_items'].includes(name))
    expect(tables.length).toBeGreaterThan(10)

    const { client, seen } = fakeClient()
    await collectUserData(client, 'u1')
    expect(seen.sort()).toEqual(tables.map((t) => `${t}.user_id=u1`).sort())
  })

  it('fallisce se una sola lettura fallisce', async () => {
    await expect(collectUserData(fakeClient('goals').client, 'u1')).rejects.toThrow('rete')
  })
})
