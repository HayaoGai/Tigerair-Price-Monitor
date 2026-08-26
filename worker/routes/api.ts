import { Hono } from 'hono'
import { STATIONS, STATION_MAP } from '@shared/stations'
import type { Settings } from '@shared/types'
import {
  getSettings,
  getTrip,
  listTrips,
  monthlyPushCount,
  taipeiMonth,
  toPricePoint,
  type Env,
  type PriceRow,
} from '../db'
import { runTick } from '../scheduler'

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

function isValidDate(s: string): boolean {
  if (!DATE_RE.test(s)) return false
  const d = new Date(`${s}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s
}

interface TripBody {
  origin?: unknown
  destination?: unknown
  departDate?: unknown
  returnDate?: unknown
  label?: unknown
  enabled?: unknown
}

interface ValidTrip {
  origin: string
  destination: string
  departDate: string
  returnDate: string
  label: string | null
  enabled: number
}

function validateTrip(b: TripBody): { ok: true; value: ValidTrip } | { ok: false; error: string } {
  const origin = String(b.origin ?? '').toUpperCase()
  const destination = String(b.destination ?? '').toUpperCase()
  const departDate = String(b.departDate ?? '')
  const returnDate = String(b.returnDate ?? '')

  if (!STATION_MAP[origin]) return { ok: false, error: `未知的出發地代碼：${origin || '(空)'}` }
  if (!STATION_MAP[destination]) return { ok: false, error: `未知的目的地代碼：${destination || '(空)'}` }
  if (origin === destination) return { ok: false, error: '出發地與目的地不可相同' }
  if (!isValidDate(departDate)) return { ok: false, error: '去程日期格式須為 YYYY-MM-DD' }
  if (!isValidDate(returnDate)) return { ok: false, error: '回程日期格式須為 YYYY-MM-DD' }
  if (returnDate < departDate) return { ok: false, error: '回程日期不可早於去程日期' }

  const label = b.label === undefined || b.label === null || String(b.label).trim() === ''
    ? null
    : String(b.label).trim().slice(0, 100)

  return {
    ok: true,
    value: { origin, destination, departDate, returnDate, label, enabled: b.enabled === false ? 0 : 1 },
  }
}

export function createApi() {
  const api = new Hono<{ Bindings: Env }>()

  api.get('/stations', (c) => c.json(STATIONS))

  api.get('/trips', async (c) => c.json(await listTrips(c.env.DB)))

  api.post('/trips', async (c) => {
    const parsed = validateTrip(await c.req.json().catch(() => ({})))
    if (!parsed.ok) return c.json({ error: parsed.error }, 400)
    const { origin, destination, departDate, returnDate, label, enabled } = parsed.value
    const now = Date.now()

    const row = await c.env.DB.prepare(
      `INSERT INTO trips (label, origin, destination, depart_date, return_date, enabled,
                          next_run_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    )
      .bind(label, origin, destination, departDate, returnDate, enabled, now, now, now)
      .first<{ id: number }>()

    const trip = await getTrip(c.env.DB, row!.id)
    return c.json(trip, 201)
  })

  api.patch('/trips/:id', async (c) => {
    const id = Number(c.req.param('id'))
    const existing = await getTrip(c.env.DB, id)
    if (!existing) return c.json({ error: '找不到此行程' }, 404)

    const body = (await c.req.json().catch(() => ({}))) as TripBody

    // 只切換開關（不動其他欄位）
    if (Object.keys(body).length === 1 && typeof body.enabled === 'boolean') {
      const now = Date.now()
      await c.env.DB.prepare(
        'UPDATE trips SET enabled = ?, next_run_at = ?, updated_at = ? WHERE id = ?',
      )
        .bind(body.enabled ? 1 : 0, body.enabled ? now : existing.nextRunAt, now, id)
        .run()
      return c.json(await getTrip(c.env.DB, id))
    }

    const parsed = validateTrip({
      origin: body.origin ?? existing.origin,
      destination: body.destination ?? existing.destination,
      departDate: body.departDate ?? existing.departDate,
      returnDate: body.returnDate ?? existing.returnDate,
      label: body.label !== undefined ? body.label : existing.label,
      enabled: body.enabled !== undefined ? body.enabled : existing.enabled,
    })
    if (!parsed.ok) return c.json({ error: parsed.error }, 400)
    const v = parsed.value

    // 行程內容變了就重置價格基準，避免拿舊航線的價格做降價比較
    const tripChanged =
      v.origin !== existing.origin ||
      v.destination !== existing.destination ||
      v.departDate !== existing.departDate ||
      v.returnDate !== existing.returnDate

    // 稅費綁定航線；只改日期時稅費不變，換航線才需要重新校正
    const stationsChanged =
      v.origin !== existing.origin || v.destination !== existing.destination

    const now = Date.now()
    await c.env.DB.prepare(
      `UPDATE trips SET label = ?, origin = ?, destination = ?, depart_date = ?, return_date = ?,
         enabled = ?, next_run_at = ?, updated_at = ?
         ${tripChanged ? ', last_total = NULL, last_outbound = NULL, last_inbound = NULL, last_error = NULL, notify_cooldown_until = NULL' : ''}
         ${stationsChanged ? ', tax_offset = NULL, tax_calibrated_at = NULL' : ''}
       WHERE id = ?`,
    )
      .bind(v.label, v.origin, v.destination, v.departDate, v.returnDate, v.enabled, now, now, id)
      .run()

    if (tripChanged) {
      await c.env.DB.prepare('DELETE FROM price_history WHERE trip_id = ?').bind(id).run()
    }

    return c.json(await getTrip(c.env.DB, id))
  })

  api.delete('/trips/:id', async (c) => {
    const id = Number(c.req.param('id'))
    const res = await c.env.DB.prepare('DELETE FROM trips WHERE id = ?').bind(id).run()
    if (!res.meta.changes) return c.json({ error: '找不到此行程' }, 404)
    await c.env.DB.prepare('DELETE FROM price_history WHERE trip_id = ?').bind(id).run()
    return c.body(null, 204)
  })

  api.get('/trips/:id/history', async (c) => {
    const id = Number(c.req.param('id'))
    const limit = Math.min(Number(c.req.query('limit') ?? 200) || 200, 1000)
    const { results } = await c.env.DB.prepare(
      'SELECT * FROM price_history WHERE trip_id = ? ORDER BY observed_at DESC LIMIT ?',
    )
      .bind(id, limit)
      .all<PriceRow>()
    return c.json(results.map(toPricePoint).reverse())
  })

  /** 手動觸發單一行程的抓取，用於設定完成後立即驗證 */
  api.post('/trips/:id/run', async (c) => {
    const id = Number(c.req.param('id'))
    if (!(await getTrip(c.env.DB, id))) return c.json({ error: '找不到此行程' }, 404)
    const result = await runTick(c.env, { tripId: id })
    return c.json({ result, trip: await getTrip(c.env.DB, id) })
  })

  /**
   * 校正稅金。
   *
   * appDailyPrices 只回傳未稅票價，虎航沒有公開端點提供稅費，唯一有 priceBreakdown
   * 的訂位 session 被 reCAPTCHA 擋住。所幸稅費是每航段的固定金額，不隨票價浮動，
   * 因此讓使用者提供一次官網的含稅總價，當場抓取未稅票價並算出差額存起來即可。
   *
   * 抓取與相減在同一次請求內完成，避免票價在使用者查詢與我方抓取之間變動導致差額失準。
   */
  api.post('/trips/:id/calibrate', async (c) => {
    const id = Number(c.req.param('id'))
    if (!(await getTrip(c.env.DB, id))) return c.json({ error: '找不到此行程' }, 404)

    const body = (await c.req.json().catch(() => ({}))) as { officialTotal?: unknown }
    const officialTotal = Number(body.officialTotal)
    if (!Number.isFinite(officialTotal) || officialTotal <= 0) {
      return c.json({ error: '請提供官網查到的含稅總價' }, 400)
    }

    await runTick(c.env, { tripId: id })
    const trip = await getTrip(c.env.DB, id)
    if (!trip || trip.lastTotal === null) {
      return c.json({ error: trip?.lastError ?? '目前抓不到票價，無法校正' }, 409)
    }

    const taxOffset = Math.round(officialTotal - trip.lastTotal)
    if (taxOffset < 0) {
      return c.json(
        { error: `含稅總價不可低於未稅票價 NT$${trip.lastTotal.toLocaleString('en-US')}` },
        400,
      )
    }

    const now = Date.now()
    await c.env.DB.prepare(
      'UPDATE trips SET tax_offset = ?, tax_calibrated_at = ?, updated_at = ? WHERE id = ?',
    )
      .bind(taxOffset, now, now, id)
      .run()

    return c.json({ trip: await getTrip(c.env.DB, id), fareTotal: trip.lastTotal, taxOffset })
  })

  /** 清除校正，回到只顯示未稅票價 */
  api.delete('/trips/:id/calibrate', async (c) => {
    const id = Number(c.req.param('id'))
    if (!(await getTrip(c.env.DB, id))) return c.json({ error: '找不到此行程' }, 404)
    await c.env.DB.prepare(
      'UPDATE trips SET tax_offset = NULL, tax_calibrated_at = NULL, updated_at = ? WHERE id = ?',
    )
      .bind(Date.now(), id)
      .run()
    return c.json(await getTrip(c.env.DB, id))
  })

  api.get('/settings', async (c) => c.json(await getSettings(c.env.DB)))

  api.patch('/settings', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as Partial<Settings>
    const cur = await getSettings(c.env.DB)

    const next: Settings = {
      crawlEnabled: body.crawlEnabled ?? cur.crawlEnabled,
      minIntervalSec: Math.max(60, Number(body.minIntervalSec ?? cur.minIntervalSec)),
      maxIntervalSec: Math.max(60, Number(body.maxIntervalSec ?? cur.maxIntervalSec)),
      notifyThreshold: Math.max(0, Number(body.notifyThreshold ?? cur.notifyThreshold)),
      notifyCooldownSec: Math.max(0, Number(body.notifyCooldownSec ?? cur.notifyCooldownSec)),
      monthlyPushCap: Math.max(1, Number(body.monthlyPushCap ?? cur.monthlyPushCap)),
    }
    if (next.maxIntervalSec < next.minIntervalSec) {
      return c.json({ error: '間隔上限不可小於下限' }, 400)
    }

    await c.env.DB.prepare(
      `UPDATE settings SET crawl_enabled = ?, min_interval_sec = ?, max_interval_sec = ?,
         notify_threshold = ?, notify_cooldown_sec = ?, monthly_push_cap = ? WHERE id = 1`,
    )
      .bind(
        next.crawlEnabled ? 1 : 0,
        next.minIntervalSec,
        next.maxIntervalSec,
        next.notifyThreshold,
        next.notifyCooldownSec,
        next.monthlyPushCap,
      )
      .run()

    return c.json(next)
  })

  /** LINE 每月推播用量 —— UI 用來提示是否逼近免費額度 */
  api.get('/notify/usage', async (c) => {
    const settings = await getSettings(c.env.DB)
    const month = taipeiMonth()
    return c.json({
      month,
      sent: await monthlyPushCount(c.env.DB, month),
      cap: settings.monthlyPushCap,
      configured: Boolean(c.env.LINE_CHANNEL_ACCESS_TOKEN && c.env.LINE_USER_ID),
    })
  })

  return api
}
