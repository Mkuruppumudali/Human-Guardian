import { ApiError, type CameraStatus } from '../api'

export function describeApiError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 401) return 'errors.apiUnauthorized'
    if (err.status === 403) return 'errors.apiForbidden'
    if (err.status === 404) return 'errors.apiNotFound'
    if (err.status >= 500) return 'errors.apiServer'
    if (err.status === 0) return 'errors.apiOffline'
    return 'errors.apiGeneric'
  }
  if (err instanceof TypeError && String(err.message).toLowerCase().includes('fetch')) {
    return 'errors.apiOffline'
  }
  return 'errors.apiOffline'
}

export function apiErrorParams(err: unknown): Record<string, string | number> {
  if (err instanceof ApiError && err.status > 0) {
    return { status: err.status }
  }
  return { status: '—' }
}

export function describeCameraIssue(cam: CameraStatus): string | null {
  if (cam.available && cam.reads_frames && cam.mediapipe_ok) return null
  if (!cam.mediapipe_ok) {
    const msg = cam.message.toLowerCase()
    if (msg.includes('download') || msg.includes('model')) return 'errors.modelsDownloading'
    return 'errors.mediapipeMissing'
  }
  if (!cam.available || !cam.opened) return 'errors.cameraBlocked'
  if (!cam.reads_frames) return 'errors.cameraNoFrames'
  return null
}

export function describeLiveWsNotes(notes: string): string | null {
  const lower = notes.toLowerCase()
  if (lower.includes('unauthorized') || lower.includes('invalid api token')) {
    return 'errors.liveUnauthorized'
  }
  if (lower.includes('paused')) return 'errors.livePaused'
  return null
}

export function isWaterReminder(kind: string, message: string): boolean {
  return kind === 'water' || message.toLowerCase().includes('water') || message.toLowerCase().includes('drink')
}

export function isBreakReminder(kind: string, message: string): boolean {
  if (kind === 'break' || kind === 'movement' || kind === 'fatigue') return true
  const lower = message.toLowerCase()
  return lower.includes('break') || lower.includes('stand up') || lower.includes('rest')
}
