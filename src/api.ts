import type { UserProfile } from './types/profile'
import { isTauri } from './lib/tauriBridge'

const API_BASE = 'http://127.0.0.1:8000'

let cachedApiToken: string | null | undefined

async function resolveApiToken(): Promise<string | null> {
  if (cachedApiToken !== undefined) return cachedApiToken
  if (!isTauri()) {
    cachedApiToken = null
    return null
  }
  try {
    const { invoke } = await import('@tauri-apps/api/core')
    cachedApiToken = (await invoke<string>('get_api_token')) || null
  } catch {
    cachedApiToken = null
  }
  return cachedApiToken
}

export class ApiError extends Error {
  readonly path: string
  readonly status: number
  readonly detail: string | undefined

  constructor(path: string, status: number, detail?: string) {
    const label = detail ? `${path}: ${detail}` : `${path} failed: ${status}`
    super(label)
    this.name = 'ApiError'
    this.path = path
    this.status = status
    this.detail = detail
  }
}

async function parseErrorDetail(res: Response): Promise<string | undefined> {
  try {
    const body = (await res.json()) as { detail?: string | { msg?: string }[] }
    if (typeof body.detail === 'string') return body.detail
    if (Array.isArray(body.detail) && body.detail[0]?.msg) return body.detail[0].msg
  } catch {
    // ignore non-json bodies
  }
  return undefined
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const token = await resolveApiToken()
  const headers = new Headers(init?.headers)
  if (token) headers.set('Authorization', `Bearer ${token}`)

  let res: Response
  try {
    res = await fetch(`${API_BASE}${path}`, { ...init, headers })
  } catch {
    throw new ApiError(path, 0, 'network')
  }
  if (!res.ok) {
    const detail = await parseErrorDetail(res)
    throw new ApiError(path, res.status, detail)
  }
  return res.json() as Promise<T>
}

export type CameraStatus = {
  available: boolean
  opened: boolean
  reads_frames: boolean
  mediapipe_ok: boolean
  models_ready?: boolean
  platform?: string
  message: string
  hint: string
}

export type ModelsStatus = {
  status: 'idle' | 'downloading' | 'ready' | 'error'
  ready: boolean
  percent: number
  current_file: string
  error: string
  tasks_api: boolean
  models_dir: string
}

export async function getHealth() {
  return request<{ status: string; service: string }>('/health')
}

export async function getCameraStatus() {
  return request<CameraStatus>('/camera/status')
}

export async function getModelsStatus() {
  return request<ModelsStatus>('/models/status')
}

export async function ensureModels() {
  return request<ModelsStatus>('/models/ensure', { method: 'POST' })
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

export type BaselineProgress = {
  sample_count?: number
  learning_days?: number
  learning_day_display?: number
  learning_days_target?: number
  samples_target?: number
  learning_percent?: number
  baseline_ready?: boolean
  fatigue_score?: number
  posture_score?: number
  eye_strain_score?: number
  stress_score?: number
  wellness_score?: number
}

export type ClassifierRule = {
  id: number
  pattern: string
  category: string
  created_at: string
}

export async function getBaseline() {
  return request<BaselineProgress>('/baseline')
}

export async function getClassifierRules() {
  return request<{ items: ClassifierRule[] }>('/classifier/rules')
}

export async function addClassifierRule(pattern: string, category: ClassifierRule['category']) {
  return request<ClassifierRule>('/classifier/rules', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pattern, category }),
  })
}

export async function deleteClassifierRule(ruleId: number) {
  return request<{ status: string; id: number }>(`/classifier/rules/${ruleId}`, { method: 'DELETE' })
}

export async function previewClassifier(title: string) {
  const params = new URLSearchParams({ title })
  return request<{ title: string; category: string }>(`/classifier/preview?${params.toString()}`)
}

export async function getWeeklyReport() {
  return request<Record<string, unknown>>('/reports/weekly')
}

export async function getMonthlyReport() {
  return request<Record<string, unknown>>('/reports/monthly')
}

export async function getTimeline(days = 14) {
  return request<Record<string, unknown>>(`/timeline?days=${days}`)
}

export async function getWellnessTwin() {
  return request<Record<string, unknown>>('/wellness-twin')
}

export async function getBurnout() {
  return request<Record<string, unknown>>('/burnout')
}

export async function getActivityToday() {
  return request<Record<string, unknown>>('/activity/today')
}

export async function syncActivity(payload: Record<string, unknown>) {
  return request<Record<string, unknown>>('/activity/sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
}

export async function markWaterComplete() {
  return request<{ status: string }>('/activity/water-complete', { method: 'POST' })
}

export async function getSettings() {
  return request<{ monitoring_paused: boolean; autostart_enabled: boolean }>('/settings')
}

export async function updateSettings(payload: { monitoring_paused?: boolean; autostart_enabled?: boolean }) {
  return request<{ monitoring_paused: boolean; autostart_enabled: boolean }>('/settings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
}

export async function deleteAllData() {
  return request<{ removed: number }>('/data', { method: 'DELETE' })
}

export async function deleteAccount() {
  return request<{ status: string; removed: number }>('/account', { method: 'DELETE' })
}

export async function analyzeMock(payload: Record<string, unknown>) {
  return request<Record<string, unknown>>('/analyze/mock', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
}

export async function calibrateVision() {
  return request<{ status: string; message: string }>('/vision/calibrate', { method: 'POST' })
}

export async function calibrateErgonomics() {
  return request<{ status: string; message: string }>('/ergonomic/calibrate', { method: 'POST' })
}

export async function getWellnessToday() {
  return request<Record<string, unknown>>('/wellness/today')
}

export async function postSleepLog(hoursSlept: number, quality: number) {
  return request<Record<string, unknown>>('/wellness/sleep-log', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ hours_slept: hoursSlept, quality }),
  })
}

export async function getSleepLogToday() {
  return request<Record<string, unknown>>('/wellness/sleep-log/today')
}

export async function getSleepLogHistory(days = 14) {
  return request<{ items: Record<string, unknown>[] }>(`/wellness/sleep-log/history?days=${days}`)
}

export async function postEnergyLog(period: 'morning' | 'afternoon' | 'evening', level: 1 | 2 | 3) {
  return request<Record<string, unknown>>('/wellness/energy-log', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ period, level }),
  })
}

export async function getEnergyToday() {
  return request<{ entries: Record<string, unknown>[] }>('/wellness/energy-today')
}

export async function getHabitStreaks() {
  return request<{ water_streak: number; break_streak: number; posture_streak: number }>('/wellness/streaks')
}

export async function markBreakComplete() {
  return request<{ status: string }>('/activity/break-complete', { method: 'POST' })
}

export async function markStretchDone() {
  return request<{ status: string }>('/activity/stretch-done', { method: 'POST' })
}

export async function pomodoroComplete(workMinutes: number, breakMinutes: number) {
  return request<Record<string, unknown>>('/activity/pomodoro-complete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ work_minutes: workMinutes, break_minutes: breakMinutes }),
  })
}

export async function getLightTrend(hours = 8) {
  return request<{ data: Record<string, unknown>[] }>(`/wellness/light-trend?hours=${hours}`)
}

export async function getFocusHoursReport() {
  return request<{ hours: Record<string, unknown>[]; best_hour: number | null }>('/reports/focus-hours')
}

export async function liveAnalyzeUrl(options: {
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
  const token = await resolveApiToken()
  if (token) params.set('token', token)
  return `ws://127.0.0.1:8000/analyze/live?${params.toString()}`
}

export default {
  getHealth,
  getCameraStatus,
  getModelsStatus,
  ensureModels,
  getProfile,
  saveProfile,
  getHistory,
  getBaseline,
  getClassifierRules,
  addClassifierRule,
  deleteClassifierRule,
  previewClassifier,
  getWeeklyReport,
  getMonthlyReport,
  getTimeline,
  getWellnessTwin,
  getBurnout,
  getActivityToday,
  syncActivity,
  markWaterComplete,
  getSettings,
  updateSettings,
  deleteAllData,
  deleteAccount,
  analyzeMock,
  calibrateVision,
  calibrateErgonomics,
  getWellnessToday,
  postSleepLog,
  getSleepLogToday,
  getSleepLogHistory,
  postEnergyLog,
  getEnergyToday,
  getHabitStreaks,
  markBreakComplete,
  markStretchDone,
  pomodoroComplete,
  getLightTrend,
  getFocusHoursReport,
  liveAnalyzeUrl,
}
