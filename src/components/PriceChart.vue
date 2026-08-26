<script setup lang="ts">
import { computed } from 'vue'
import type { PricePoint } from '@shared/types'

const props = defineProps<{ points: PricePoint[]; height?: number }>()

const W = 800
const H = computed(() => props.height ?? 260)
const PAD = { top: 16, right: 16, bottom: 28, left: 56 }

interface Plot {
  d: string
  area: string
  dots: Array<{ x: number; y: number; p: PricePoint }>
  yTicks: Array<{ y: number; label: string }>
  xTicks: Array<{ x: number; label: string }>
  min: number
  max: number
}

const money = (n: number) => n.toLocaleString('en-US')

const fmtTime = (at: number) =>
  new Intl.DateTimeFormat('zh-TW', {
    timeZone: 'Asia/Taipei',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(at))

const plot = computed<Plot | null>(() => {
  const pts = props.points
  if (pts.length === 0) return null

  const innerW = W - PAD.left - PAD.right
  const innerH = H.value - PAD.top - PAD.bottom

  const values = pts.map((p) => p.total)
  const rawMin = Math.min(...values)
  const rawMax = Math.max(...values)
  // 上下各留 8% 空間，單一數值時給固定跨距避免除以零
  const span = rawMax - rawMin || Math.max(rawMax * 0.1, 100)
  const min = rawMin - span * 0.08
  const max = rawMax + span * 0.08

  const x = (i: number) => PAD.left + (pts.length === 1 ? innerW / 2 : (i / (pts.length - 1)) * innerW)
  const y = (v: number) => PAD.top + innerH - ((v - min) / (max - min)) * innerH

  const dots = pts.map((p, i) => ({ x: x(i), y: y(p.total), p }))
  const d = dots.map((pt, i) => `${i === 0 ? 'M' : 'L'}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(' ')
  const area = `${d} L${dots[dots.length - 1].x.toFixed(1)},${(PAD.top + innerH).toFixed(1)} L${dots[0].x.toFixed(1)},${(PAD.top + innerH).toFixed(1)} Z`

  const yTicks = Array.from({ length: 4 }, (_, i) => {
    const v = min + ((max - min) * i) / 3
    return { y: y(v), label: money(Math.round(v)) }
  })

  const xIdx =
    pts.length <= 4
      ? pts.map((_, i) => i)
      : [0, Math.floor((pts.length - 1) / 3), Math.floor(((pts.length - 1) * 2) / 3), pts.length - 1]
  const xTicks = [...new Set(xIdx)].map((i) => ({ x: x(i), label: fmtTime(pts[i].observedAt) }))

  return { d, area, dots, yTicks, xTicks, min: rawMin, max: rawMax }
})
</script>

<template>
  <div v-if="!plot" class="text-center q-py-xl tam-muted text-caption">
    尚無價格變動紀錄。系統只在總價改變時寫入一筆，所以剛建立的行程會是空的。
  </div>

  <div v-else class="chart-wrap">
    <svg :viewBox="`0 0 ${W} ${H}`" preserveAspectRatio="none" class="chart">
      <defs>
        <linearGradient id="tam-area" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#f26522" stop-opacity="0.28" />
          <stop offset="100%" stop-color="#f26522" stop-opacity="0" />
        </linearGradient>
      </defs>

      <g class="grid">
        <line
          v-for="t in plot.yTicks"
          :key="`gy-${t.y}`"
          :x1="PAD.left"
          :x2="W - PAD.right"
          :y1="t.y"
          :y2="t.y"
        />
      </g>

      <path :d="plot.area" fill="url(#tam-area)" />
      <path :d="plot.d" class="line" />

      <circle v-for="(dt, i) in plot.dots" :key="`d-${i}`" :cx="dt.x" :cy="dt.y" r="3" class="dot">
        <title>{{ fmtTime(dt.p.observedAt) }} — NT${{ money(dt.p.total) }}</title>
      </circle>

      <g class="axis">
        <text v-for="t in plot.yTicks" :key="`ty-${t.y}`" :x="PAD.left - 8" :y="t.y + 4" text-anchor="end">
          {{ t.label }}
        </text>
        <text v-for="t in plot.xTicks" :key="`tx-${t.x}`" :x="t.x" :y="H - 8" text-anchor="middle">
          {{ t.label }}
        </text>
      </g>
    </svg>

    <div class="row q-gutter-md justify-center q-mt-sm text-caption tam-mono">
      <span class="tam-down">最低 NT${{ money(plot.min) }}</span>
      <span class="tam-up">最高 NT${{ money(plot.max) }}</span>
      <span class="tam-muted">{{ plot.dots.length }} 筆變動</span>
    </div>
  </div>
</template>

<style scoped>
.chart-wrap {
  width: 100%;
}

.chart {
  width: 100%;
  height: auto;
  display: block;
  overflow: visible;
}

.grid line {
  stroke: var(--tam-border);
  stroke-width: 1;
}

.line {
  fill: none;
  stroke: var(--tam-accent);
  stroke-width: 2;
  stroke-linejoin: round;
  stroke-linecap: round;
}

.dot {
  fill: var(--tam-bg);
  stroke: var(--tam-accent);
  stroke-width: 2;
}

.axis text {
  fill: var(--tam-muted);
  font-size: 11px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
}
</style>
