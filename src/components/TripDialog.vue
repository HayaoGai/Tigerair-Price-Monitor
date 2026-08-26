<script setup lang="ts">
import { computed, reactive, watch } from 'vue'
import type { Trip, TripInput } from '@shared/types'
import { FIXED } from '@shared/types'
import StationSelect from './StationSelect.vue'

const props = defineProps<{ modelValue: boolean; trip: Trip | null }>()
const emit = defineEmits<{
  'update:modelValue': [boolean]
  submit: [TripInput]
}>()

const form = reactive({
  label: '',
  origin: null as string | null,
  destination: null as string | null,
  departDate: '',
  returnDate: '',
})

const errors = reactive({ origin: '', destination: '', departDate: '', returnDate: '' })

watch(
  () => props.modelValue,
  (open) => {
    if (!open) return
    const t = props.trip
    form.label = t?.label ?? ''
    form.origin = t?.origin ?? null
    form.destination = t?.destination ?? null
    form.departDate = t?.departDate ?? ''
    form.returnDate = t?.returnDate ?? ''
    Object.keys(errors).forEach((k) => (errors[k as keyof typeof errors] = ''))
  },
)

const isEdit = computed(() => props.trip !== null)

function validate(): boolean {
  errors.origin = form.origin ? '' : '請選擇出發地'
  errors.destination = !form.destination
    ? '請選擇目的地'
    : form.destination === form.origin
      ? '不可與出發地相同'
      : ''
  errors.departDate = form.departDate ? '' : '請選擇去程日期'
  errors.returnDate = !form.returnDate
    ? '請選擇回程日期'
    : form.returnDate < form.departDate
      ? '不可早於去程日期'
      : ''
  return !Object.values(errors).some(Boolean)
}

function submit() {
  if (!validate()) return
  emit('submit', {
    label: form.label.trim() || null,
    origin: form.origin!,
    destination: form.destination!,
    departDate: form.departDate,
    returnDate: form.returnDate,
  })
  emit('update:modelValue', false)
}
</script>

<template>
  <q-dialog
    :model-value="props.modelValue"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <q-card style="width: 460px; max-width: 92vw; background: var(--tam-panel)">
      <q-card-section class="q-pb-none">
        <div class="text-subtitle1 text-weight-bold">
          {{ isEdit ? '編輯監控行程' : '新增監控行程' }}
        </div>
        <div class="text-caption tam-muted q-mt-xs">
          單人 · {{ FIXED.currency }} · {{ FIXED.fareFamily }}（虎航票價日曆僅提供該日最低價）
        </div>
      </q-card-section>

      <q-card-section class="q-gutter-md">
        <q-input
          v-model="form.label"
          label="備註名稱（選填）"
          placeholder="例：十月東京"
          dense
          outlined
          maxlength="100"
        >
          <template #prepend><q-icon name="label" size="18px" /></template>
        </q-input>

        <div class="row q-col-gutter-sm items-start">
          <div class="col-6">
            <StationSelect
              v-model="form.origin"
              label="出發地"
              :exclude="form.destination"
              :error-message="errors.origin"
            />
          </div>
          <div class="col-6">
            <StationSelect
              v-model="form.destination"
              label="目的地"
              :exclude="form.origin"
              :error-message="errors.destination"
            />
          </div>
        </div>

        <div class="row q-col-gutter-sm items-start">
          <div class="col-6">
            <q-input
              v-model="form.departDate"
              label="去程日期"
              mask="####-##-##"
              placeholder="YYYY-MM-DD"
              dense
              outlined
              :error="Boolean(errors.departDate)"
              :error-message="errors.departDate"
            >
              <template #append>
                <q-icon name="event" class="cursor-pointer" size="18px">
                  <q-popup-proxy cover transition-show="scale" transition-hide="scale">
                    <q-date v-model="form.departDate" mask="YYYY-MM-DD" minimal>
                      <div class="row items-center justify-end">
                        <q-btn v-close-popup label="關閉" color="primary" flat dense />
                      </div>
                    </q-date>
                  </q-popup-proxy>
                </q-icon>
              </template>
            </q-input>
          </div>
          <div class="col-6">
            <q-input
              v-model="form.returnDate"
              label="回程日期"
              mask="####-##-##"
              placeholder="YYYY-MM-DD"
              dense
              outlined
              :error="Boolean(errors.returnDate)"
              :error-message="errors.returnDate"
            >
              <template #append>
                <q-icon name="event" class="cursor-pointer" size="18px">
                  <q-popup-proxy cover transition-show="scale" transition-hide="scale">
                    <q-date v-model="form.returnDate" mask="YYYY-MM-DD" minimal>
                      <div class="row items-center justify-end">
                        <q-btn v-close-popup label="關閉" color="primary" flat dense />
                      </div>
                    </q-date>
                  </q-popup-proxy>
                </q-icon>
              </template>
            </q-input>
          </div>
        </div>
      </q-card-section>

      <q-card-actions align="right" class="q-px-md q-pb-md">
        <q-btn v-close-popup flat label="取消" color="grey-6" />
        <q-btn unelevated label="儲存" color="primary" @click="submit" />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>
