<script setup lang="ts">
import { computed } from 'vue'
import { stationLabel } from '@shared/stations'
import { withTax, type Trip } from '@shared/types'

const props = defineProps<{ trip: Trip; busy: boolean }>()
const emit = defineEmits<{
  toggle: [boolean]
  edit: []
  remove: []
  run: []
  history: []
  calibrate: []
}>()

const money = (n: number) => n.toLocaleString('en-US')

/** appDailyPrices 只給未稅票價；校正過才是官網的含稅總價 */
const displayTotal = computed(() => withTax(props.trip.lastTotal, props.trip.taxOffset))
const isTaxInclusive = computed(() => props.trip.taxOffset !== null)

const route = computed(
  () => `${stationLabel(props.trip.origin)} ⇄ ${stationLabel(props.trip.destination)}`,
)

const nextRunText = computed(() => {
  const t = props.trip
  if (!t.enabled) return '已停用'
  if (t.nextRunAt === null) return '等待首次抓取'
  const diff = t.nextRunAt - Date.now()
  if (diff <= 0) return '即將抓取'
  const min = Math.floor(diff / 60000)
  const sec = Math.floor((diff % 60000) / 1000)
  return min > 0 ? `約 ${min} 分 ${sec} 秒後` : `約 ${sec} 秒後`
})

const lastCheckedText = computed(() => {
  const at = props.trip.lastCheckedAt
  if (at === null) return '尚未抓取'
  return new Intl.DateTimeFormat('zh-TW', {
    timeZone: 'Asia/Taipei',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(at))
})
</script>

<template>
  <div class="tam-panel q-pa-md" :class="{ 'trip-off': !trip.enabled }">
    <div class="row items-start no-wrap">
      <div class="col">
        <div class="text-subtitle2 text-weight-bold">{{ trip.label || route }}</div>
        <div v-if="trip.label" class="text-caption tam-muted">{{ route }}</div>
        <div class="text-caption tam-muted q-mt-xs tam-mono">
          {{ trip.departDate }} 去 · {{ trip.returnDate }} 回
        </div>
      </div>

      <q-toggle
        :model-value="trip.enabled"
        color="primary"
        dense
        @update:model-value="emit('toggle', $event)"
      >
        <q-tooltip>{{ trip.enabled ? '停止監控此行程' : '開始監控此行程' }}</q-tooltip>
      </q-toggle>
    </div>

    <q-separator class="q-my-md" :dark="true" />

    <div class="row items-end no-wrap">
      <div class="col">
        <template v-if="trip.lastTotal !== null">
          <div class="row items-center q-gutter-xs">
            <div class="tam-price tam-mono">NT${{ money(displayTotal ?? 0) }}</div>
            <q-badge v-if="!isTaxInclusive" color="warning" text-color="dark" label="未稅" />
          </div>
          <div class="text-caption tam-muted tam-mono q-mt-xs">
            票價 {{ money(trip.lastOutbound ?? 0) }} + {{ money(trip.lastInbound ?? 0) }}
            <template v-if="isTaxInclusive"> · 稅費 {{ money(trip.taxOffset ?? 0) }}</template>
          </div>
        </template>
        <template v-else>
          <div class="tam-price tam-mono tam-muted">—</div>
          <div class="text-caption tam-muted q-mt-xs">尚無價格資料</div>
        </template>
      </div>

      <div class="text-right">
        <div class="text-caption tam-muted">
          <q-icon name="schedule" size="14px" /> {{ nextRunText }}
        </div>
        <div class="text-caption tam-muted q-mt-xs">最後檢查 {{ lastCheckedText }}</div>
      </div>
    </div>

    <q-banner v-if="trip.lastError" dense class="q-mt-md error-banner">
      <template #avatar><q-icon name="warning" color="warning" size="18px" /></template>
      <span class="text-caption">{{ trip.lastError }}</span>
    </q-banner>

    <div class="row q-gutter-xs q-mt-md justify-end">
      <q-btn
        flat
        dense
        no-caps
        size="sm"
        :color="isTaxInclusive ? 'grey-5' : 'warning'"
        icon="receipt_long"
        :label="isTaxInclusive ? '稅金' : '校正稅金'"
        @click="emit('calibrate')"
      >
        <q-tooltip>
          {{
            isTaxInclusive
              ? `已校正：稅費 NT$${money(trip.taxOffset ?? 0)}`
              : '虎航 API 只給未稅票價，校正一次即可顯示官網的含稅總價'
          }}
        </q-tooltip>
      </q-btn>
      <q-btn
        flat
        dense
        no-caps
        size="sm"
        color="grey-5"
        icon="show_chart"
        label="歷史"
        @click="emit('history')"
      />
      <q-btn
        flat
        dense
        no-caps
        size="sm"
        color="grey-5"
        icon="refresh"
        label="立即抓取"
        :loading="busy"
        @click="emit('run')"
      />
      <q-btn flat dense size="sm" color="grey-5" icon="edit" @click="emit('edit')">
        <q-tooltip>編輯</q-tooltip>
      </q-btn>
      <q-btn flat dense size="sm" color="grey-7" icon="delete_outline" @click="emit('remove')">
        <q-tooltip>刪除</q-tooltip>
      </q-btn>
    </div>
  </div>
</template>

<style scoped>
.trip-off {
  opacity: 0.55;
}

.error-banner {
  background: rgba(251, 191, 36, 0.08);
  border: 1px solid rgba(251, 191, 36, 0.25);
  border-radius: 8px;
  padding: 6px 10px;
}
</style>
