import { useEffect, useState } from 'react'
import api from '../api'
import {
  EMPTY_PROFILE,
  GENDER_OPTIONS,
  HEALTH_FOCUS_OPTIONS,
  OCCUPATION_OPTIONS,
  REMINDER_OPTIONS,
  WORK_TYPE_OPTIONS,
  type HealthFocus,
  type UserProfile,
  saveProfileToStorage,
} from '../types/profile'

const STEPS = ['Welcome', 'About you', 'Work & hours', 'Health focus', 'Privacy'] as const

const FOCUS_ICONS: Record<string, string> = {
  eye_strain: '👁',
  posture: '🧍',
  fatigue: '🔋',
  stress: '🧠',
  hydration: '💧',
  sleep: '🌙',
}

const FEATURES = [
  { icon: '🎯', title: 'Personal baseline', body: 'Learns your patterns over 7 days — every alert is tuned to you, not averages.' },
  { icon: '🔒', title: 'Stays on your device', body: 'Webcam frames are never saved or uploaded. All AI runs locally.' },
  { icon: '⚡', title: 'Real-time feedback', body: 'Posture, eye strain, and fatigue tracked live — no manual logging.' },
]

type Props = {
  initialProfile?: UserProfile | null
  editMode?: boolean
  onComplete: (profile: UserProfile) => void
  onCancel?: () => void
}

function toggleFocus(list: HealthFocus[], value: HealthFocus): HealthFocus[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value]
}

export default function Onboarding({ initialProfile, editMode, onComplete, onCancel }: Props) {
  const [step, setStep] = useState(0)
  const [profile, setProfile] = useState<UserProfile>({ ...EMPTY_PROFILE, ...initialProfile })
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (initialProfile) setProfile({ ...EMPTY_PROFILE, ...initialProfile })
  }, [initialProfile])

  useEffect(() => {
    if (editMode) setStep(1)
  }, [editMode])

  function update<K extends keyof UserProfile>(key: K, value: UserProfile[K]) {
    setProfile((prev) => ({ ...prev, [key]: value }))
    setError(null)
  }

  function validateStep(): string | null {
    if (step === 1) {
      if (!profile.name.trim()) return 'Please enter your name.'
      if (profile.age != null && (profile.age < 13 || profile.age > 120)) return 'Age must be between 13 and 120.'
    }
    if (step === 2) {
      if (profile.typical_screen_hours < 1 || profile.typical_screen_hours > 16) return 'Screen hours must be between 1 and 16.'
    }
    if (step === 3 && profile.health_focus.length === 0) return 'Select at least one focus area.'
    if (step === 4 && !profile.webcam_consent) return 'Please confirm local webcam processing to continue.'
    return null
  }

  function next() {
    const err = validateStep()
    if (err) { setError(err); return }
    if (step < STEPS.length - 1) setStep((s) => s + 1)
    else finish()
  }

  function back() {
    setError(null)
    if (step > 0) setStep((s) => s - 1)
  }

  async function finish() {
    const err = validateStep()
    if (err) { setError(err); return }
    setSaving(true)
    setError(null)
    const payload: UserProfile = { ...profile, name: profile.name.trim(), onboarding_completed: true }
    try {
      const saved = await api.saveProfile(payload)
      saveProfileToStorage(saved)
      onComplete(saved)
    } catch {
      saveProfileToStorage(payload)
      onComplete(payload)
    } finally {
      setSaving(false)
    }
  }

  const initials = profile.name.trim().slice(0, 2).toUpperCase() || 'HG'
  const totalSteps = STEPS.length
  const progressPct = (step / (totalSteps - 1)) * 100

  return (
    <div className="ob-overlay" role="dialog" aria-modal="true" aria-labelledby="ob-title">
      <div className="ob-card">

        {/* ── Brand strip ── */}
        <div className="ob-brand">
          <div className="ob-brand__mark">HG</div>
          <span className="ob-brand__name">HumanGuardian</span>
          {editMode && onCancel && (
            <button type="button" className="ob-brand__close" onClick={onCancel} aria-label="Close">✕</button>
          )}
        </div>

        {/* ── Progress bar ── */}
        {!editMode && (
          <div className="ob-progress" role="progressbar" aria-valuenow={step + 1} aria-valuemax={totalSteps}>
            <div className="ob-progress__track">
              <div className="ob-progress__fill" style={{ width: `${progressPct}%` }} />
            </div>
            <div className="ob-progress__dots">
              {STEPS.map((label, idx) => (
                <div
                  key={label}
                  className={`ob-dot${idx < step ? ' ob-dot--done' : ''}${idx === step ? ' ob-dot--active' : ''}`}
                  title={label}
                >
                  {idx < step ? '✓' : idx + 1}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ── Step body ── */}
        <div className="ob-body">

          {/* Step 0 — Welcome */}
          {step === 0 && (
            <div className="ob-welcome">
              <div className="ob-welcome__glow" aria-hidden />
              <p className="ob-welcome__eyebrow">On-device health monitoring</p>
              <h2 id="ob-title" className="ob-welcome__title">
                Work smarter.<br />Fatigue less.
              </h2>
              <p className="ob-welcome__sub">
                HumanGuardian watches your posture, eye strain, and energy in real time —
                all on your computer, never in the cloud.
              </p>
              <div className="ob-features">
                {FEATURES.map((f) => (
                  <div key={f.title} className="ob-feature">
                    <span className="ob-feature__icon">{f.icon}</span>
                    <div>
                      <div className="ob-feature__title">{f.title}</div>
                      <div className="ob-feature__body">{f.body}</div>
                    </div>
                  </div>
                ))}
              </div>
              <p className="ob-welcome__note">Takes about 2 minutes to set up.</p>
            </div>
          )}

          {/* Step 1 — About you */}
          {step === 1 && (
            <div className="ob-form-step">
              <div className="ob-step-header">
                <div className="ob-avatar">{initials}</div>
                <div>
                  <h2 id="ob-title" className="ob-step-title">Tell us about yourself</h2>
                  <p className="ob-step-sub">Used to personalise alerts and your wellness baseline.</p>
                </div>
              </div>
              <div className="ob-fields">
                <label className="ob-field">
                  <span className="ob-field__label">Full name <span className="ob-req">*</span></span>
                  <input
                    type="text"
                    className="ob-input"
                    value={profile.name}
                    onChange={(e) => update('name', e.target.value)}
                    placeholder="Your name"
                    autoFocus
                  />
                </label>
                <div className="ob-row">
                  <label className="ob-field">
                    <span className="ob-field__label">Age <span className="ob-opt">optional</span></span>
                    <input
                      type="number"
                      className="ob-input"
                      min={13}
                      max={120}
                      value={profile.age ?? ''}
                      onChange={(e) => update('age', e.target.value ? Number(e.target.value) : null)}
                      placeholder="e.g. 28"
                    />
                  </label>
                  <label className="ob-field">
                    <span className="ob-field__label">Gender <span className="ob-opt">optional</span></span>
                    <select
                      className="ob-input ob-select"
                      value={profile.gender}
                      onChange={(e) => update('gender', e.target.value as UserProfile['gender'])}
                    >
                      {GENDER_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>{o.label}</option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>
            </div>
          )}

          {/* Step 2 — Work & hours */}
          {step === 2 && (
            <div className="ob-form-step">
              <div className="ob-step-header ob-step-header--icon">
                <span className="ob-step-icon">💼</span>
                <div>
                  <h2 id="ob-title" className="ob-step-title">Work & screen habits</h2>
                  <p className="ob-step-sub">Helps schedule smarter reminders around your day.</p>
                </div>
              </div>
              <div className="ob-fields">
                <div className="ob-row">
                  <label className="ob-field">
                    <span className="ob-field__label">Primary role</span>
                    <select
                      className="ob-input ob-select"
                      value={profile.occupation}
                      onChange={(e) => update('occupation', e.target.value as UserProfile['occupation'])}
                    >
                      {OCCUPATION_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>{o.label}</option>
                      ))}
                    </select>
                  </label>
                  <label className="ob-field">
                    <span className="ob-field__label">Work type</span>
                    <select
                      className="ob-input ob-select"
                      value={profile.work_type}
                      onChange={(e) => update('work_type', e.target.value as UserProfile['work_type'])}
                    >
                      {WORK_TYPE_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>{o.label}</option>
                      ))}
                    </select>
                  </label>
                </div>
                <label className="ob-field">
                  <div className="ob-slider-header">
                    <span className="ob-field__label">Daily screen time</span>
                    <span className="ob-slider-value">{profile.typical_screen_hours}h / day</span>
                  </div>
                  <input
                    type="range"
                    className="ob-slider"
                    min={1}
                    max={16}
                    value={profile.typical_screen_hours}
                    onChange={(e) => update('typical_screen_hours', Number(e.target.value))}
                  />
                  <div className="ob-slider-ticks">
                    <span>1h</span><span>4h</span><span>8h</span><span>12h</span><span>16h</span>
                  </div>
                </label>
                <div className="ob-row ob-row--3">
                  <label className="ob-field">
                    <span className="ob-field__label">Wake up</span>
                    <input type="time" className="ob-input" value={profile.wake_time} onChange={(e) => update('wake_time', e.target.value)} />
                  </label>
                  <label className="ob-field">
                    <span className="ob-field__label">Work starts</span>
                    <input type="time" className="ob-input" value={profile.work_start} onChange={(e) => update('work_start', e.target.value)} />
                  </label>
                  <label className="ob-field">
                    <span className="ob-field__label">Work ends</span>
                    <input type="time" className="ob-input" value={profile.work_end} onChange={(e) => update('work_end', e.target.value)} />
                  </label>
                </div>
              </div>
            </div>
          )}

          {/* Step 3 — Health focus & reminders */}
          {step === 3 && (
            <div className="ob-form-step">
              <div className="ob-step-header ob-step-header--icon">
                <span className="ob-step-icon">🎯</span>
                <div>
                  <h2 id="ob-title" className="ob-step-title">What should we focus on?</h2>
                  <p className="ob-step-sub">Pick the areas that matter most — you can change these any time.</p>
                </div>
              </div>
              <div className="ob-fields">
                <div className="ob-focus-grid">
                  {HEALTH_FOCUS_OPTIONS.map((o) => {
                    const on = profile.health_focus.includes(o.value)
                    return (
                      <label key={o.value} className={`ob-focus-chip${on ? ' ob-focus-chip--on' : ''}`}>
                        <input
                          type="checkbox"
                          checked={on}
                          onChange={() => update('health_focus', toggleFocus(profile.health_focus, o.value))}
                        />
                        <span className="ob-focus-chip__icon">{FOCUS_ICONS[o.value] ?? '✦'}</span>
                        <span className="ob-focus-chip__label">{o.label}</span>
                        {on && <span className="ob-focus-chip__check">✓</span>}
                      </label>
                    )
                  })}
                </div>
                <div className="ob-row">
                  <label className="ob-field">
                    <span className="ob-field__label">💧 Water reminders</span>
                    <select
                      className="ob-input ob-select"
                      value={profile.water_reminder}
                      onChange={(e) => update('water_reminder', e.target.value as UserProfile['water_reminder'])}
                    >
                      {REMINDER_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>{o.label}</option>
                      ))}
                    </select>
                  </label>
                  <label className="ob-field">
                    <span className="ob-field__label">⏸ Break reminders</span>
                    <select
                      className="ob-input ob-select"
                      value={profile.break_reminder}
                      onChange={(e) => update('break_reminder', e.target.value as UserProfile['break_reminder'])}
                    >
                      {REMINDER_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>{o.label}</option>
                      ))}
                    </select>
                  </label>
                </div>
                <label className="ob-checkbox">
                  <input
                    type="checkbox"
                    checked={profile.notifications_enabled}
                    onChange={(e) => update('notifications_enabled', e.target.checked)}
                  />
                  <span>Enable desktop notifications for reminders</span>
                </label>
              </div>
            </div>
          )}

          {/* Step 4 — Privacy */}
          {step === 4 && (
            <div className="ob-form-step">
              <div className="ob-step-header ob-step-header--icon">
                <span className="ob-step-icon">🔒</span>
                <div>
                  <h2 id="ob-title" className="ob-step-title">Privacy & permissions</h2>
                  <p className="ob-step-sub">Everything stays on this computer. Nothing is sent to any server.</p>
                </div>
              </div>
              <div className="ob-fields">
                <div className="ob-privacy-cards">
                  <div className="ob-privacy-card">
                    <span className="ob-privacy-card__icon">🎥</span>
                    <div>
                      <div className="ob-privacy-card__title">Webcam — on-device only</div>
                      <div className="ob-privacy-card__body">
                        Frames are analyzed live by the local Python service. No video is saved or uploaded.
                        You may need to allow camera access in Windows Settings → Privacy → Camera.
                      </div>
                    </div>
                  </div>
                  <div className="ob-privacy-card">
                    <span className="ob-privacy-card__icon">🗄</span>
                    <div>
                      <div className="ob-privacy-card__title">Local SQLite storage</div>
                      <div className="ob-privacy-card__body">
                        Only wellness scores and your profile are stored on disk — never raw biometrics.
                      </div>
                    </div>
                  </div>
                  <div className="ob-privacy-card">
                    <span className="ob-privacy-card__icon">🩺</span>
                    <div>
                      <div className="ob-privacy-card__title">Not a medical device</div>
                      <div className="ob-privacy-card__body">
                        HumanGuardian compares your patterns to your own baseline. It does not diagnose or treat any condition.
                      </div>
                    </div>
                  </div>
                </div>
                <label className="ob-checkbox ob-checkbox--accent">
                  <input
                    type="checkbox"
                    checked={profile.webcam_consent}
                    onChange={(e) => update('webcam_consent', e.target.checked)}
                  />
                  <span>I agree to local webcam processing for fatigue, posture, and eye-strain monitoring <span className="ob-req">*</span></span>
                </label>
              </div>
            </div>
          )}

          {error && <p className="ob-error" role="alert">{error}</p>}
        </div>

        {/* ── Footer ── */}
        <footer className="ob-footer">
          <div>
            {editMode && onCancel ? (
              <button type="button" className="btn-ghost" onClick={onCancel}>Cancel</button>
            ) : step > 0 ? (
              <button type="button" className="btn-ghost" onClick={back} disabled={saving}>← Back</button>
            ) : <span />}
          </div>
          <div className="ob-footer__right">
            {!editMode && (
              <span className="ob-footer__step">{step + 1} of {totalSteps}</span>
            )}
            <button type="button" className="btn-primary ob-next" onClick={next} disabled={saving}>
              {saving ? 'Saving…' : step === STEPS.length - 1 ? (editMode ? 'Save changes' : 'Get started') : step === 0 ? 'Get started' : 'Continue →'}
            </button>
          </div>
        </footer>

      </div>
    </div>
  )
}
