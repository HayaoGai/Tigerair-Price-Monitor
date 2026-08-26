import type { PricePoint, Settings, Trip } from '@shared/types'

export interface Env {
  DB: D1Database
  ASSETS: Fetcher
  LINE_CHANNEL_ACCESS_TOKEN?: string
  LINE_USER_ID?: string
  ACCESS_TEAM_DOMAIN?: string
  ACCESS_AUD?: string
}

/** 以台北時區計算的 YYYY-MM，用於 LINE 每月額度歸零 */
export function taipeiMonth(at: number = Date.now()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Taipei',
    year: 'numeric',
    month: '2-digit',
  })
    .format(new Date(at))
    .slice(0, 7)
}

export interface TripRow {
  id: number
  label: string | null
  origin: string
  destination: string
  depart_date: string
  return_date: string
  enabled: number
  next_run_at: number | null
  last_total: number | null
  last_outbound: number | null
  last_inbound: number | null
  last_checked_at: number | null
  last_error: string | null
  notify_cooldown_until: number | null
  tax_offset: number | null
  tax_calibrated_at: number | null
  created_at: number
  updated_at: number
}

export function toTrip(r: TripRow): Trip {
  return {
    id: r.id,
    label: r.label,
    origin: r.origin,
    destination: r.destination,
    departDate: r.depart_date,
    returnDate: r.return_date,
    enabled: r.enabled === 1,
    nextRunAt: r.next_run_at,
    lastTotal: r.last_total,
    lastOutbound: r.last_outbound,
    lastInbound: r.last_inbound,
    lastCheckedAt: r.last_checked_at,
    lastError: r.last_error,
    notifyCooldownUntil: r.notify_cooldown_until,
    taxOffset: r.tax_offset,
    taxCalibratedAt: r.tax_calibrated_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

export interface PriceRow {
  id: number
  trip_id: number
  total: number
  outbound: number
  inbound: number
  currency: string
  observed_at: number
}

export function toPricePoint(r: PriceRow): PricePoint {
  return {
    id: r.id,
    tripId: r.trip_id,
    total: r.total,
    outbound: r.outbound,
    inbound: r.inbound,
    currency: r.currency,
    observedAt: r.observed_at,
  }
}

export async function listTrips(db: D1Database): Promise<Trip[]> {
  const { results } = await db
    .prepare('SELECT * FROM trips ORDER BY enabled DESC, depart_date ASC, id ASC')
    .all<TripRow>()
  return results.map(toTrip)
}

export async function getTrip(db: D1Database, id: number): Promise<Trip | null> {
  const row = await db.prepare('SELECT * FROM trips WHERE id = ?').bind(id).first<TripRow>()
  return row ? toTrip(row) : null
}

export async function getSettings(db: D1Database): Promise<Settings> {
  const r = await db.prepare('SELECT * FROM settings WHERE id = 1').first<{
    crawl_enabled: number
    min_interval_sec: number
    max_interval_sec: number
    notify_threshold: number
    notify_cooldown_sec: number
    monthly_push_cap: number
  }>()
  return {
    crawlEnabled: (r?.crawl_enabled ?? 1) === 1,
    minIntervalSec: r?.min_interval_sec ?? 240,
    maxIntervalSec: r?.max_interval_sec ?? 360,
    notifyThreshold: r?.notify_threshold ?? 100,
    notifyCooldownSec: r?.notify_cooldown_sec ?? 1800,
    monthlyPushCap: r?.monthly_push_cap ?? 180,
  }
}

export async function monthlyPushCount(db: D1Database, month = taipeiMonth()): Promise<number> {
  const r = await db
    .prepare('SELECT COUNT(*) AS n FROM notify_log WHERE month = ?')
    .bind(month)
    .first<{ n: number }>()
  return r?.n ?? 0
}
