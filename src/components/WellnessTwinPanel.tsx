import { useCallback, useEffect, useState } from 'react'
import api from '../api'
import { useTranslation } from '../i18n'
import { apiErrorParams, describeApiError } from '../lib/apiErrors'

type LoadState = 'loading' | 'ready' | 'error'

export default function WellnessTwinPanel() {
  const { t } = useTranslation()
  const [twin, setTwin] = useState<Record<string, unknown> | null>(null)
  const [burnout, setBurnout] = useState<Record<string, unknown> | null>(null)
  const [loadState, setLoadState] = useState<LoadState>('loading')
  const [errorKey, setErrorKey] = useState<string | null>(null)
  const [errorParams, setErrorParams] = useState<Record<string, string | number>>({})

  const load = useCallback(async () => {
    setLoadState('loading')
    setErrorKey(null)
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      setErrorKey('errors.timeout')
      setErrorParams({})
      setLoadState('error')
    }, 30_000)
    try {
      const [twinData, burnoutData] = await Promise.all([api.getWellnessTwin(), api.getBurnout()])
      clearTimeout(timer)
      if (timedOut) return
      setTwin(twinData)
      setBurnout(burnoutData)
      setLoadState('ready')
    } catch (err) {
      clearTimeout(timer)
      if (timedOut) return
      setErrorKey(describeApiError(err))
      setErrorParams(apiErrorParams(err))
      setLoadState('error')
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const pct = Number(twin?.learning_percent ?? 0)
  const ready = Boolean(twin?.baseline_ready)
  const samples = Number(twin?.samples ?? 0)
  const burnoutInsufficient = burnout?.label === 'insufficient_data'
  const burnoutLevel = String(burnout?.risk_level ?? '—')
  const burnoutScore = String(burnout?.risk_score ?? '—')
  const burnoutSamplesRemaining = Number(burnout?.samples_remaining ?? 0)
  const burnoutSamplesNeeded = Number(burnout?.samples_needed ?? 5)

  if (loadState === 'loading') {
    return (
      <article className="panel panel--wide" aria-busy="true" aria-live="polite">
        <div className="panel__header">
          <div>
            <p className="eyebrow">{t('baseline.eyebrow')}</p>
            <h3>{t('baseline.title')}</h3>
          </div>
          <span className="pill pill--info">{t('baseline.statusLearning')}</span>
        </div>
        <p className="empty-state">{t('burnout.loading')}</p>
        <div className="skeleton-bar" aria-hidden />
      </article>
    )
  }

  if (loadState === 'error') {
    return (
      <article className="panel panel--wide">
        <div className="panel__header">
          <div>
            <p className="eyebrow">{t('baseline.eyebrow')}</p>
            <h3>{t('baseline.title')}</h3>
          </div>
        </div>
        <p className="empty-state empty-state--error" role="alert">
          {errorKey ? t(errorKey, errorParams) : t('baseline.loadError')}
        </p>
        <button type="button" className="btn-primary" onClick={load}>
          {t('baseline.retry')}
        </button>
      </article>
    )
  }

  const twinMessage = ready
    ? t('baseline.twinActive')
    : t('baseline.twinLearning', { pct, samples })

  return (
    <article className="panel panel--wide">
      <div className="panel__header">
        <div>
          <p className="eyebrow">{t('baseline.eyebrow')}</p>
          <h3>{t('baseline.title')}</h3>
        </div>
        <span className="pill">{ready ? t('baseline.statusActive') : t('baseline.statusLearning')}</span>
      </div>

      <p className="onboarding-lead">{twinMessage}</p>

      <div
        className="baseline-progress"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        aria-label={t('baseline.learningProgress', { pct, samples })}
      >
        <div className="baseline-progress__fill" style={{ width: `${pct}%` }} />
      </div>
      <p className="baseline-progress__label">
        {t('baseline.learningProgress', { pct, samples })}
      </p>

      {!ready && samples < 10 ? (
        <section className="info-callout" aria-labelledby="baseline-tip-title">
          <h4 id="baseline-tip-title">{t('baseline.tipTitle')}</h4>
          <p>{t('baseline.tipBody')}</p>
        </section>
      ) : null}

      <div className="metrics-grid" aria-label={t('metrics.summaryLabel')}>
        <div className="metric-card metric-card--good">
          <span className="metric-card__label">{t('baseline.normalWellness')}</span>
          <strong className="metric-card__value">
            {ready ? `${String(twin?.normal_wellness ?? '—')}%` : '—'}
          </strong>
        </div>
        <div className="metric-card metric-card--warn">
          <span className="metric-card__label">{t('baseline.normalFatigue')}</span>
          <strong className="metric-card__value">{ready ? String(twin?.normal_fatigue ?? '—') : '—'}</strong>
        </div>
        <div className="metric-card metric-card--danger">
          <span className="metric-card__label">{t('baseline.normalEyeStrain')}</span>
          <strong className="metric-card__value">{ready ? String(twin?.normal_eye_strain ?? '—') : '—'}</strong>
        </div>
        <div className="metric-card metric-card--info">
          <span className="metric-card__label">{t('baseline.screenTodayTypical')}</span>
          <strong className="metric-card__value">
            {String(twin?.today_screen_hours ?? '—')}h / {String(twin?.typical_screen_hours ?? '—')}h
          </strong>
        </div>
      </div>

      {burnout ? (
        <section
          className={`privacy-box${burnoutInsufficient ? ' privacy-box--muted' : ''}`}
          style={{ marginTop: 16 }}
          aria-labelledby="burnout-heading"
        >
          {burnoutInsufficient ? (
            <>
              <h4 id="burnout-heading" style={{ margin: '0 0 8px' }}>
                {t('burnout.insufficientTitle')}
              </h4>
              <p style={{ margin: 0, fontSize: 13 }}>{t('burnout.insufficientBody')}</p>
              <p style={{ margin: '8px 0 0', fontSize: 13, opacity: 0.75 }}>
                {t('burnout.insufficientProgress', {
                  remaining: burnoutSamplesRemaining,
                  needed: burnoutSamplesNeeded,
                })}
              </p>
              {Array.isArray(burnout.factors) && burnout.factors.length > 0 ? (
                <ul style={{ margin: '12px 0 0', paddingLeft: 18, fontSize: 13 }}>
                  {(burnout.factors as string[]).map((f) => (
                    <li key={f}>{f}</li>
                  ))}
                </ul>
              ) : null}
            </>
          ) : (
            <>
              <h4 id="burnout-heading" style={{ margin: '0 0 8px' }}>
                {t('burnout.title', { level: burnoutLevel, score: burnoutScore })}
              </h4>
              <p style={{ margin: 0, fontSize: 13 }}>{String(burnout.message)}</p>
              <p className="eyebrow" style={{ marginTop: 12, marginBottom: 4 }}>
                {t('burnout.factorsHeading')}
              </p>
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
                {((burnout.factors as string[]) ?? []).map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
            </>
          )}
        </section>
      ) : null}
    </article>
  )
}
