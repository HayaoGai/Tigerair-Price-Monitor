<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useQuasar } from 'quasar'
import { useRoute, useRouter } from 'vue-router'
import { stationLabel } from '@shared/stations'
import type { PricePoint } from '@shared/types'
import { api } from '@/api/client'
import { useMonitorStore } from '@/stores/monitor'
import PriceChart from '@/components/PriceChart.vue'

const route = useRoute()
const router = useRouter()
const store = useMonitorStore()
const $q = useQuasar()

const tripId = computed(() => Number(route.params.id))
const rawPoints = ref<PricePoint[]>([])
const loading = ref(true)

const trip = computed(() => store.trips.find((t) => t.id === tripId.value) ?? null)

/** 歷史紀錄存的是未稅票價；稅費為固定值，顯示時整條曲線一起平移 */
const taxOffset = computed(() => trip.value?.taxOffset ?? null)
const isTaxInclusive = computed(() => taxOffset.value !== null)
const points = computed<PricePoint[]>(() =>
  taxOffset.value === null
    ? rawPoints.value
    : rawPoints.value.map((p) => ({ ...p, total: p.total + taxOffset.value! })),
)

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

/** 由新到舊，附上與前一筆的差額 */
const rows = computed(() =>
  [...points.value].reverse().map((p, i, arr) => {
    const prev = arr[i + 1]
    return { ...p, diff: prev ? p.total - prev.total : null }
  }),
)

onMounted(async () => {
  try {
    if (store.trips.length === 0) await store.loadAll()
    rawPoints.value = await api.history(tripId.value)
  } catch (err) {
    $q.notify({ type: 'negative', message: err instanceof Error ? err.message : '載入失敗' })
  } finally {
    loading.value = false
  }
})
</script>

<template>
  <q-page class="q-pa-md" style="max-width: 1100px; margin: 0 auto">
    <div class="row items-center q-gutter-sm q-mb-md">
      <q-btn flat dense round icon="arrow_back" color="grey-5" @click="router.push({ name: 'trips' })" />
      <div>
        <div class="text-subtitle1 text-weight-bold">
          {{ trip ? trip.label || `${stationLabel(trip.origin)} ⇄ ${stationLabel(trip.destination)}` : '價格歷史' }}
        </div>
        <div v-if="trip" class="text-caption tam-muted tam-mono">
          {{ trip.departDate }} 去 · {{ trip.returnDate }} 回
          <span v-if="isTaxInclusive"> · 含稅 {{ money(taxOffset ?? 0) }}</span>
          <span v-else class="text-warning"> · 未稅</span>
        </div>
      </div>
    </div>

    <div class="tam-panel q-pa-md">
      <div v-if="loading" class="row justify-center q-py-xl">
        <q-spinner color="primary" size="28px" />
      </div>
      <PriceChart v-else :points="points" />
    </div>

    <div v-if="!loading && rows.length > 0" class="tam-panel q-mt-md">
      <q-markup-table flat dark separator="horizontal" class="bg-transparent">
        <thead>
          <tr>
            <th class="text-left">時間</th>
            <th class="text-right">總價</th>
            <th class="text-right">變動</th>
            <th class="text-right">去程</th>
            <th class="text-right">回程</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="r in rows" :key="r.id">
            <td class="text-left tam-mono text-caption">{{ fmtTime(r.observedAt) }}</td>
            <td class="text-right tam-mono text-weight-bold">NT${{ money(r.total) }}</td>
            <td class="text-right tam-mono">
              <span v-if="r.diff === null" class="tam-muted">—</span>
              <span v-else-if="r.diff < 0" class="tam-down">↓ {{ money(-r.diff) }}</span>
              <span v-else class="tam-up">↑ {{ money(r.diff) }}</span>
            </td>
            <td class="text-right tam-mono tam-muted">{{ money(r.outbound) }}</td>
            <td class="text-right tam-mono tam-muted">{{ money(r.inbound) }}</td>
          </tr>
        </tbody>
      </q-markup-table>
    </div>
  </q-page>
</template>
