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

const STEPS = ['Welcome', 'About you', 'Work & screen time', 'Reminders', 'Privacy'] as const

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
      if (profile.age != null && (profile.age < 13 || profile.age > 120)) {
        return 'Age must be between 13 and 120.'
      }
    }
    if (step === 2) {
      if (profile.typical_screen_hours < 1 || profile.typical_screen_hours > 16) {
        return 'Typical screen hours must be between 1 and 16.'
      }
    }
    if (step === 3 && profile.health_focus.length === 0) {
      return 'Select at least one health focus area.'
    }
    if (step === 4) {
      if (!profile.webcam_consent) {
        return 'Please confirm local webcam processing to use AI wellness features.'
      }
    }
    return null
  }

  function next() {
    const err = validateStep()
    if (err) {
      setError(err)
      return
    }
    if (step < STEPS.length - 1) setStep((s) => s + 1)
    else finish()
  }

  function back() {
    setError(null)
    if (step > 0) setStep((s) => s - 1)
  }

  async function finish() {
    const err = validateStep()
    if (err) {
      setError(err)
      return
    }
    setSaving(true)
    setError(null)
    const payload: UserProfile = {
      ...profile,
      name: profile.name.trim(),
      onboarding_completed: true,
    }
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

  return (
    <div className="onboarding-overlay" role="dialog" aria-modal="true" aria-labelledby="onboarding-title">
      <div className="onboarding-card">
        <header className="onboarding-header">
          <div className="brand-mark">HG</div>
          <div>
            <p className="eyebrow">{editMode ? 'Edit profile' : 'First-time setup'}</p>
            <h2 id="onboarding-title">
              {editMode ? 'Update your wellness profile' : 'Welcome to HumanGuardian AI'}
            </h2>
          </div>
        </header>

        <div className="onboarding-steps" aria-label="Setup progress">
          {STEPS.map((label, idx) => (
            <span
              key={label}
              className={`onboarding-step${idx === step ? ' onboarding-step--active' : ''}${idx < step ? ' onboarding-step--done' : ''}`}
            >
              {idx + 1}. {label}
            </span>
          ))}
        </div>

        <div className="onboarding-body">
          {step === 0 && (
            <>
              <p className="onboarding-lead">
                We will personalize fatigue, posture, and eye-strain alerts using your habits.
                All data stays on this device.
              </p>
              <ul className="onboarding-bullets">
                <li>7-day baseline learning for your Digital Wellness Twin</li>
                <li>Smart breaks, hydration, and posture reminders</li>
                <li>No cloud upload — webcam frames are not stored</li>
              </ul>
              <p className="onboarding-note">This takes about 2 minutes.</p>
            </>
          )}

          {step === 1 && (
            <div className="onboarding-form">
              <label className="field">
                <span>Full name *</span>
                <input
                  type="text"
                  value={profile.name}
                  onChange={(e) => update('name', e.target.value)}
                  placeholder="Your name"
                  autoFocus
                />
              </label>
              <label className="field">
                <span>Age (optional)</span>
                <input
                  type="number"
                  min={13}
                  max={120}
                  value={profile.age ?? ''}
                  onChange={(e) => update('age', e.target.value ? Number(e.target.value) : null)}
                  placeholder="e.g. 28"
                />
              </label>
              <label className="field">
                <span>Gender (optional)</span>
                <select value={profile.gender} onChange={(e) => update('gender', e.target.value as UserProfile['gender'])}>
                  {GENDER_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
              </label>
            </div>
          )}

          {step === 2 && (
            <div className="onboarding-form">
              <label className="field">
                <span>Primary role</span>
                <select
                  value={profile.occupation}
                  onChange={(e) => update('occupation', e.target.value as UserProfile['occupation'])}
                >
                  {OCCUPATION_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Work type</span>
                <select
                  value={profile.work_type}
                  onChange={(e) => update('work_type', e.target.value as UserProfile['work_type'])}
                >
                  {WORK_TYPE_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Typical daily screen hours</span>
                <input
                  type="range"
                  min={1}
                  max={16}
                  value={profile.typical_screen_hours}
                  onChange={(e) => update('typical_screen_hours', Number(e.target.value))}
                />
                <strong className="range-value">{profile.typical_screen_hours} hours</strong>
              </label>
              <div className="field-row">
                <label className="field">
                  <span>Wake-up time</span>
                  <input type="time" value={profile.wake_time} onChange={(e) => update('wake_time', e.target.value)} />
                </label>
                <label className="field">
                  <span>Work starts</span>
                  <input type="time" value={profile.work_start} onChange={(e) => update('work_start', e.target.value)} />
                </label>
                <label className="field">
                  <span>Work ends</span>
                  <input type="time" value={profile.work_end} onChange={(e) => update('work_end', e.target.value)} />
                </label>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="onboarding-form">
              <p className="onboarding-lead">What do you want HumanGuardian to focus on?</p>
              <div className="chip-grid">
                {HEALTH_FOCUS_OPTIONS.map((o) => (
                  <label key={o.value} className={`chip${profile.health_focus.includes(o.value) ? ' chip--on' : ''}`}>
                    <input
                      type="checkbox"
                      checked={profile.health_focus.includes(o.value)}
                      onChange={() => update('health_focus', toggleFocus(profile.health_focus, o.value))}
                    />
                    {o.label}
                  </label>
                ))}
              </div>
              <label className="field">
                <span>Water reminders</span>
                <select
                  value={profile.water_reminder}
                  onChange={(e) => update('water_reminder', e.target.value as UserProfile['water_reminder'])}
                >
                  {REMINDER_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Break reminders</span>
                <select
                  value={profile.break_reminder}
                  onChange={(e) => update('break_reminder', e.target.value as UserProfile['break_reminder'])}
                >
                  {REMINDER_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
              </label>
              <label className="field field--checkbox">
                <input
                  type="checkbox"
                  checked={profile.notifications_enabled}
                  onChange={(e) => update('notifications_enabled', e.target.checked)}
                />
                <span>Enable desktop reminders (when supported)</span>
              </label>
            </div>
          )}

          {step === 4 && (
            <div className="onboarding-form">
              <p className="onboarding-lead">Privacy & permissions</p>
              <div className="privacy-box">
                <p>HumanGuardian AI does not diagnose disease. It compares your patterns to your own baseline.</p>
                <p>Webcam video is analyzed in real time on this computer and is not saved to disk or uploaded.</p>
                <p>Only wellness scores and your profile are stored locally in SQLite.</p>
              </div>
              <label className="field field--checkbox">
                <input
                  type="checkbox"
                  checked={profile.webcam_consent}
                  onChange={(e) => update('webcam_consent', e.target.checked)}
                />
                <span>
                  I agree to local webcam processing for fatigue, posture, and eye-strain awareness *
                </span>
              </label>
            </div>
          )}

          {error ? <p className="onboarding-error">{error}</p> : null}
        </div>

        <footer className="onboarding-footer">
          {editMode && onCancel ? (
            <button type="button" className="btn-ghost" onClick={onCancel}>Cancel</button>
          ) : (
            <span />
          )}
          <div className="onboarding-footer-actions">
            {step > 0 ? (
              <button type="button" className="btn-ghost" onClick={back} disabled={saving}>Back</button>
            ) : null}
            <button type="button" className="btn-primary" onClick={next} disabled={saving}>
              {saving ? 'Saving…' : step === STEPS.length - 1 ? (editMode ? 'Save profile' : 'Finish setup') : 'Continue'}
            </button>
          </div>
        </footer>
      </div>
    </div>
  )
}
