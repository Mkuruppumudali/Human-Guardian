import React, { useEffect, useState } from 'react'
import api, { type ClassifierRule } from '../api'
import { useTranslation } from '../i18n'
import { apiErrorParams, describeApiError } from '../lib/apiErrors'
import { useModalA11y } from '../lib/useModalA11y'
import type { UserProfile } from '../types/profile'

type CapturePrefs = {
  sampleInterval: number
  streamFramesDefault: boolean
  simulateByDefault: boolean
}

const CAPTURE_DEFAULTS: CapturePrefs = {
  sampleInterval: 0.033,
  streamFramesDefault: false,
  simulateByDefault: false,
}

const CLASSIFIER_CATEGORIES = ['work', 'entertainment', 'break', 'neutral'] as const

function normalizeSampleInterval(value: unknown): number {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return CAPTURE_DEFAULTS.sampleInterval
  if (n >= 0.3) return CAPTURE_DEFAULTS.sampleInterval
  return Math.max(0.02, Math.min(1, n))
}

function readCapturePrefs(): CapturePrefs {
  try {
    const raw = window.localStorage.getItem('hg_settings')
    const parsed = raw ? JSON.parse(raw) : {}
    return {
      ...CAPTURE_DEFAULTS,
      ...parsed,
      sampleInterval: normalizeSampleInterval(parsed.sampleInterval),
    }
  } catch {
    return CAPTURE_DEFAULTS
  }
}

type Props = {
  open: boolean
  onClose: () => void
  consentGiven: boolean
  setConsentGiven: (value: boolean) => void
  profile: UserProfile | null
  onProfileSaved?: (profile: UserProfile) => void
  onCaptureSaved?: (prefs: CapturePrefs) => void
}

export default function Preferences({
  open,
  onClose,
  consentGiven,
  setConsentGiven,
  profile,
  onProfileSaved,
  onCaptureSaved,
}: Props) {
  const { t } = useTranslation()
  const panelRef = useModalA11y(open, onClose)
  const [capture, setCapture] = useState<CapturePrefs>(CAPTURE_DEFAULTS)
  const [notificationsEnabled, setNotificationsEnabled] = useState(true)
  const [rules, setRules] = useState<ClassifierRule[]>([])
  const [pattern, setPattern] = useState('')
  const [category, setCategory] = useState<(typeof CLASSIFIER_CATEGORIES)[number]>('work')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setMessage(null)
    setCapture(readCapturePrefs())
    setNotificationsEnabled(profile?.notifications_enabled ?? true)
    api
      .getClassifierRules()
      .then((res) => setRules(res.items ?? []))
      .catch(() => setRules([]))
  }, [open, profile?.notifications_enabled])

  async function save() {
    setBusy(true)
    setMessage(null)
    try {
      const existing = readCapturePrefs()
      const merged = { ...existing, ...capture }
      window.localStorage.setItem('hg_settings', JSON.stringify(merged))
      onCaptureSaved?.(merged)

      if (profile) {
        const nextProfile: UserProfile = {
          ...profile,
          webcam_consent: consentGiven,
          notifications_enabled: notificationsEnabled,
        }
        const saved = await api.saveProfile(nextProfile)
        onProfileSaved?.(saved)
      }

      setMessage(t('preferences.saved'))
      onClose()
    } catch (err) {
      setMessage(t(describeApiError(err), apiErrorParams(err)))
    } finally {
      setBusy(false)
    }
  }

  async function addRule() {
    const trimmed = pattern.trim()
    if (!trimmed) return
    setBusy(true)
    setMessage(null)
    try {
      const created = await api.addClassifierRule(trimmed, category)
      setRules((prev) => [...prev, created])
      setPattern('')
      setMessage(t('preferences.ruleAdded'))
    } catch (err) {
      setMessage(t(describeApiError(err), apiErrorParams(err)))
    } finally {
      setBusy(false)
    }
  }

  async function removeRule(ruleId: number) {
    setBusy(true)
    setMessage(null)
    try {
      await api.deleteClassifierRule(ruleId)
      setRules((prev) => prev.filter((rule) => rule.id !== ruleId))
    } catch (err) {
      setMessage(t(describeApiError(err), apiErrorParams(err)))
    } finally {
      setBusy(false)
    }
  }

  if (!open) return null

  return (
    <div
      className="modal-overlay"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        ref={panelRef}
        className="modal-card modal-card--settings modal-card--scroll"
        role="dialog"
        aria-modal="true"
        aria-labelledby="preferences-title"
      >
        <h3 id="preferences-title" style={{ marginTop: 0 }}>
          {t('preferences.title')}
        </h3>
        <p className="modal-lead">{t('preferences.lead')}</p>

        <section className="prefs-section" aria-labelledby="prefs-privacy-heading">
          <h4 id="prefs-privacy-heading">{t('preferences.privacyHeading')}</h4>
          <label className="prefs-check">
            <input
              id="pref-consent"
              type="checkbox"
              checked={consentGiven}
              onChange={(e) => setConsentGiven(e.target.checked)}
            />
            <span>{t('preferences.consent')}</span>
          </label>
          <label className="prefs-check">
            <input
              id="pref-notifications"
              type="checkbox"
              checked={notificationsEnabled}
              onChange={(e) => setNotificationsEnabled(e.target.checked)}
            />
            <span>{t('preferences.notifications')}</span>
          </label>
        </section>

        <section className="prefs-section" aria-labelledby="prefs-capture-heading">
          <h4 id="prefs-capture-heading">{t('preferences.captureHeading')}</h4>
          <label className="prefs-field">
            <span>{t('preferences.sampleInterval')}</span>
            <input
              type="number"
              step="0.01"
              min="0.02"
              max="1"
              value={capture.sampleInterval}
              onChange={(e) =>
                setCapture((prev) => ({
                  ...prev,
                  sampleInterval: normalizeSampleInterval(e.target.value),
                }))
              }
            />
          </label>
          <label className="prefs-check">
            <input
              type="checkbox"
              checked={capture.streamFramesDefault}
              onChange={(e) =>
                setCapture((prev) => ({ ...prev, streamFramesDefault: e.target.checked }))
              }
            />
            <span>{t('preferences.streamFrames')}</span>
          </label>
          <label className="prefs-check">
            <input
              type="checkbox"
              checked={capture.simulateByDefault}
              onChange={(e) =>
                setCapture((prev) => ({ ...prev, simulateByDefault: e.target.checked }))
              }
            />
            <span>{t('preferences.simulate')}</span>
          </label>
        </section>

        <section className="classifier-rules" aria-labelledby="prefs-classifier-heading">
          <h4 id="prefs-classifier-heading">{t('preferences.classifierHeading')}</h4>
          <p className="modal-lead">{t('preferences.classifierLead')}</p>
          <div className="classifier-rules__form">
            <label className="field">
              <span>{t('preferences.windowPattern')}</span>
              <input
                type="text"
                value={pattern}
                placeholder={t('preferences.patternPlaceholder')}
                onChange={(e) => setPattern(e.target.value)}
              />
            </label>
            <label className="field">
              <span>{t('preferences.categoryLabel')}</span>
              <select value={category} onChange={(e) => setCategory(e.target.value as typeof category)}>
                {CLASSIFIER_CATEGORIES.map((value) => (
                  <option key={value} value={value}>
                    {t(`preferences.category.${value}`)}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className="btn-secondary" disabled={busy || !pattern.trim()} onClick={addRule}>
              {t('preferences.addRule')}
            </button>
          </div>
          {rules.length ? (
            <ul className="classifier-rules__list">
              {rules.map((rule) => (
                <li key={rule.id}>
                  <span>
                    <strong>{t(`preferences.category.${rule.category}`)}</strong> — {rule.pattern}
                  </span>
                  <button type="button" className="btn-ghost" disabled={busy} onClick={() => removeRule(rule.id)}>
                    {t('preferences.removeRule')}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="modal-lead">{t('preferences.noRules')}</p>
          )}
        </section>

        {message ? <p className="classifier-rules__message">{message}</p> : null}

        <div className="modal-actions">
          <button type="button" className="btn-ghost" onClick={onClose}>
            {t('preferences.cancel')}
          </button>
          <button type="button" className="btn-primary" disabled={busy} onClick={save}>
            {t('preferences.save')}
          </button>
        </div>
      </div>
    </div>
  )
}
