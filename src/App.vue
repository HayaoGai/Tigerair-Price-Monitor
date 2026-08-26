<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { useQuasar } from 'quasar'
import { useMonitorStore } from '@/stores/monitor'

const store = useMonitorStore()
const $q = useQuasar()

const quotaColor = computed(() => {
  const r = store.quotaRatio
  if (r >= 0.9) return 'negative'
  if (r >= 0.7) return 'warning'
  return 'grey-6'
})

async function toggleCrawl(value: boolean) {
  await store.saveSettings({ crawlEnabled: value })
  $q.notify({
    message: value ? '爬蟲已啟動' : '爬蟲已全部暫停',
    color: value ? 'positive' : 'grey-8',
    textColor: value ? 'dark' : 'white',
    icon: value ? 'play_arrow' : 'pause',
  })
}

onMounted(async () => {
  try {
    await store.loadAll()
  } catch {
    $q.notify({ type: 'negative', message: store.error ?? '載入失敗' })
  }
})
</script>

<template>
  <q-layout view="hHh lpR fFf">
    <q-header class="bg-transparent" bordered>
      <q-toolbar class="q-py-sm" style="background: var(--tam-panel)">
        <q-icon name="flight_takeoff" size="24px" :style="{ color: 'var(--tam-accent)' }" />
        <q-toolbar-title class="text-subtitle1 text-weight-bold q-ml-sm">
          虎航機票價格監控
        </q-toolbar-title>

        <div v-if="store.usage" class="row items-center q-gutter-xs q-mr-md">
          <q-icon name="notifications" size="16px" :color="quotaColor" />
          <span class="tam-mono text-caption" :class="`text-${quotaColor}`">
            {{ store.usage.sent }} / {{ store.usage.cap }}
          </span>
          <q-tooltip>
            {{ store.usage.month }} 已推播 {{ store.usage.sent }} 則（上限 {{ store.usage.cap }}）
            <template v-if="!store.usage.configured"><br />尚未設定 LINE 憑證</template>
          </q-tooltip>
        </div>

        <div v-if="store.settings" class="row items-center q-gutter-sm">
          <span class="text-caption tam-muted">總開關</span>
          <q-toggle
            :model-value="store.settings.crawlEnabled"
            color="primary"
            dense
            @update:model-value="toggleCrawl"
          />
        </div>
      </q-toolbar>
    </q-header>

    <q-page-container>
      <router-view />
    </q-page-container>
  </q-layout>
</template>
