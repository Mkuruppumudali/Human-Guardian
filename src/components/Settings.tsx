import React, { useEffect, useState } from 'react'
import api from '../api'

type SettingsShape = {
  sampleInterval: number
  streamFramesDefault: boolean
  simulateByDefault: boolean
  monitoringPaused: boolean
}

const DEFAULTS: SettingsShape = {
  sampleInterval: 0.8,
  streamFramesDefault: false,
  simulateByDefault: false,
  monitoringPaused: false,
}

export default function Settings({
  open,
  onClose,
  onEditProfile,
  onDataCleared,
}: {
  open: boolean
  onClose: () => void
  onEditProfile?: () => void
  onDataCleared?: () => void
}) {
  const [settings, setSettings] = useState<SettingsShape>(DEFAULTS)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setMessage(null)
    try {
      const raw = window.localStorage.getItem('hg_settings')
      const local = raw ? { ...DEFAULTS, ...JSON.parse(raw) } : DEFAULTS
      setSettings(local)
    } catch {
      setSettings(DEFAULTS)
    }
    api.getSettings().then((remote) => {
      setSettings((prev) => ({ ...prev, monitoringPaused: remote.monitoring_paused }))
    }).catch(() => {
      // API may be offline; local settings still work
    })
  }, [open])

  async function save() {
    setBusy(true)
    setMessage(null)
    try {
      window.localStorage.setItem('hg_settings', JSON.stringify(settings))
      await api.updateSettings({ monitoring_paused: settings.monitoringPaused })
      setMessage('Settings saved.')
      onClose()
    } catch {
      setMessage('Saved locally; could not reach API for pause setting.')
    } finally {
      setBusy(false)
    }
  }

  async function clearData() {
    if (!window.confirm('Delete all local wellness history? This cannot be undone.')) return
    setBusy(true)
    setMessage(null)
    try {
      const result = await api.deleteAllData()
      setMessage(`Removed ${result.removed} history records.`)
      onDataCleared?.()
    } catch {
      setMessage('Could not delete data. Is the Python service running?')
    } finally {
      setBusy(false)
    }
  }

  function resetDefaults() {
    setSettings(DEFAULTS)
  }

  if (!open) return null

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 2000 }}>
      <div style={{ width: 560, background: '#0b1220', color: '#fff', borderRadius: 8, padding: 20, boxShadow: '0 8px 30px rgba(2,6,23,0.6)' }}>
        <h3 style={{ marginTop: 0 }}>Settings</h3>
        <p style={{ color: '#94a3b8', fontSize: 13 }}>
          All data stays on this device. Webcam frames are analyzed in real time and are not stored.
        </p>

        <div style={{ color: '#cbd5e1', marginTop: 8 }}>
          <label style={{ display: 'block', marginBottom: 12 }}>
            <div style={{ fontSize: 13, marginBottom: 6 }}>Sample interval (seconds)</div>
            <input
              type="number"
              step="0.1"
              min="0.1"
              value={settings.sampleInterval}
              onChange={(e) => setSettings((prev) => ({ ...prev, sampleInterval: Number(e.target.value) }))}
            />
          </label>

          <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
            <input
              type="checkbox"
              checked={settings.streamFramesDefault}
              onChange={(e) => setSettings((prev) => ({ ...prev, streamFramesDefault: e.target.checked }))}
            />
            <span>Preview webcam in dashboard when live (still not saved to disk)</span>
          </label>

          <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
            <input
              type="checkbox"
              checked={settings.simulateByDefault}
              onChange={(e) => setSettings((prev) => ({ ...prev, simulateByDefault: e.target.checked }))}
            />
            <span>Use simulated capture by default (no camera required)</span>
          </label>

          <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
            <input
              type="checkbox"
              checked={settings.monitoringPaused}
              onChange={(e) => setSettings((prev) => ({ ...prev, monitoringPaused: e.target.checked }))}
            />
            <span>Pause webcam monitoring (blocks live analysis)</span>
          </label>
        </div>

        {message ? <p style={{ color: '#7dd3fc', fontSize: 13 }}>{message}</p> : null}

        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginTop: 20, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {onEditProfile ? (
              <button
                type="button"
                onClick={onEditProfile}
                style={{ background: 'transparent', border: '1px solid rgba(6,182,212,0.5)', color: '#a5f3fc', padding: '8px 12px', borderRadius: 6 }}
              >
                Edit profile
              </button>
            ) : null}
            <button
              type="button"
              onClick={clearData}
              disabled={busy}
              style={{ background: 'transparent', border: '1px solid #fb7185', color: '#fecdd3', padding: '8px 12px', borderRadius: 6 }}
            >
              Delete local history
            </button>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" onClick={resetDefaults} style={{ background: 'transparent', border: '1px solid rgba(255,255,255,0.06)', color: '#fff', padding: '8px 12px', borderRadius: 6 }}>Reset</button>
            <button type="button" onClick={onClose} style={{ background: 'transparent', border: '1px solid rgba(255,255,255,0.06)', color: '#fff', padding: '8px 12px', borderRadius: 6 }}>Cancel</button>
            <button type="button" onClick={save} disabled={busy} style={{ background: '#06b6d4', border: 'none', color: '#042027', padding: '8px 12px', borderRadius: 6 }}>Save</button>
          </div>
        </div>
      </div>
    </div>
  )
}
