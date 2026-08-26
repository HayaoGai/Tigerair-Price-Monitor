import type { Trip } from '@shared/types'
import { getSettings, toTrip, type Env, type TripRow } from './db'
import { pushPriceDrops, type PriceDrop } from './notify/line'
import { ScrapeError } from './scrapers/types'
import { TigerairScraper } from './scrapers/tigerair'

/**
 * 每個 cron tick 最多處理幾組行程。
 * appDailyPrices 單日回應僅約 117 bytes，解析成本趨近於零，
 * 這個上限主要是為了讓對方 API 的請求平均分散，而非 CPU 限制。
 */
const MAX_TRIPS_PER_TICK = 5

/** 回傳 [minSec, maxSec] 之間的隨機毫秒數 —— 讓每組行程各自帶不同的抖動 */
function jitterMs(minSec: number, maxSec: number): number {
  const lo = Math.min(minSec, maxSec)
  const hi = Math.max(minSec, maxSec)
  return Math.round((lo + Math.random() * (hi - lo)) * 1000)
}

export interface CrawlOutcome {
  tripId: number
  status: 'unchanged' | 'changed' | 'first' | 'unavailable' | 'error'
  total?: number
  previousTotal?: number | null
  message?: string
}

export interface TickResult {
  checked: number
  outcomes: CrawlOutcome[]
  drops: number
  pushed: PushSummary
}

export type PushSummary =
  | { attempted: false }
  | { attempted: true; ok: true }
  | { attempted: true; ok: false; reason: string; detail?: string }

/** 抓取單一行程的去回程價格，更新 D1，並回報是否構成「降價」 */
async function crawlTrip(
  env: Env,
  trip: Trip,
  scraper: TigerairScraper,
  opts: { threshold: number; cooldownSec: number; nextRunAt: number },
): Promise<{ outcome: CrawlOutcome; drop?: PriceDrop }> {
  const now = Date.now()

  let outbound: number | null
  let inbound: number | null
  try {
    // 去程與回程是兩次獨立查詢；併發送出，總延遲約等於單次
    ;[outbound, inbound] = await Promise.all([
      scraper.priceOn(trip.origin, trip.destination, trip.departDate),
      scraper.priceOn(trip.destination, trip.origin, trip.returnDate),
    ])
  } catch (err) {
    const message = err instanceof ScrapeError ? err.message : String(err)
    await env.DB.prepare(
      'UPDATE trips SET last_checked_at = ?, last_error = ?, next_run_at = ?, updated_at = ? WHERE id = ?',
    )
      .bind(now, message.slice(0, 300), opts.nextRunAt, now, trip.id)
      .run()
    return { outcome: { tripId: trip.id, status: 'error', message } }
  }

  // amount 為 0 時 scraper 已轉成 null：當日無可售機位，或該航線不存在
  if (outbound === null || inbound === null) {
    const which = [outbound === null ? '去程' : null, inbound === null ? '回程' : null]
      .filter(Boolean)
      .join('、')
    const message = `${which}當日無可售價格`
    await env.DB.prepare(
      'UPDATE trips SET last_checked_at = ?, last_error = ?, next_run_at = ?, updated_at = ? WHERE id = ?',
    )
      .bind(now, message, opts.nextRunAt, now, trip.id)
      .run()
    return { outcome: { tripId: trip.id, status: 'unavailable', message } }
  }

  const total = outbound + inbound
  const previousTotal = trip.lastTotal
  const changed = previousTotal === null || total !== previousTotal

  const statements: D1PreparedStatement[] = [
    env.DB.prepare(
      `UPDATE trips SET last_total = ?, last_outbound = ?, last_inbound = ?,
         last_checked_at = ?, last_error = NULL, next_run_at = ?, updated_at = ?
       WHERE id = ?`,
    ).bind(total, outbound, inbound, now, opts.nextRunAt, now, trip.id),
  ]

  // 漲跌都寫入歷史，讓 UI 的折線圖完整；只有降價會觸發推播
  if (changed) {
    statements.push(
      env.DB.prepare(
        `INSERT INTO price_history (trip_id, total, outbound, inbound, currency, observed_at)
         VALUES (?, ?, ?, ?, 'TWD', ?)`,
      ).bind(trip.id, total, outbound, inbound, now),
    )
  }

  const isDrop =
    previousTotal !== null &&
    total <= previousTotal - opts.threshold &&
    (trip.notifyCooldownUntil === null || now >= trip.notifyCooldownUntil)

  if (isDrop) {
    statements.push(
      env.DB.prepare('UPDATE trips SET notify_cooldown_until = ? WHERE id = ?').bind(
        now + opts.cooldownSec * 1000,
        trip.id,
      ),
    )
  }

  await env.DB.batch(statements)

  const outcome: CrawlOutcome = {
    tripId: trip.id,
    status: previousTotal === null ? 'first' : changed ? 'changed' : 'unchanged',
    total,
    previousTotal,
  }

  return {
    outcome,
    drop: isDrop
      ? { trip, oldTotal: previousTotal as number, newTotal: total, outbound, inbound }
      : undefined,
  }
}

/**
 * cron 每分鐘呼叫一次。實際抓取與否，取決於每組行程各自的 next_run_at
 * （上次抓完後排到 4~6 分鐘後的隨機時點）。
 */
export async function runTick(env: Env, force?: { tripId: number }): Promise<TickResult> {
  const settings = await getSettings(env.DB)
  const scraper = new TigerairScraper()

  let rows: TripRow[]
  if (force) {
    const one = await env.DB.prepare('SELECT * FROM trips WHERE id = ?')
      .bind(force.tripId)
      .first<TripRow>()
    rows = one ? [one] : []
  } else {
    if (!settings.crawlEnabled) {
      return { checked: 0, outcomes: [], drops: 0, pushed: { attempted: false } }
    }
    const res = await env.DB.prepare(
      `SELECT * FROM trips
        WHERE enabled = 1 AND (next_run_at IS NULL OR next_run_at <= ?)
        ORDER BY next_run_at IS NOT NULL, next_run_at ASC
        LIMIT ?`,
    )
      .bind(Date.now(), MAX_TRIPS_PER_TICK)
      .all<TripRow>()
    rows = res.results
  }

  const outcomes: CrawlOutcome[] = []
  const drops: PriceDrop[] = []

  for (const row of rows) {
    const trip = toTrip(row)
    const { outcome, drop } = await crawlTrip(env, trip, scraper, {
      threshold: settings.notifyThreshold,
      cooldownSec: settings.notifyCooldownSec,
      nextRunAt: Date.now() + jitterMs(settings.minIntervalSec, settings.maxIntervalSec),
    })
    outcomes.push(outcome)
    if (drop) drops.push(drop)
  }

  // 本次 tick 的所有降價聚合為單一則推播
  let pushed: PushSummary = { attempted: false }
  if (drops.length > 0) {
    const result = await pushPriceDrops(env, drops, settings.monthlyPushCap)
    pushed = result.ok
      ? { attempted: true, ok: true }
      : { attempted: true, ok: false, reason: result.reason, detail: result.detail }
  }

  return { checked: rows.length, outcomes, drops: drops.length, pushed }
}
