import type { HealthFocus } from '../types/profile'

const FOCUS_KEYS: HealthFocus[] = [
  'eye_strain',
  'posture',
  'fatigue',
  'stress',
  'burnout',
  'hydration',
]

export function isHealthFocus(value: string): value is HealthFocus {
  return (FOCUS_KEYS as string[]).includes(value)
}

export function healthFocusI18nKey(focus: HealthFocus): string {
  return `healthFocus.${focus}`
}
