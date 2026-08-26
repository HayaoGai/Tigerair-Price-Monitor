<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useQuasar } from 'quasar'
import { useRouter } from 'vue-router'
import type { Settings, Trip, TripInput } from '@shared/types'
import { useMonitorStore } from '@/stores/monitor'
import TripCard from '@/components/TripCard.vue'
import TripDialog from '@/components/TripDialog.vue'
import CalibrateDialog from '@/components/CalibrateDialog.vue'

const store = useMonitorStore()
const $q = useQuasar()
const router = useRouter()

const dialogOpen = ref(false)
const editing = ref<Trip | null>(null)
const settingsOpen = ref(false)
const calibrateOpen = ref(false)
const calibrating = ref<Trip | null>(null)

/** 30 秒輪詢一次，讓「下次抓取」倒數與價格保持新鮮 */
let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  timer = setInterval(() => {
    store.loadAll().catch(() => {})
  }, 30_000)
})
onBeforeUnmount(() => clearInterval(timer))

const sorted = computed(() =>
  [...store.trips].sort((a, b) => {
    if (a.enabled !== b.enabled) return a.enabled ? -1 : 1
    return a.departDate.localeCompare(b.departDate) || a.id - b.id
  }),
)

function openCreate() {
  editing.value = null
  dialogOpen.value = true
}

function openEdit(trip: Trip) {
  editing.value = trip
  dialogOpen.value = true
}

async function handleSubmit(input: TripInput) {
  try {
    if (editing.value) {
      await store.updateTrip(editing.value.id, input)
      $q.notify({ message: '行程已更新', color: 'positive', textColor: 'dark', icon: 'check' })
    } else {
      await store.createTrip(input)
      $q.notify({ message: '行程已新增', color: 'positive', textColor: 'dark', icon: 'check' })
    }
  } catch {
    $q.notify({ type: 'negative', message: store.error ?? '儲存失敗' })
  }
}

async function handleToggle(trip: Trip, enabled: boolean) {
  try {
    await store.toggleTrip(trip.id, enabled)
  } catch {
    $q.notify({ type: 'negative', message: store.error ?? '切換失敗' })
  }
}

function handleRemove(trip: Trip) {
  $q.dialog({
    title: '刪除行程',
    message: `確定要刪除「${trip.label || `${trip.origin} ⇄ ${trip.destination}`}」及其價格歷史？`,
    cancel: { label: '取消', flat: true, color: 'grey-6' },
    ok: { label: '刪除', color: 'negative', unelevated: true },
    dark: true,
  }).onOk(async () => {
    try {
      await store.deleteTrip(trip.id)
      $q.notify({ message: '已刪除', color: 'grey-8', icon: 'delete_outline' })
    } catch {
      $q.notify({ type: 'negative', message: store.error ?? '刪除失敗' })
    }
  })
}

async function handleRun(trip: Trip) {
  try {
    const updated = await store.runNow(trip.id)
    $q.notify(
      updated?.lastError
        ? { type: 'warning', message: updated.lastError, textColor: 'dark' }
        : {
            message: `已更新：NT$${(updated?.lastTotal ?? 0).toLocaleString('en-US')}`,
            color: 'positive',
            textColor: 'dark',
            icon: 'check',
          },
    )
  } catch {
    $q.notify({ type: 'negative', message: store.error ?? '抓取失敗' })
  }
}

function openCalibrate(trip: Trip) {
  calibrating.value = trip
  calibrateOpen.value = true
}

async function handleCalibrate(officialTotal: number) {
  const trip = calibrating.value
  if (!trip) return
  try {
    const res = await store.calibrate(trip.id, officialTotal)
    calibrateOpen.value = false
    $q.notify({
      message: `已校正：稅費 NT$${(res?.taxOffset ?? 0).toLocaleString('en-US')}`,
      color: 'positive',
      textColor: 'dark',
      icon: 'receipt_long',
    })
  } catch {
    $q.notify({ type: 'negative', message: store.error ?? '校正失敗' })
  }
}

async function handleClearCalibration() {
  const trip = calibrating.value
  if (!trip) return
  try {
    await store.clearCalibration(trip.id)
    calibrateOpen.value = false
    $q.notify({ message: '已清除校正，回到未稅票價', color: 'grey-8', icon: 'undo' })
  } catch {
    $q.notify({ type: 'negative', message: store.error ?? '清除失敗' })
  }
}

async function saveSetting<K extends keyof Settings>(key: K, value: Settings[K]) {
  try {
    await store.saveSettings({ [key]: value } as Partial<Settings>)
  } catch {
    $q.notify({ type: 'negative', message: store.error ?? '設定儲存失敗' })
  }
}
</script>

<template>
  <q-page class="q-pa-md" style="max-width: 1100px; margin: 0 auto">
    <div class="row items-center justify-between q-mb-md">
      <div>
        <div class="text-caption tam-muted">
          共 {{ store.trips.length }} 組行程，{{ store.enabledCount }} 組監控中
          <template v-if="store.settings && !store.settings.crawlEnabled">
            · <span class="text-warning">總開關已關閉</span>
          </template>
        </div>
      </div>
      <div class="row q-gutter-sm">
        <q-btn
          flat
          dense
          no-caps
          color="grey-5"
          icon="tune"
          label="設定"
          @click="settingsOpen = !settingsOpen"
        />
        <q-btn unelevated no-caps color="primary" icon="add" label="新增行程" @click="openCreate" />
      </div>
    </div>

    <q-slide-transition>
      <div v-show="settingsOpen && store.settings" class="tam-panel q-pa-md q-mb-md">
        <div class="text-caption text-weight-bold q-mb-md">通知與排程設定</div>
        <div class="row q-col-gutter-md">
          <div class="col-12 col-sm-6 col-md-3">
            <q-input
              :model-value="store.settings!.notifyThreshold"
              type="number"
              label="降價門檻 (TWD)"
              hint="降幅達此金額才推播"
              dense
              outlined
              min="0"
              @update:model-value="saveSetting('notifyThreshold', Number($event))"
            />
          </div>
          <div class="col-12 col-sm-6 col-md-3">
            <q-input
              :model-value="Math.round(store.settings!.notifyCooldownSec / 60)"
              type="number"
              label="推播冷卻 (分鐘)"
              hint="同一行程通知後的靜默期"
              dense
              outlined
              min="0"
              @update:model-value="saveSetting('notifyCooldownSec', Number($event) * 60)"
            />
          </div>
          <div class="col-12 col-sm-6 col-md-3">
            <q-input
              :model-value="store.settings!.monthlyPushCap"
              type="number"
              label="每月推播上限"
              hint="守住 LINE 免費額度"
              dense
              outlined
              min="1"
              @update:model-value="saveSetting('monthlyPushCap', Number($event))"
            />
          </div>
          <div class="col-12 col-sm-6 col-md-3">
            <div class="row q-col-gutter-xs">
              <div class="col-6">
                <q-input
                  :model-value="Math.round(store.settings!.minIntervalSec / 60)"
                  type="number"
                  label="間隔下限 (分)"
                  dense
                  outlined
                  min="1"
                  @update:model-value="saveSetting('minIntervalSec', Number($event) * 60)"
                />
              </div>
              <div class="col-6">
                <q-input
                  :model-value="Math.round(store.settings!.maxIntervalSec / 60)"
                  type="number"
                  label="間隔上限 (分)"
                  dense
                  outlined
                  min="1"
                  @update:model-value="saveSetting('maxIntervalSec', Number($event) * 60)"
                />
              </div>
            </div>
          </div>
        </div>
        <div class="text-caption tam-muted q-mt-md">
          每組行程各自在間隔範圍內隨機排定下次抓取時間，避免同時打向虎航。
        </div>
      </div>
    </q-slide-transition>

    <div v-if="store.loading && store.trips.length === 0" class="row justify-center q-py-xl">
      <q-spinner color="primary" size="32px" />
    </div>

    <div v-else-if="store.trips.length === 0" class="tam-panel q-pa-xl text-center">
      <q-icon name="flight_takeoff" size="40px" class="tam-muted" />
      <div class="text-subtitle2 q-mt-md">還沒有監控中的行程</div>
      <div class="text-caption tam-muted q-mt-xs">
        新增一組去回程配對，系統每 4~6 分鐘檢查一次，降價就用 LINE 通知你。
      </div>
      <q-btn
        unelevated
        no-caps
        color="primary"
        icon="add"
        label="新增第一組行程"
        class="q-mt-lg"
        @click="openCreate"
      />
    </div>

    <div v-else class="row q-col-gutter-md">
      <div v-for="trip in sorted" :key="trip.id" class="col-12 col-md-6">
        <TripCard
          :trip="trip"
          :busy="store.busy.has(trip.id)"
          @toggle="handleToggle(trip, $event)"
          @edit="openEdit(trip)"
          @remove="handleRemove(trip)"
          @run="handleRun(trip)"
          @history="router.push({ name: 'history', params: { id: trip.id } })"
          @calibrate="openCalibrate(trip)"
        />
      </div>
    </div>

    <TripDialog v-model="dialogOpen" :trip="editing" @submit="handleSubmit" />

    <CalibrateDialog
      v-model="calibrateOpen"
      :trip="calibrating"
      :busy="calibrating !== null && store.busy.has(calibrating.id)"
      @submit="handleCalibrate"
      @clear="handleClearCalibration"
    />
  </q-page>
</template>
