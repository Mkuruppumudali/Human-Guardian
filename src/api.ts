import type { UserProfile } from './types/profile'

const API_BASE = 'http://127.0.0.1:8000'

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, init)
  if (!res.ok) {
    throw new Error(`API ${path} failed: ${res.status}`)
  }
  return res.json() as Promise<T>
}

export async function getHealth() {
  return request<{ status: string; service: string }>('/health')
}

export async function getProfile() {
  return request<UserProfile>('/profile')
}

export async function saveProfile(profile: UserProfile) {
  return request<UserProfile>('/profile', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(profile),
  })
}

export async function getHistory(limit = 14) {
  return request<{ items: Record<string, unknown>[] }>(`/history?limit=${limit}`)
}

export async function getBaseline() {
  return request<Record<string, number>>('/baseline')
}

export async function getWeeklyReport() {
  return request<Record<string, unknown>>('/reports/weekly')
}

export async function getMonthlyReport() {
  return request<Record<string, unknown>>('/reports/monthly')
}

export async function getSettings() {
  return request<{ monitoring_paused: boolean }>('/settings')
}

export async function updateSettings(payload: { monitoring_paused?: boolean }) {
  return request<{ monitoring_paused: boolean }>('/settings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
}

export async function deleteAllData() {
  return request<{ removed: number }>('/data', { method: 'DELETE' })
}

export async function analyzeMock(payload: Record<string, unknown>) {
  return request<Record<string, unknown>>('/analyze/mock', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
}

export function liveAnalyzeUrl(options: {
  frames?: boolean
  simulate?: boolean
  sampleInterval?: number
}) {
  const params = new URLSearchParams()
  params.set('frames', options.frames ? '1' : '0')
  params.set('simulate', options.simulate ? '1' : '0')
  if (options.sampleInterval != null) {
    params.set('sample_interval', String(options.sampleInterval))
  }
  return `ws://127.0.0.1:8000/analyze/live?${params.toString()}`
}

export default {
  getHealth,
  getProfile,
  saveProfile,
  getHistory,
  getBaseline,
  getWeeklyReport,
  getMonthlyReport,
  getSettings,
  updateSettings,
  deleteAllData,
  analyzeMock,
  liveAnalyzeUrl,
}
