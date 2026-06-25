import type { BaselineProgress } from '../api'

type TranslateFn = (path: string, params?: Record<string, string | number>) => string

export function formatBaselineNote(baseline: BaselineProgress | null | undefined, t: TranslateFn): string {
  if (!baseline || !baseline.sample_count || baseline.sample_count === 0) {
    return t('baseline.insufficientSnapshots')
  }

  const samples = baseline.sample_count
  const ready = samples >= 10

  if (ready) {
    return t('baseline.ready', { samples })
  }

  const pct = Math.min(100, Math.round((samples / 50) * 100))
  return t('baseline.learningProgress', { pct, samples })
}
