/** 前後端共用型別 —— 唯一真相來源 */

export interface Trip {
  id: number
  label: string | null
  origin: string
  destination: string
  departDate: string // YYYY-MM-DD 去程
  returnDate: string // YYYY-MM-DD 回程
  enabled: boolean
  nextRunAt: number | null // epoch ms
  lastTotal: number | null
  lastOutbound: number | null
  lastInbound: number | null
  lastCheckedAt: number | null
  lastError: string | null
  notifyCooldownUntil: number | null
  /** 官網含稅總價與實測未稅票價的差額；null 代表尚未校正 */
  taxOffset: number | null
  taxCalibratedAt: number | null
  createdAt: number
  updatedAt: number
}

/** 顯示用總價：未稅票價加上已校正的稅費差額 */
export function withTax(fare: number | null, taxOffset: number | null): number | null {
  if (fare === null) return null
  return taxOffset === null ? fare : fare + taxOffset
}

export type TripInput = Pick<Trip, 'origin' | 'destination' | 'departDate' | 'returnDate'> &
  Partial<Pick<Trip, 'label' | 'enabled'>>

export interface PricePoint {
  id: number
  tripId: number
  total: number
  outbound: number
  inbound: number
  currency: string
  observedAt: number
}

export interface Settings {
  crawlEnabled: boolean
  minIntervalSec: number
  maxIntervalSec: number
  /** 降幅達到此金額(TWD)才推播 */
  notifyThreshold: number
  /** 同一 trip 推播後的冷卻秒數 */
  notifyCooldownSec: number
  /** 每月 LINE 推播上限（保守值，低於官方額度） */
  monthlyPushCap: number
}

export interface NotifyUsage {
  month: string // YYYY-MM
  sent: number
  cap: number
}

export interface ApiError {
  error: string
}

/** 固定值 —— 這支 API 本身不接受這些參數，列出來是為了讓意圖明確 */
export const FIXED = {
  adultCount: 1,
  /** 顯示幣別 */
  currency: 'TWD',
  /**
   * 計價幣別。必須明確指定，否則 API 會套用「出發地當地幣別」計價再換算成
   * userCurrency，導致所有境外出發的航段被高估（例如 OKA→TPE 以 JPY 計價
   * 換算後為 1,987，實際 TWD 計價是 1,799）。
   */
  pricingCurrency: 'TWD',
  /** 票價方案：API 回傳的是當日最低價，等同 tigerlight */
  fareFamily: 'tigerlight',
} as const

/** 校正稅金用的請求 */
export interface CalibrateInput {
  /** 你在虎航官網查到的來回含稅總價 */
  officialTotal: number
}
