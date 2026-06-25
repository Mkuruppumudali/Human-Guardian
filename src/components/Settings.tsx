import React, { useEffect, useState } from 'react'
import api, { type ClassifierRule, deleteAccount } from '../api'
import { LOCALE_OPTIONS, getLocale, setLocale, useTranslation } from '../i18n'
import { apiErrorParams, describeApiError } from '../lib/apiErrors'
import { useModalA11y } from '../lib/useModalA11y'
import { readAutostartEnabled, setAutostart } from '../lib/tauriBridge'

type SettingsShape = {
  monitoringPaused: boolean
  autostartEnabled: boolean
}

const DEFAULTS: SettingsShape = {
  monitoringPaused: false,
  autostartEnabled: false,
}

export default function Settings({
  open,
  onClose,
  onEditProfile,
  onDataCleared,
  onSaved,
  onAccountDeleted,
}: {
  open: boolean
  onClose: () => void
  onEditProfile?: () => void
  onDataCleared?: () => void
  onSaved?: (settings: SettingsShape) => void
  onAccountDeleted?: () => void
}) {
  const { t } = useTranslation()
  const panelRef = useModalA11y(open, onClose)
  const [settings, setSettings] = useState<SettingsShape>(DEFAULTS)
  const [locale, setLocaleState] = useState(getLocale)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [deleteConfirm, setDeleteConfirm] = useState(false)

  // Classifier rules state
  const [rules, setRules] = useState<ClassifierRule[]>([])
  const [newPattern, setNewPattern] = useState('')
  const [newCategory, setNewCategory] = useState<ClassifierRule['category']>('work')
  const [rulesBusy, setRulesBusy] = useState(false)
  const [rulesMessage, setRulesMessage] = useState<string | null>(null)
  const [postureMinutes, setPostureMinutes] = useState(() =>
    parseInt(localStorage.getItem('hg-posture-alert-minutes') ?? '1', 10) || 1
  )

  useEffect(() => {
    if (!open) return
    setMessage(null)
    setRulesMessage(null)
    Promise.all([api.getSettings().catch(() => null), readAutostartEnabled()]).then(([remote, autostart]) => {
      setSettings({
        monitoringPaused: remote?.monitoring_paused ?? DEFAULTS.monitoringPaused,
        autostartEnabled: remote?.autostart_enabled ?? autostart,
      })
    })
    api.getClassifierRules().then((res) => setRules(res.items)).catch(() => {})
  }, [open])

  async function addRule() {
    const pattern = newPattern.trim()
    if (!pattern) return
    setRulesBusy(true)
    setRulesMessage(null)
    try {
      const rule = await api.addClassifierRule(pattern, newCategory)
      setRules((prev) => [...prev, rule])
      setNewPattern('')
      setRulesMessage('Rule added.')
    } catch (err) {
      setRulesMessage(t(describeApiError(err), apiErrorParams(err)))
    } finally {
      setRulesBusy(false)
    }
  }

  async function deleteRule(id: number) {
    setRulesBusy(true)
    try {
      await api.deleteClassifierRule(id)
      setRules((prev) => prev.filter((r) => r.id !== id))
    } catch {
      setRulesMessage('Failed to delete rule.')
    } finally {
      setRulesBusy(false)
    }
  }

  async function save() {
    setBusy(true)
    setMessage(null)
    localStorage.setItem('hg-posture-alert-minutes', String(postureMinutes))
    try {
      await api.updateSettings({
        monitoring_paused: settings.monitoringPaused,
        autostart_enabled: settings.autostartEnabled,
      })
      await setAutostart(settings.autostartEnabled)
      setMessage(t('settings.saved'))
      onSaved?.(settings)
      onClose()
    } catch {
      setMessage(t('settings.savedLocalOnly'))
      onSaved?.(settings)
    } finally {
      setBusy(false)
    }
  }

  async function clearData() {
    if (!window.confirm(t('settings.deleteConfirm'))) return
    setBusy(true)
    setMessage(null)
    try {
      const result = await api.deleteAllData()
      setMessage(t('settings.deleted', { count: result.removed }))
      onDataCleared?.()
    } catch (err) {
      setMessage(t(describeApiError(err), apiErrorParams(err)))
    } finally {
      setBusy(false)
    }
  }

  async function handleDeleteAccount() {
    if (!deleteConfirm) { setDeleteConfirm(true); return }
    setBusy(true)
    setMessage(null)
    try {
      await deleteAccount()
      localStorage.clear()
      onAccountDeleted?.()
      onClose()
    } catch (err) {
      setMessage(t(describeApiError(err), apiErrorParams(err)))
      setDeleteConfirm(false)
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
        className="modal-card modal-card--settings"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
      >
        <h3 id="settings-title" style={{ marginTop: 0 }}>
          {t('hero.settings')}
        </h3>
        <p className="modal-lead">{t('settings.lead')}</p>

        <div className="prefs-section">
          <label className="prefs-field">
            <span>{t('settings.language')}</span>
            <select
              value={locale}
              onChange={(e) => {
                const next = e.target.value as 'en' | 'es'
                setLocaleState(next)
                setLocale(next)
              }}
              aria-describedby="settings-language-hint"
            >
              {LOCALE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <p id="settings-language-hint" className="modal-hint">
              {t('settings.languageHint')}
            </p>
          </label>

          <label className="prefs-check">
            <input
              type="checkbox"
              checked={settings.monitoringPaused}
              onChange={(e) => setSettings((prev) => ({ ...prev, monitoringPaused: e.target.checked }))}
            />
            <span>{t('settings.pauseMonitoring')}</span>
          </label>

          <label className="prefs-check">
            <input
              type="checkbox"
              checked={settings.autostartEnabled}
              onChange={(e) => setSettings((prev) => ({ ...prev, autostartEnabled: e.target.checked }))}
            />
            <span>{t('settings.autostart')}</span>
          </label>
        </div>

        {message ? <p className="classifier-rules__message">{message}</p> : null}

        <div className="prefs-section" style={{ marginTop: 20 }}>
          <h4 style={{ margin: '0 0 8px', fontSize: 13, textTransform: 'uppercase', letterSpacing: '0.06em', opacity: 0.6 }}>
            Alert behavior
          </h4>
          <label className="prefs-field">
            <span>Posture alert after (minutes)</span>
            <input
              type="number"
              min={1}
              max={60}
              value={postureMinutes}
              onChange={(e) => setPostureMinutes(Math.max(1, parseInt(e.target.value, 10) || 5))}
              style={{ width: 72 }}
            />
          </label>
          <p className="modal-hint" style={{ marginTop: 4 }}>
            Show a posture alert when bad posture is detected for this many minutes in a row. Default: 1 minute.
          </p>
        </div>

        <div className="prefs-section" style={{ marginTop: 20 }}>
          <h4 style={{ margin: '0 0 8px', fontSize: 13, textTransform: 'uppercase', letterSpacing: '0.06em', opacity: 0.6 }}>
            App classifier rules
          </h4>
          <p style={{ margin: '0 0 10px', fontSize: 12, opacity: 0.7 }}>
            Window titles matching a pattern are assigned a category (work / entertainment / break / neutral).
          </p>
          {rules.length > 0 ? (
            <ul style={{ listStyle: 'none', padding: 0, margin: '0 0 10px', display: 'flex', flexDirection: 'column', gap: 4 }}>
              {rules.map((r) => (
                <li key={r.id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                  <code style={{ flex: 1, background: 'rgba(255,255,255,0.07)', padding: '2px 6px', borderRadius: 4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.pattern}</code>
                  <span className={`pill pill--${r.category === 'work' ? 'info' : r.category === 'entertainment' ? 'warn' : 'default'}`} style={{ fontSize: 11 }}>{r.category}</span>
                  <button type="button" className="btn-icon" disabled={rulesBusy} onClick={() => deleteRule(r.id)} aria-label={`Delete rule: ${r.pattern}`} title="Delete rule">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p style={{ fontSize: 12, opacity: 0.5, margin: '0 0 10px' }}>No custom rules yet.</p>
          )}
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <input
              type="text"
              value={newPattern}
              onChange={(e) => setNewPattern(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') addRule() }}
              placeholder="Window title pattern (substring match)"
              maxLength={200}
              style={{ flex: 1, minWidth: 140, fontSize: 13, padding: '4px 8px', borderRadius: 6, border: '1px solid rgba(255,255,255,0.15)', background: 'rgba(255,255,255,0.06)', color: 'inherit' }}
              aria-label="New classifier rule pattern"
            />
            <select
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value as ClassifierRule['category'])}
              style={{ fontSize: 13, padding: '4px 8px', borderRadius: 6, border: '1px solid rgba(255,255,255,0.15)', background: 'rgba(255,255,255,0.06)', color: 'inherit' }}
              aria-label="Category for new rule"
            >
              <option value="work">work</option>
              <option value="entertainment">entertainment</option>
              <option value="break">break</option>
              <option value="neutral">neutral</option>
            </select>
            <button type="button" className="btn-primary" disabled={rulesBusy || !newPattern.trim()} onClick={addRule}>
              Add
            </button>
          </div>
          {rulesMessage ? <p className="classifier-rules__message" style={{ marginTop: 6 }}>{rulesMessage}</p> : null}
        </div>

        {/* Delete account */}
        <div className="prefs-section" style={{ marginTop: 24, borderTop: '1px solid var(--border)', paddingTop: 20 }}>
          <h4 style={{ margin: '0 0 6px', fontSize: 13, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--danger)', opacity: 0.85 }}>
            Danger zone
          </h4>
          <p style={{ margin: '0 0 12px', fontSize: 12, color: 'var(--text-sub)', lineHeight: 1.5 }}>
            Permanently deletes all your wellness data, history, profile, and resets the app. This cannot be undone.
          </p>
          {deleteConfirm ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 14px', borderRadius: 10, background: 'var(--danger-glow)', border: '1px solid var(--danger)' }}>
              <span style={{ fontSize: 13, color: 'var(--danger)', flex: 1, fontWeight: 600 }}>
                Are you sure? This will erase everything.
              </span>
              <button type="button" className="btn-ghost" disabled={busy} onClick={() => setDeleteConfirm(false)} style={{ fontSize: 12 }}>
                Cancel
              </button>
              <button type="button" className="btn-danger" disabled={busy} onClick={handleDeleteAccount} style={{ fontSize: 12 }}>
                {busy ? 'Deleting…' : 'Yes, delete everything'}
              </button>
            </div>
          ) : (
            <button type="button" className="btn-danger" disabled={busy} onClick={handleDeleteAccount}>
              Delete account &amp; all data
            </button>
          )}
        </div>

        <div className="modal-actions modal-actions--split">
          <div className="modal-actions__start">
            {onEditProfile ? (
              <button type="button" className="btn-secondary" onClick={onEditProfile}>
                {t('settings.editProfile')}
              </button>
            ) : null}
            <button type="button" className="btn-danger" disabled={busy} onClick={clearData}>
              {t('settings.deleteHistory')}
            </button>
          </div>
          <div className="modal-actions__end">
            <button type="button" className="btn-ghost" onClick={onClose}>
              {t('preferences.cancel')}
            </button>
            <button type="button" className="btn-primary" disabled={busy} onClick={save}>
              {t('preferences.save')}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
