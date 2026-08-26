import type { PricePoint, Settings, Trip, TripInput } from '@shared/types'
import type { Station } from '@shared/stations'

export interface NotifyUsage {
  month: string
  sent: number
  cap: number
  configured: boolean
}

export class ApiRequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message)
    this.name = 'ApiRequestError'
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...init,
    // 帶上 Cloudflare Access 的 CF_Authorization cookie
    credentials: 'include',
    headers: {
      ...(init?.body ? { 'content-type': 'application/json' } : {}),
      ...init?.headers,
    },
  })

  if (res.status === 204) return undefined as T

  const text = await res.text()
  const data = text ? (JSON.parse(text) as unknown) : null

  if (!res.ok) {
    const message =
      data && typeof data === 'object' && 'error' in data
        ? String((data as { error: unknown }).error)
        : `HTTP ${res.status}`
    throw new ApiRequestError(message, res.status)
  }

  return data as T
}

export const api = {
  stations: () => request<Station[]>('/stations'),

  listTrips: () => request<Trip[]>('/trips'),

  createTrip: (input: TripInput) =>
    request<Trip>('/trips', { method: 'POST', body: JSON.stringify(input) }),

  updateTrip: (id: number, patch: Partial<TripInput>) =>
    request<Trip>(`/trips/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),

  toggleTrip: (id: number, enabled: boolean) =>
    request<Trip>(`/trips/${id}`, { method: 'PATCH', body: JSON.stringify({ enabled }) }),

  deleteTrip: (id: number) => request<void>(`/trips/${id}`, { method: 'DELETE' }),

  history: (id: number, limit = 200) =>
    request<PricePoint[]>(`/trips/${id}/history?limit=${limit}`),

  runNow: (id: number) =>
    request<{ trip: Trip }>(`/trips/${id}/run`, { method: 'POST', body: '{}' }),

  calibrate: (id: number, officialTotal: number) =>
    request<{ trip: Trip; fareTotal: number; taxOffset: number }>(`/trips/${id}/calibrate`, {
      method: 'POST',
      body: JSON.stringify({ officialTotal }),
    }),

  clearCalibration: (id: number) =>
    request<Trip>(`/trips/${id}/calibrate`, { method: 'DELETE' }),

  settings: () => request<Settings>('/settings'),

  updateSettings: (patch: Partial<Settings>) =>
    request<Settings>('/settings', { method: 'PATCH', body: JSON.stringify(patch) }),

  notifyUsage: () => request<NotifyUsage>('/notify/usage'),
}
