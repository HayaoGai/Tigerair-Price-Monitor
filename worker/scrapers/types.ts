/** 單一日期、單一航段的查價結果 */
export interface LegPrice {
  date: string
  origin: string
  destination: string
  currency: string
  /** 該日最低可售價（單人）。null 代表當日無可售機位 */
  amount: number | null
}

export interface FareScraper {
  /** 查詢某航段在 [since, until] 期間每日的最低價 */
  dailyPrices(params: {
    origin: string
    destination: string
    since: string
    until: string
  }): Promise<LegPrice[]>
}

export class ScrapeError extends Error {
  constructor(message: string, readonly cause?: unknown) {
    super(message)
    this.name = 'ScrapeError'
  }
}
