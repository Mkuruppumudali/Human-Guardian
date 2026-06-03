import React from 'react'

type Props = {
  open: boolean
  onClose: () => void
  consentGiven: boolean
  setConsentGiven: (v: boolean) => void
}

export default function Preferences({ open, onClose, consentGiven, setConsentGiven }: Props) {
  if (!open) return null

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 2000 }}>
      <div style={{ width: 520, background: '#0b1220', color: '#fff', borderRadius: 8, padding: 20, boxShadow: '0 8px 30px rgba(2,6,23,0.6)' }}>
        <h3 style={{ marginTop: 0 }}>Preferences</h3>
        <p style={{ color: '#cbd5e1' }}>Control local-only settings for webcam capture and privacy.</p>

        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 12 }}>
          <input id="pref-consent" type="checkbox" checked={consentGiven} onChange={(e) => setConsentGiven(e.target.checked)} />
          <label htmlFor="pref-consent">Allow local webcam capture and processing (data never leaves this device)</label>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 20 }}>
          <button onClick={onClose} style={{ background: 'transparent', border: '1px solid rgba(255,255,255,0.06)', color: '#fff', padding: '8px 12px', borderRadius: 6 }}>Close</button>
          <button onClick={onClose} style={{ background: '#06b6d4', border: 'none', color: '#042027', padding: '8px 12px', borderRadius: 6 }}>Save</button>
        </div>
      </div>
    </div>
  )
}
