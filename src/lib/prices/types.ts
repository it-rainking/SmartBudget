export interface PriceQuote {
  price: number
  changePct: number | null
  /** Come la scrive la fonte ("GBp" = pence); null se la fonte non la dice */
  currency: string | null
}

export interface PriceProvider {
  getQuote(ticker: string): Promise<PriceQuote | null>
}
