export type MovementMetrics = {
  posture_state?: string
  sitting_duration_sec?: number
  sitting_duration_min?: number
  longest_sitting_session_sec?: number
  longest_sitting_session_min?: number
  standing_count?: number
  last_stood_at?: string | null
  micro_movement_index?: number
  movement_score?: number
  posture_score?: number
  detection_source?: string
  input_active?: boolean
}

export type VisionMetrics = {
  face_width_ratio?: number
  distance_status?: string
  brightness?: number
  lighting_status?: string
  focus_duration_sec?: number
  eye_health_score?: number
  blink_score?: number
  distance_score?: number
  lighting_score?: number
  calibrated?: boolean
}

import { useTranslation } from '../i18n'

type Props = {
  movement?: MovementMetrics | null
  vision?: VisionMetrics | null
  live: boolean
  onCalibrate?: () => void
  calibrating?: boolean
  calibrationGuideActive?: boolean
  onDismissCalibrationGuide?: () => void
}

function formatMinutes(min: number) {
  const m = Math.max(0, Math.floor(min))
  if (m < 60) return `${m} min`
  const h = Math.floor(m / 60)
  const r = m % 60
  return r ? `${h}h ${r}m` : `${h}h`
}

function formatFocus(sec: number) {
  const m = Math.floor(sec / 60)
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)}h ${m % 60}m`
}

function statusLabel(value: string | undefined, map: Record<string, string>) {
  if (!value) return '—'
  return map[value] ?? value.replace(/_/g, ' ')
}

function scoreTone(score: number) {
  if (score >= 75) return 'good'
  if (score >= 50) return 'warn'
  return 'danger'
}

export default function MovementVisionPanel({
  movement,
  vision,
  live,
  onCalibrate,
  calibrating,
  calibrationGuideActive,
  onDismissCalibrationGuide,
}: Props) {
  const { t } = useTranslation()
  const sitMin = Number(movement?.sitting_duration_min ?? 0)
  const longestSitMin = Number(movement?.longest_sitting_session_min ?? 0)
  const movementScore = Number(movement?.movement_score ?? 0)
  const postureScore = Number(movement?.posture_score ?? 0)
  const postureQuality = postureScore > 0 ? 100 - postureScore : 0
  const eyeScore = Number(vision?.eye_health_score ?? 0)
  const posture = movement?.posture_state ?? 'unknown'
  const inferred = movement?.detection_source === 'input_inferred'

  return (
    <section className="mv-grid" aria-label="Movement and vision protection">
      <article className="panel mv-panel">
        <div className="panel__header">
          <div>
            <p className="eyebrow">Movement monitor</p>
            <h3>Sitting, standing &amp; activity</h3>
          </div>
          <span className={`pill pill--${posture === 'sitting' ? 'warn' : 'good'}`}>
            {statusLabel(posture, {
              sitting: 'Sitting',
              standing: 'Standing',
              away: 'Away',
              unknown: live ? 'Detecting…' : 'Idle',
            })}
          </span>
        </div>
        <div className="mv-stats">
          <div className="mv-stat">
            <span>Current sitting</span>
            <strong>{live ? formatMinutes(sitMin) : '—'}</strong>
          </div>
          <div className="mv-stat">
            <span>Longest session today</span>
            <strong>{live ? formatMinutes(longestSitMin) : '—'}</strong>
          </div>
          <div className="mv-stat">
            <span>Standing breaks</span>
            <strong>{live ? String(movement?.standing_count ?? 0) : '—'}</strong>
          </div>
          <div className="mv-stat">
            <span>Micro-movement</span>
            <strong>{live ? `${Math.round(Number(movement?.micro_movement_index ?? 0) * 100)}%` : '—'}</strong>
          </div>
          <div className={`mv-score mv-score--${scoreTone(postureQuality || movementScore)}`}>
            <span>Posture quality</span>
            <strong>{live && postureQuality ? `${postureQuality}/100` : '—'}</strong>
          </div>
          <div className={`mv-score mv-score--${scoreTone(movementScore)}`}>
            <span>Movement score</span>
            <strong>{live ? `${movementScore}/100` : '—'}</strong>
          </div>
        </div>
        <p className="mv-caption">
          {live
            ? inferred
              ? 'Camera view lost — sitting estimated from keyboard and mouse activity.'
              : 'Uses webcam pose plus keyboard/mouse activity when the camera cannot see you.'
            : 'Start Live to track movement from your webcam.'}
        </p>
      </article>

      <article className="panel mv-panel">
        <div className="panel__header">
          <div>
            <p className="eyebrow">Vision protection</p>
            <h3>Distance, lighting &amp; eye health</h3>
          </div>
          <span className={`pill pill--${scoreTone(eyeScore)}`}>
            {live && eyeScore ? `Eye ${eyeScore}%` : 'Eye health'}
          </span>
        </div>
        <div className="mv-stats">
          <div className="mv-stat">
            <span>Screen distance</span>
            <strong>
              {live
                ? statusLabel(vision?.distance_status, {
                    ok: 'Comfortable',
                    too_close: 'Too close',
                    too_far: 'Too far',
                    unknown: '—',
                  })
                : '—'}
            </strong>
          </div>
          <div className="mv-stat">
            <span>Lighting</span>
            <strong>
              {live
                ? statusLabel(vision?.lighting_status, {
                    ok: 'Good',
                    low: 'Too dark',
                    bright: 'Bright',
                    unknown: '—',
                  })
                : '—'}
            </strong>
          </div>
          <div className="mv-stat">
            <span>Focus streak</span>
            <strong>{live ? formatFocus(Number(vision?.focus_duration_sec ?? 0)) : '—'}</strong>
          </div>
          <div className={`mv-score mv-score--${scoreTone(eyeScore)}`}>
            <span>Eye health</span>
            <strong>{live ? `${eyeScore}/100` : '—'}</strong>
          </div>
        </div>
        {live ? (
          <button type="button" className="mv-calibrate" onClick={onCalibrate} disabled={calibrating}>
            {calibrating ? 'Calibrating…' : vision?.calibrated ? 'Recalibrate distance' : 'Calibrate screen distance'}
          </button>
        ) : null}
        {calibrationGuideActive ? (
          <section className="info-callout" style={{ marginTop: 12 }} aria-labelledby="calibration-guide-title">
            <h4 id="calibration-guide-title" style={{ margin: '0 0 4px', fontSize: 13, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>{t('visionCal.title')}</span>
              <button
                type="button"
                onClick={onDismissCalibrationGuide}
                style={{ background: 'none', border: 'none', color: 'var(--muted)', cursor: 'pointer', fontSize: 11, padding: 0 }}
              >
                {t('visionCal.dismiss')}
              </button>
            </h4>
            <p style={{ margin: 0, fontSize: 12, lineHeight: 1.4 }}>
              {t('visionCal.body')}
            </p>
          </section>
        ) : null}
        <p className="mv-caption">
          {live
            ? vision?.calibrated
              ? 'Distance is compared to your calibrated comfortable position.'
              : 'Auto-calibrates in ~30s, or click Calibrate at your preferred distance.'
            : 'Monitors blink rate, face distance, lighting, and continuous focus.'}
        </p>
      </article>
    </section>
  )
}
