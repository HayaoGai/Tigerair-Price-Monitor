import { FIXED } from '@shared/types'
import { ScrapeError, type FareScraper, type LegPrice } from './types'

const ENDPOINT = 'https://api-book.tigerairtw.com/graphql'

/**
 * 台灣虎航票價日曆。
 *
 * 為什麼用 appDailyPrices 而不是訂位主流程：
 * 訂位流程需先 appCreateFlightSearchSession 取得 session，而該 mutation 的
 * input 強制要求 waitingRoomToken 以及 recaptchaTokenV3 / V2 / agentToken
 * 三者其一 —— reCAPTCHA token 只能由真實瀏覽器中的 Google JS 產生，
 * Worker 無法取得。appDailyPrices 則完全公開：免登入、免 cookie、免 session、
 * 免 reCAPTCHA，單日查詢回應僅約 117 bytes。
 *
 * 代價：回傳的是「該航線該日期的最低價」，不含航班號，因此無法鎖定特定班次。
 * 由於 tigerlight 為最便宜的票價方案，此最低價實務上即 tigerlight 單人價。
 */
export class TigerairScraper implements FareScraper {
  private static readonly QUERY = `query DailyPrices($input: QueryDailyPricesInput!) {
  appDailyPrices(input: $input) { date origin destination currency amount }
}`

  constructor(private readonly timeoutMs = 10_000) {}

  async dailyPrices(params: {
    origin: string
    destination: string
    since: string
    until: string
  }): Promise<LegPrice[]> {
    const body = JSON.stringify({
      operationName: 'DailyPrices',
      query: TigerairScraper.QUERY,
      variables: {
        input: {
          origin: params.origin,
          destination: params.destination,
          source: 'resultPageCal',
          // pricingCurrency 不可省略：省略時 API 以出發地當地幣別計價再換算，
          // 境外出發的回程會被高估（JPY/KRW/VND → TWD 的換匯零頭）
          pricingCurrency: FIXED.pricingCurrency,
          userCurrency: FIXED.currency,
          since: params.since,
          until: params.until,
        },
      },
    })

    let res: Response
    try {
      res = await fetch(ENDPOINT, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-language': 'zh-TW',
          // 送出與一般瀏覽器一致的 UA；此端點不檢查 origin / referer / cookie
          'user-agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36',
        },
        body,
        signal: AbortSignal.timeout(this.timeoutMs),
      })
    } catch (err) {
      throw new ScrapeError(`連線失敗：${err instanceof Error ? err.message : String(err)}`, err)
    }

    if (!res.ok) throw new ScrapeError(`HTTP ${res.status}`)

    const json = (await res.json()) as {
      data?: { appDailyPrices?: Array<Record<string, unknown>> | null }
      errors?: Array<{ message?: string }>
    }

    if (json.errors?.length) {
      throw new ScrapeError(json.errors.map((e) => e.message ?? '未知錯誤').join('; '))
    }

    const rows = json.data?.appDailyPrices
    if (!Array.isArray(rows)) throw new ScrapeError('回應格式非預期：缺少 appDailyPrices')

    return rows.map((r) => {
      const amount = typeof r.amount === 'number' ? r.amount : 0
      return {
        date: String(r.date ?? ''),
        origin: String(r.origin ?? params.origin),
        destination: String(r.destination ?? params.destination),
        currency: String(r.currency ?? FIXED.currency),
        // API 對「無可售機位」與「航線不存在」皆回傳 amount: 0，一律視為無價格
        amount: amount > 0 ? amount : null,
      }
    })
  }

  /** 查單一日期的價格；查無可售則回 null */
  async priceOn(origin: string, destination: string, date: string): Promise<number | null> {
    const rows = await this.dailyPrices({ origin, destination, since: date, until: date })
    const hit = rows.find((r) => r.date === date) ?? rows[0]
    return hit?.amount ?? null
  }
}
