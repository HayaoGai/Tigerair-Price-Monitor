import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import type { Settings, Trip, TripInput } from '@shared/types'
import { api, ApiRequestError, type NotifyUsage } from '@/api/client'

export const useMonitorStore = defineStore('monitor', () => {
  const trips = ref<Trip[]>([])
  const settings = ref<Settings | null>(null)
  const usage = ref<NotifyUsage | null>(null)
  const loading = ref(false)
  const error = ref<string | null>(null)
  /** 正在抓取中的 trip id，用來顯示各卡片的 spinner */
  const busy = ref<Set<number>>(new Set())

  const enabledCount = computed(() => trips.value.filter((t) => t.enabled).length)

  const quotaRatio = computed(() =>
    usage.value && usage.value.cap > 0 ? usage.value.sent / usage.value.cap : 0,
  )

  function fail(err: unknown): never {
    const message = err instanceof ApiRequestError ? err.message : String(err)
    error.value = message
    throw err
  }

  async function loadAll() {
    loading.value = true
    error.value = null
    try {
      const [t, s, u] = await Promise.all([api.listTrips(), api.settings(), api.notifyUsage()])
      trips.value = t
      settings.value = s
      usage.value = u
    } catch (err) {
      fail(err)
    } finally {
      loading.value = false
    }
  }

  function replace(trip: Trip) {
    const i = trips.value.findIndex((t) => t.id === trip.id)
    if (i === -1) trips.value.push(trip)
    else trips.value[i] = trip
  }

  async function createTrip(input: TripInput) {
    try {
      replace(await api.createTrip(input))
    } catch (err) {
      fail(err)
    }
  }

  async function updateTrip(id: number, patch: Partial<TripInput>) {
    try {
      replace(await api.updateTrip(id, patch))
    } catch (err) {
      fail(err)
    }
  }

  async function toggleTrip(id: number, enabled: boolean) {
    // 樂觀更新，讓開關立即回應
    const trip = trips.value.find((t) => t.id === id)
    const previous = trip?.enabled
    if (trip) trip.enabled = enabled
    try {
      replace(await api.toggleTrip(id, enabled))
    } catch (err) {
      if (trip && previous !== undefined) trip.enabled = previous
      fail(err)
    }
  }

  async function deleteTrip(id: number) {
    try {
      await api.deleteTrip(id)
      trips.value = trips.value.filter((t) => t.id !== id)
    } catch (err) {
      fail(err)
    }
  }

  async function runNow(id: number) {
    busy.value = new Set(busy.value).add(id)
    try {
      const { trip } = await api.runNow(id)
      replace(trip)
      usage.value = await api.notifyUsage()
      return trip
    } catch (err) {
      fail(err)
    } finally {
      const next = new Set(busy.value)
      next.delete(id)
      busy.value = next
    }
  }

  async function calibrate(id: number, officialTotal: number) {
    busy.value = new Set(busy.value).add(id)
    try {
      const res = await api.calibrate(id, officialTotal)
      replace(res.trip)
      return res
    } catch (err) {
      fail(err)
    } finally {
      const next = new Set(busy.value)
      next.delete(id)
      busy.value = next
    }
  }

  async function clearCalibration(id: number) {
    try {
      replace(await api.clearCalibration(id))
    } catch (err) {
      fail(err)
    }
  }

  async function saveSettings(patch: Partial<Settings>) {
    try {
      settings.value = await api.updateSettings(patch)
    } catch (err) {
      fail(err)
    }
  }

  return {
    trips,
    settings,
    usage,
    loading,
    error,
    busy,
    enabledCount,
    quotaRatio,
    loadAll,
    createTrip,
    updateTrip,
    toggleTrip,
    deleteTrip,
    runNow,
    calibrate,
    clearCalibration,
    saveSettings,
  }
})
