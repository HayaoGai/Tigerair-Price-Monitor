<script setup lang="ts">
import { ref } from 'vue'
import { STATIONS, type Station } from '@shared/stations'

const props = defineProps<{
  modelValue: string | null
  label: string
  /** 另一端已選的機場代碼，從選單中排除 */
  exclude?: string | null
  errorMessage?: string
}>()

const emit = defineEmits<{ 'update:modelValue': [string | null] }>()

/** 可搜尋：機場代碼、中文名、英文名、國家皆可比對 */
function matches(s: Station, needle: string): boolean {
  return (
    s.code.toLowerCase().includes(needle) ||
    s.zh.includes(needle) ||
    s.en.toLowerCase().includes(needle) ||
    s.country.includes(needle)
  )
}

const options = ref<Station[]>(available())

function available(): Station[] {
  return STATIONS.filter((s) => s.code !== props.exclude)
}

function filterFn(val: string, update: (fn: () => void) => void) {
  update(() => {
    const needle = val.trim().toLowerCase()
    const pool = available()
    if (!needle) {
      options.value = pool
      return
    }
    // 代碼完全命中的排最前面，方便直接打三碼 IATA 後按 Enter
    const exact = pool.filter((s) => s.code.toLowerCase() === needle)
    const rest = pool.filter((s) => s.code.toLowerCase() !== needle && matches(s, needle))
    options.value = [...exact, ...rest]
  })
}
</script>

<template>
  <q-select
    :model-value="props.modelValue"
    :options="options"
    :label="props.label"
    :error="Boolean(props.errorMessage)"
    :error-message="props.errorMessage"
    option-value="code"
    emit-value
    map-options
    use-input
    fill-input
    hide-selected
    input-debounce="0"
    dense
    outlined
    clearable
    behavior="menu"
    :option-label="(s: Station) => `${s.zh} (${s.code})`"
    @filter="filterFn"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <template #prepend>
      <q-icon name="flight" size="18px" />
    </template>

    <template #option="{ itemProps, opt }">
      <q-item v-bind="itemProps">
        <q-item-section avatar class="station-code">{{ opt.code }}</q-item-section>
        <q-item-section>
          <q-item-label>{{ opt.zh }}</q-item-label>
          <q-item-label caption>{{ opt.country }} · {{ opt.en }}</q-item-label>
        </q-item-section>
      </q-item>
    </template>

    <template #no-option>
      <q-item>
        <q-item-section class="text-grey-6">查無此機場（可輸入代碼、中文或英文名稱）</q-item-section>
      </q-item>
    </template>
  </q-select>
</template>

<style scoped>
.station-code {
  min-width: 46px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-weight: 700;
  letter-spacing: 0.04em;
  color: var(--tam-accent);
}
</style>
