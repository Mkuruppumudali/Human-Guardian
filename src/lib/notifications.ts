import { t } from '../i18n'
import { isTauri } from './tauriBridge'

export type ReminderAction = 'water' | 'break' | 'dismiss'

export type ActiveReminder = {
  kind: string
  message: string
}

// Native notification title per reminder kind — shown in the OS notification banner
export const HEALTH_NOTIFICATION_TITLES: Record<string, string> = {
  eye: 'Eye Health',
  posture: 'Posture Alert',
  fatigue: 'Fatigue Warning',
  stress: 'Stress Level',
  water: 'Hydration Reminder',
  break: 'Break Time',
  movement: 'Move Your Body',
  vision: 'Vision Protection',
  baseline: 'Wellness Trend',
  burnout: 'Burnout Risk',
  wellness: 'Wellness Check',
  screen: 'Screen Time',
  neck: 'Neck Posture',
  wrist: 'Wrist Strain',
  focus: 'Deep Focus',
  late_night: 'Late-Night Alert',
  blue_light: 'Blue Light Reminder',
  meeting: 'Meeting Fatigue',
}

// How long (ms) to wait before re-firing the same kind of notification
export const HEALTH_NOTIFICATION_COOLDOWN_MS: Record<string, number> = {
  eye: 5 * 60_000,
  posture: 4 * 60_000,
  fatigue: 6 * 60_000,
  stress: 6 * 60_000,
  water: 45 * 60_000,
  break: 25 * 60_000,
  movement: 10 * 60_000,
  vision: 4 * 60_000,
  baseline: 15 * 60_000,
  burnout: 20 * 60_000,
  wellness: 10 * 60_000,
  screen: 15 * 60_000,
  neck: 8 * 60_000,
  wrist: 10 * 60_000,
  focus: 20 * 60_000,
  late_night: 30 * 60_000,
  blue_light: 60 * 60_000,
  meeting: 15 * 60_000,
}

type ReminderListener = (reminder: ActiveReminder) => void

const reminderListeners = new Set<ReminderListener>()

/** Subscribe to reminders that need in-app actions (shown as action bar). */
export function onReminderShown(listener: ReminderListener): () => void {
  reminderListeners.add(listener)
  return () => {
    reminderListeners.delete(listener)
  }
}

function notifyReminderListeners(reminder: ActiveReminder) {
  reminderListeners.forEach((fn) => fn(reminder))
}

export async function ensureNotificationPermission(): Promise<boolean> {
  if (isTauri()) {
    try {
      const { isPermissionGranted, requestPermission } = await import('@tauri-apps/plugin-notification')
      let granted = await isPermissionGranted()
      if (!granted) {
        const perm = await requestPermission()
        granted = perm === 'granted'
      }
      return granted
    } catch {
      return false
    }
  }
  if (typeof Notification !== 'undefined') {
    if (Notification.permission === 'granted') return true
    if (Notification.permission !== 'denied') {
      const perm = await Notification.requestPermission()
      return perm === 'granted'
    }
  }
  return false
}

export async function showDesktopReminder(
  title: string,
  body: string,
  options?: { kind?: string; showInAppActions?: boolean },
): Promise<void> {
  const kind = options?.kind ?? 'wellness'
  const showActions = options?.showInAppActions !== false

  if (showActions) {
    notifyReminderListeners({ kind, message: body })
  }

  if (isTauri()) {
    // Route through the Rust command — reliable even when the webview is throttled
    // (minimized window, background tab). Never needs a JS permission prompt.
    try {
      const { invoke } = await import('@tauri-apps/api/core')
      await invoke('show_alert_notification', { alertType: kind, title, message: body })
      return
    } catch {
      // fall through to browser fallback
    }
  }

  // Browser fallback (dev mode / non-Tauri)
  const ok = await ensureNotificationPermission()
  if (!ok) return
  if (typeof Notification !== 'undefined') {
    new Notification(title, { body })
  }
}

export async function showWellnessReminder(kind: string, message: string): Promise<void> {
  await showDesktopReminder(t('reminders.notificationTitle'), message, { kind, showInAppActions: true })
}

/**
 * Show a native OS notification for a specific health alert kind.
 * Uses a kind-specific title (e.g. "Eye Health", "Posture Alert") so the user
 * immediately knows what the popup is about even without reading the body.
 * Does NOT enforce cooldown — caller is responsible for that.
 */
export async function showHealthAlert(kind: string, message: string): Promise<void> {
  const title = HEALTH_NOTIFICATION_TITLES[kind] ?? 'HumanGuardian Health Alert'
  await showDesktopReminder(title, message, { kind, showInAppActions: true })
}
