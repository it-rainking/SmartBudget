// Calcolo del riepilogo portafoglio. Logica pura, testata in
// tests/investments/summary.test.ts; la route legge solo i dati.
import { buildFxTable, fxRate, normalizeCurrency, parseQuoteCurrency, type FxRateRow } from '@/lib/prices/fx'
import type { AssetClass, DailyChange, InvestmentPosition, InvestmentSummary, PriceSource } from '@/types/investments'

/** Riga di get_investment_summary() */
export interface SummaryRow {
  holding_id: string
  asset_id: string
  isin: string
  ticker_gf: string
  ticker_yahoo: string | null
  name: string
  asset_class: string
  currency: string
  price_divisor: number
  quantity: number
  avg_cost: number
  imported_at: string
  last_price: number | null
  change_pct: number | null
  price_source: string | null
  fetched_at: string | null
  manual_price: number | null
  manual_priced_at: string | null
}

const DAY_MS = 86400000

/**
 * Variazione del giorno. La percentuale è riferita alla chiusura precedente,
 * quindi su un titolo che oggi vale 110 dopo +10% il guadagno è 10, non 11.
 * Contano solo le quotazioni dell'ultimo aggiornamento: quella di un titolo
 * fermo da settimane racconta un altro giorno.
 */
export function dailyChange(positions: InvestmentPosition[], totalMarketValue: number): DailyChange | null {
  const quoted = positions.filter((p) =>
    p.price_origin === 'market' && p.fetched_at && p.change_pct !== null && p.change_pct > -100 && p.market_value_base !== null)
  const latest = Math.max(...quoted.map((p) => Date.parse(p.fetched_at!)))
  const current = quoted.filter((p) => latest - Date.parse(p.fetched_at!) < DAY_MS)
  if (current.length === 0) return null

  const abs = current.reduce((sum, p) => {
    const previous = p.market_value_base! / (1 + p.change_pct! / 100)
    return sum + p.market_value_base! - previous
  }, 0)
  const previousTotal = totalMarketValue - abs
  return {
    abs,
    pct: previousTotal > 0 ? (abs / previousTotal) * 100 : 0,
    covered_positions: current.length,
    as_of: new Date(latest).toISOString(),
  }
}

/**
 * `priceCurrencies`: valuta dell'ultima quotazione per asset_id, così come la
 * scrive la fonte. Può essere diversa da quella della posizione (stesso ISIN
 * quotato a Londra in pence e a Milano in euro).
 */
export function buildInvestmentSummary(
  rows: SummaryRow[],
  fxRows: (FxRateRow & { fetched_at: string })[],
  baseCurrencyRaw: string | null | undefined,
  priceCurrencies: Map<string, string>,
): InvestmentSummary {
  const baseCurrency = normalizeCurrency(baseCurrencyRaw)
  const fxTable = buildFxTable(fxRows)
  const usedCurrencies = new Set<string>()
  const unconvertedPrices = new Set<string>()

  // Controvalore = quantità * prezzo / price_divisor. Il divisore vale 1 per
  // azioni ed ETF e 100 per i titoli quotati in percentuale del nominale
  // (obbligazioni), dove la "quantità" Fineco è il valore nominale.
  const valueOf = (price: number, quantity: number, divisor: number) => (price * quantity) / divisor

  const positions: InvestmentPosition[] = rows.map((r) => {
    const quantity = Number(r.quantity)
    const avgCost = Number(r.avg_cost)
    const priceDivisor = Number(r.price_divisor) || 1
    const cost = valueOf(avgCost, quantity, priceDivisor)
    const currency = normalizeCurrency(r.currency)
    usedCurrencies.add(currency)

    // Prezzo di mercato riportato nella valuta della posizione, la stessa del
    // carico: senza, il P&L confronterebbe dollari con euro. Le quotazioni in
    // percentuale del nominale non hanno valuta.
    const quotedPrice = r.last_price === null ? null : Number(r.last_price)
    const unit = parseQuoteCurrency(priceCurrencies.get(r.asset_id) ?? currency)
    const isPercent = priceDivisor !== 1
    const priceRate = isPercent ? 1 : fxRate(fxTable, unit.currency, currency)
    const lastPrice = quotedPrice === null || priceRate === null
      ? null
      : isPercent ? quotedPrice : (quotedPrice / unit.divisor) * priceRate
    if (quotedPrice !== null) {
      if (priceRate === null) unconvertedPrices.add(unit.currency)
      else if (!isPercent) usedCurrencies.add(unit.currency)
    }

    // Precedenza: prezzo di mercato, poi quello inserito a mano, infine il
    // costo di carico. Lo snapshot vince sul manuale perché è automatico e
    // fresco: un prezzo scritto mesi fa e dimenticato non deve coprire il dato
    // reale quando questo esiste. Valorizzare al costo, in ultima istanza, evita
    // di far sparire la posizione dal totale mostrando una perdita del 100% che
    // non è mai avvenuta.
    const manualPrice = r.manual_price === null ? null : Number(r.manual_price)
    const effectivePrice = lastPrice ?? manualPrice
    const priceOrigin: InvestmentPosition['price_origin'] =
      lastPrice !== null ? 'market' : manualPrice !== null ? 'manual' : 'cost'
    const marketValue = effectivePrice === null ? cost : valueOf(effectivePrice, quantity, priceDivisor)
    const pnlAbs = marketValue - cost
    // Cambio verso la valuta di riferimento: 1 se la posizione è già in quella
    // valuta, null se il cron non ha ancora scaricato la coppia. Null non viene
    // sostituito con 1: sommare dollari come fossero euro falsa il totale.
    const rate = fxRate(fxTable, currency, baseCurrency)
    return {
      fx_rate: rate,
      market_value_base: rate === null ? null : marketValue * rate,
      cost_base: rate === null ? null : cost * rate,
      pnl_abs_base: rate === null ? null : pnlAbs * rate,
      price_origin: priceOrigin,
      manual_price: manualPrice,
      manual_priced_at: r.manual_priced_at,
      price_divisor: priceDivisor,
      holding_id: r.holding_id,
      asset_id: r.asset_id,
      isin: r.isin,
      ticker_gf: r.ticker_gf,
      ticker_yahoo: r.ticker_yahoo,
      name: r.name,
      asset_class: r.asset_class as AssetClass,
      currency,
      quantity,
      avg_cost: avgCost,
      imported_at: r.imported_at,
      last_price: lastPrice,
      quoted_price: quotedPrice === null || isPercent ? quotedPrice : quotedPrice / unit.divisor,
      quoted_currency: quotedPrice === null || isPercent ? currency : unit.currency,
      change_pct: r.change_pct === null ? null : Number(r.change_pct),
      price_source: r.price_source as PriceSource | null,
      fetched_at: r.fetched_at,
      market_value: marketValue,
      pnl_abs: pnlAbs,
      pnl_pct: cost > 0 ? (pnlAbs / cost) * 100 : 0,
      weight_pct: 0,
    }
  })

  // I totali sommano solo i valori convertiti: una posizione senza cambio resta
  // fuori (e viene dichiarata in unconverted_currencies) invece di inquinare la
  // somma con una valuta diversa.
  const converted = positions.filter((p) => p.market_value_base !== null)
  const totalMarketValue = converted.reduce((sum, p) => sum + p.market_value_base!, 0)
  for (const p of positions) {
    p.weight_pct =
      totalMarketValue > 0 && p.market_value_base !== null ? (p.market_value_base / totalMarketValue) * 100 : 0
  }
  const totalCost = converted.reduce((sum, p) => sum + p.cost_base!, 0)
  const totalPnlAbs = totalMarketValue - totalCost

  const byAssetClass = new Map<AssetClass, number>()
  for (const p of converted) {
    byAssetClass.set(p.asset_class, (byAssetClass.get(p.asset_class) ?? 0) + p.market_value_base!)
  }

  const latest = (values: (string | null)[]) =>
    values.reduce<string | null>((max, v) => (v && (!max || v > max) ? v : max), null)

  return {
    positions,
    by_asset_class: [...byAssetClass].map(([asset_class, market_value]) => ({
      asset_class,
      market_value,
      weight_pct: totalMarketValue > 0 ? (market_value / totalMarketValue) * 100 : 0,
    })),
    total_market_value: totalMarketValue,
    total_cost: totalCost,
    total_pnl_abs: totalPnlAbs,
    total_pnl_pct: totalCost > 0 ? (totalPnlAbs / totalCost) * 100 : 0,
    daily_change: dailyChange(positions, totalMarketValue),
    positions_as_of: latest(positions.map((p) => p.imported_at)),
    prices_as_of: latest(positions.map((p) => p.fetched_at)),
    currencies: [...new Set(positions.map((p) => p.currency))].sort(),
    base_currency: baseCurrency,
    unconverted_currencies: [
      ...new Set(positions.filter((p) => p.fx_rate === null).map((p) => p.currency)),
    ].sort(),
    unconverted_price_currencies: [...unconvertedPrices].sort(),
    // Il cambio più vecchio fra quelli disponibili: è il dato che invecchia per
    // primo, quindi è quello onesto da mostrare come "aggiornato al".
    fx_as_of: fxRows
      .filter((f) => usedCurrencies.has(normalizeCurrency(f.base)) && normalizeCurrency(f.quote) === baseCurrency)
      .reduce<string | null>((min, f) => (!min || f.fetched_at < min ? f.fetched_at : min), null),
  }
}
