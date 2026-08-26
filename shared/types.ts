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
  createdAt: number
  updatedAt: number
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
  currency: 'TWD',
  /** 票價方案：API 回傳的是當日最低價，等同 tigerlight */
  fareFamily: 'tigerlight',
} as const
