<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { stationLabel } from '@shared/stations'
import type { Trip } from '@shared/types'

const props = defineProps<{ modelValue: boolean; trip: Trip | null; busy: boolean }>()
const emit = defineEmits<{
  'update:modelValue': [boolean]
  submit: [number]
  clear: []
}>()

const officialTotal = ref<number | null>(null)
const touched = ref(false)

watch(
  () => props.modelValue,
  (open) => {
    if (!open) return
    officialTotal.value = null
    touched.value = false
  },
)

const money = (n: number) => n.toLocaleString('en-US')

const bookingUrl = computed(() => 'https://booking.tigerairtw.com/zh-TW/index')

const errorMessage = computed(() => {
  if (!touched.value) return ''
  const v = officialTotal.value
  if (v === null || !Number.isFinite(v) || v <= 0) return '請輸入官網查到的含稅總價'
  if (props.trip?.lastTotal !== null && props.trip !== null && v < props.trip.lastTotal!) {
    return `不可低於目前未稅票價 NT$${money(props.trip.lastTotal!)}`
  }
  return ''
})

/** 即時預覽算出來的稅費，讓使用者輸入時就能確認數字合理 */
const previewTax = computed(() => {
  const v = officialTotal.value
  const fare = props.trip?.lastTotal
  if (v === null || !Number.isFinite(v) || fare === null || fare === undefined) return null
  const tax = Math.round(v - fare)
  return tax >= 0 ? tax : null
})

function submit() {
  touched.value = true
  if (errorMessage.value || officialTotal.value === null) return
  emit('submit', officialTotal.value)
}
</script>

<template>
  <q-dialog
    :model-value="props.modelValue"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <q-card v-if="trip" style="width: 460px; max-width: 92vw; background: var(--tam-panel)">
      <q-card-section class="q-pb-none">
        <div class="text-subtitle1 text-weight-bold">校正稅金</div>
        <div class="text-caption tam-muted q-mt-xs">
          {{ trip.label || `${stationLabel(trip.origin)} ⇄ ${stationLabel(trip.destination)}` }}
          · {{ trip.departDate }} 去 · {{ trip.returnDate }} 回
        </div>
      </q-card-section>

      <q-card-section>
        <q-banner dense class="info-banner q-mb-md">
          <template #avatar><q-icon name="info" color="info" size="18px" /></template>
          <div class="text-caption">
            虎航的票價 API 只提供<strong>未稅</strong>票價，沒有任何公開端點能取得稅費。
            由於稅費是每航段的固定金額、不隨票價浮動，只要校正一次，之後就會一直正確。
          </div>
        </q-banner>

        <div class="text-caption tam-muted q-mb-sm">
          1. 到
          <a :href="bookingUrl" target="_blank" rel="noopener" class="link">虎航官網</a>
          查同樣的行程（1 人、TWD、最便宜方案）<br />
          2. 把查到的<strong>來回含稅總價</strong>填在下面
        </div>

        <q-input
          v-model.number="officialTotal"
          type="number"
          label="官網含稅總價 (TWD)"
          placeholder="例：5143"
          dense
          outlined
          autofocus
          min="1"
          :error="Boolean(errorMessage)"
          :error-message="errorMessage"
          @blur="touched = true"
          @keyup.enter="submit"
        >
          <template #prepend><q-icon name="receipt_long" size="18px" /></template>
        </q-input>

        <div class="calc q-mt-md">
          <div class="row justify-between text-caption">
            <span class="tam-muted">目前未稅票價</span>
            <span class="tam-mono">
              {{ trip.lastTotal === null ? '尚未抓取' : `NT$${money(trip.lastTotal)}` }}
            </span>
          </div>
          <div class="row justify-between text-caption q-mt-xs">
            <span class="tam-muted">推算稅費</span>
            <span class="tam-mono" :class="previewTax !== null ? 'text-warning' : 'tam-muted'">
              {{ previewTax === null ? '—' : `NT$${money(previewTax)}` }}
            </span>
          </div>
        </div>

        <div class="text-caption tam-muted q-mt-md">
          按下確認時會即時重新抓一次票價再相減，因此不會因為你查詢與系統抓取的時間差而算錯。
        </div>
      </q-card-section>

      <q-card-actions align="right" class="q-px-md q-pb-md">
        <q-btn
          v-if="trip.taxOffset !== null"
          flat
          no-caps
          dense
          label="清除校正"
          color="grey-6"
          @click="emit('clear')"
        />
        <q-space />
        <q-btn v-close-popup flat label="取消" color="grey-6" />
        <q-btn unelevated label="確認" color="primary" :loading="busy" @click="submit" />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>

<style scoped>
.info-banner {
  background: rgba(96, 165, 250, 0.08);
  border: 1px solid rgba(96, 165, 250, 0.25);
  border-radius: 8px;
  padding: 8px 10px;
}

.calc {
  background: var(--tam-panel-2);
  border-radius: 8px;
  padding: 10px 12px;
}

.link {
  color: var(--tam-accent);
  text-decoration: none;
}

.link:hover {
  text-decoration: underline;
}
</style>
