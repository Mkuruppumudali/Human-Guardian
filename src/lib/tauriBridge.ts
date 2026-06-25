export function isTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
}

export async function getActiveWindowTitle(): Promise<string> {
  if (!isTauri()) return ''
  try {
    const { invoke } = await import('@tauri-apps/api/core')
    return (await invoke<string>('get_active_window_title')) || ''
  } catch {
    return ''
  }
}

export async function setAutostart(enabled: boolean): Promise<void> {
  if (!isTauri()) {
    localStorage.setItem('hg_autostart_pref', enabled ? '1' : '0')
    return
  }
  try {
    const { enable, disable, isEnabled } = await import('@tauri-apps/plugin-autostart')
    if (enabled) {
      await enable()
    } else {
      await disable()
    }
    const on = await isEnabled()
    localStorage.setItem('hg_autostart_pref', on ? '1' : '0')
  } catch (e) {
    console.warn('Autostart plugin unavailable', e)
  }
}

export async function readAutostartEnabled(): Promise<boolean> {
  if (!isTauri()) {
    return localStorage.getItem('hg_autostart_pref') === '1'
  }
  try {
    const { isEnabled } = await import('@tauri-apps/plugin-autostart')
    return await isEnabled()
  } catch {
    return localStorage.getItem('hg_autostart_pref') === '1'
  }
}

export async function showNotification(
  alertType: 'proximity' | 'app-switch' | 'reminder' | 'info',
  title: string,
  message: string,
): Promise<void> {
  if (!isTauri()) return
  try {
    const { invoke } = await import('@tauri-apps/api/core')
    await invoke('show_alert_notification', {
      alertType,
      title,
      message,
    })
  } catch (error) {
    console.warn('Failed to show notification:', error)
  }
}
