import { stationLabel } from '@shared/stations'
import type { Trip } from '@shared/types'
import { taipeiMonth, type Env } from '../db'

const PUSH_URL = 'https://api.line.me/v2/bot/message/push'
const BOOKING_URL = 'https://booking.tigerairtw.com/zh-TW/index'

const ORANGE = '#F26522'
const PANEL = '#1A1D26'
const GREEN = '#4ADE80'
const MUTED = '#8A94A6'

export interface PriceDrop {
  trip: Trip
  /** 以下皆為實測的未稅票價；顯示時才加上 trip.taxOffset */
  oldTotal: number
  newTotal: number
  outbound: number
  inbound: number
}

const money = (n: number) => n.toLocaleString('en-US')

/**
 * 把本次 tick 內的所有降價聚合成「一則」推播。
 * LINE 免費方案每月推播額度有限（約 200 則），聚合是守住額度的關鍵手段。
 */
export function buildFlexMessage(drops: PriceDrop[]) {
  const title = drops.length === 1 ? '機票降價了' : `${drops.length} 組行程降價了`

  const body: Record<string, unknown>[] = []
  drops.forEach((d, i) => {
    if (i > 0) body.push({ type: 'separator', margin: 'lg', color: '#2A2F3D' })

    // 稅費為每航段固定值，校正後才是官網的含稅總價；未校正則明示為未稅
    const tax = d.trip.taxOffset
    const newShown = tax === null ? d.newTotal : d.newTotal + tax
    const oldShown = tax === null ? d.oldTotal : d.oldTotal + tax

    const route = `${stationLabel(d.trip.origin)} ⇄ ${stationLabel(d.trip.destination)}`
    const lines: Record<string, unknown>[] = [
      { type: 'text', text: d.trip.label || route, weight: 'bold', size: 'md', color: '#FFFFFF', wrap: true },
    ]
    if (d.trip.label) {
      lines.push({ type: 'text', text: route, size: 'xs', color: MUTED, wrap: true })
    }
    lines.push(
      {
        type: 'text',
        text: `${d.trip.departDate} 去 · ${d.trip.returnDate} 回`,
        size: 'xs',
        color: MUTED,
      },
      {
        type: 'box',
        layout: 'baseline',
        margin: 'md',
        contents: [
          { type: 'text', text: `NT$${money(newShown)}`, weight: 'bold', size: 'xl', color: GREEN, flex: 0 },
          { type: 'text', text: `  ↓ ${money(oldShown - newShown)}`, size: 'sm', color: GREEN, flex: 0 },
        ],
      },
      {
        type: 'text',
        text:
          tax === null
            ? `原價 NT$${money(oldShown)}（未稅）　去程 ${money(d.outbound)} / 回程 ${money(d.inbound)}`
            : `原價 NT$${money(oldShown)}　含稅 ${money(tax)}　票價 ${money(d.outbound)} + ${money(d.inbound)}`,
        size: 'xs',
        color: MUTED,
        wrap: true,
      },
    )

    body.push({
      type: 'box',
      layout: 'vertical',
      margin: i > 0 ? 'lg' : 'none',
      spacing: 'xs',
      contents: lines,
    })
  })

  return {
    type: 'flex',
    altText: `${title}：${drops
      .map((d) => `NT$${money(d.trip.taxOffset === null ? d.newTotal : d.newTotal + d.trip.taxOffset)}`)
      .join('、')}`,
    contents: {
      type: 'bubble',
      header: {
        type: 'box',
        layout: 'vertical',
        paddingAll: 'md',
        contents: [{ type: 'text', text: title, weight: 'bold', color: '#FFFFFF', size: 'lg' }],
      },
      body: { type: 'box', layout: 'vertical', paddingAll: 'lg', contents: body },
      footer: {
        type: 'box',
        layout: 'vertical',
        paddingAll: 'md',
        contents: [
          {
            type: 'button',
            style: 'primary',
            color: ORANGE,
            height: 'sm',
            action: { type: 'uri', label: '前往虎航訂位', uri: BOOKING_URL },
          },
        ],
      },
      styles: {
        header: { backgroundColor: ORANGE },
        body: { backgroundColor: PANEL },
        footer: { backgroundColor: PANEL },
      },
    },
  }
}

export type PushResult =
  | { ok: true }
  | { ok: false; reason: 'not_configured' | 'quota_exceeded' | 'api_error'; detail?: string }

export async function pushPriceDrops(
  env: Env,
  drops: PriceDrop[],
  cap: number,
): Promise<PushResult> {
  if (drops.length === 0) return { ok: true }
  if (!env.LINE_CHANNEL_ACCESS_TOKEN || !env.LINE_USER_ID) {
    return { ok: false, reason: 'not_configured' }
  }

  const month = taipeiMonth()
  const used = await env.DB.prepare('SELECT COUNT(*) AS n FROM notify_log WHERE month = ?')
    .bind(month)
    .first<{ n: number }>()
  if ((used?.n ?? 0) >= cap) return { ok: false, reason: 'quota_exceeded' }

  const res = await fetch(PUSH_URL, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${env.LINE_CHANNEL_ACCESS_TOKEN}`,
    },
    body: JSON.stringify({ to: env.LINE_USER_ID, messages: [buildFlexMessage(drops)] }),
    signal: AbortSignal.timeout(10_000),
  })

  if (!res.ok) {
    const detail = await res.text().catch(() => '')
    return { ok: false, reason: 'api_error', detail: `HTTP ${res.status} ${detail.slice(0, 200)}` }
  }

  const summary = drops
    .map((d) => `${d.trip.origin}-${d.trip.destination} ${d.oldTotal}→${d.newTotal}`)
    .join('; ')
  await env.DB.prepare('INSERT INTO notify_log (month, trip_ids, summary, sent_at) VALUES (?, ?, ?, ?)')
    .bind(month, JSON.stringify(drops.map((d) => d.trip.id)), summary, Date.now())
    .run()

  return { ok: true }
}
