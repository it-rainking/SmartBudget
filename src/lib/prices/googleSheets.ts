import { google } from 'googleapis'
import type { PriceProvider, PriceQuote } from './types'

// Layout del Sheet ponte (colonna A = ticker Google Finance, B = prezzo,
// C = prezzo apertura, D = variazione %, E = valuta). Vedi docs/investimenti-setup.md.
const SHEET_RANGE = 'Prezzi!A:E'
// Cella con `=NOW()`, ricalcolata da Google a ogni apertura/refresh del foglio:
// usata per capire se il foglio non viene più aggiornato (es. mai aperto).
const TIMESTAMP_CELL = 'Prezzi!G1'
const STALE_AFTER_MS = 2 * 60 * 60 * 1000 // 2 ore

// Estrae le quote valide da righe grezze del foglio, scartando celle vuote,
// non numeriche o in errore (es. "#N/A" quando GOOGLEFINANCE non risolve il ticker).
// Le celle numeriche arrivano come numeri (UNFORMATTED_VALUE): il testo mostrato
// dipende dalla lingua del foglio, e "12,34" non è un numero per JavaScript.
export function parseSheetQuotes(rows: unknown[][]): Map<string, PriceQuote> {
  const quotes = new Map<string, PriceQuote>()
  for (const [ticker, price, , changePct, currency] of rows) {
    if (!ticker) continue
    const priceNum = cellNumber(price)
    if (priceNum === null || priceNum <= 0) continue
    quotes.set(String(ticker), {
      price: priceNum,
      changePct: cellNumber(changePct),
      currency: typeof currency === 'string' && currency && !currency.startsWith('#') ? currency : null,
    })
  }
  return quotes
}

function cellNumber(cell: unknown): number | null {
  if (cell === null || cell === undefined || cell === '') return null
  const n = Number(cell)
  return Number.isFinite(n) ? n : null
}

// Un foglio è considerato stantio se la cella timestamp manca, non è una data
// valida, o è più vecchia di STALE_AFTER_MS. Il valore è un seriale: giorni dal
// 30/12/1899 nell'ora locale del foglio, da confrontare con la stessa ora locale.
export function isSheetStale(timestamp: unknown, timeZone: string, now = new Date()): boolean {
  if (typeof timestamp !== 'number') return true
  const sheetTime = (timestamp - 25569) * 86_400_000
  const localNow = Date.parse(`${now.toLocaleString('sv-SE', { timeZone }).replace(' ', 'T')}Z`)
  return localNow - sheetTime > STALE_AFTER_MS
}

function decodeServiceAccountKey(): { client_email: string; private_key: string } {
  const b64 = process.env.GOOGLE_SA_KEY_B64
  if (!b64) throw new Error('GOOGLE_SA_KEY_B64 non configurata')
  const json = Buffer.from(b64, 'base64').toString('utf-8')
  return JSON.parse(json)
}

// Legge una volta l'intero Sheet ponte e ritorna un PriceProvider che risponde
// dalla cache in memoria (una sola chiamata Sheets API per intero ciclo cron,
// non una per ticker). Ritorna null per ogni ticker se il foglio è stantio.
export async function createGoogleSheetsProvider(): Promise<PriceProvider> {
  const spreadsheetId = process.env.GSHEET_ID
  if (!spreadsheetId) throw new Error('GSHEET_ID non configurata')

  const { client_email, private_key } = decodeServiceAccountKey()
  const auth = new google.auth.JWT({
    email: client_email,
    key: private_key,
    scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly'],
  })
  const sheets = google.sheets({ version: 'v4', auth })

  const valueRenderOption = 'UNFORMATTED_VALUE'
  const [dataRes, tsRes, infoRes] = await Promise.all([
    sheets.spreadsheets.values.get({ spreadsheetId, range: SHEET_RANGE, valueRenderOption }),
    sheets.spreadsheets.values.get({ spreadsheetId, range: TIMESTAMP_CELL, valueRenderOption }),
    sheets.spreadsheets.get({ spreadsheetId, fields: 'properties.timeZone' }),
  ])

  const stale = isSheetStale(tsRes.data.values?.[0]?.[0], infoRes.data.properties?.timeZone ?? 'Europe/Rome')
  const quotes = stale ? new Map<string, PriceQuote>() : parseSheetQuotes(dataRes.data.values ?? [])

  return {
    async getQuote(ticker: string) {
      return quotes.get(ticker) ?? null
    },
  }
}
