import { useState, useEffect } from 'react'
import { postSleepLog, getSleepLogToday } from '../api'

type Props = { t: (key: string) => string }

export default function SleepLogPanel({ t }: Props) {
  const [hours, setHours] = useState(7)
  const [quality, setQuality] = useState(3)
  const [saved, setSaved] = useState(false)
  const [todayLog, setTodayLog] = useState<{ hours_slept?: number; quality?: number } | null>(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    getSleepLogToday()
      .then((d) => setTodayLog(d as { hours_slept?: number; quality?: number }))
      .catch(() => {})
  }, [saved])

  async function handleSave() {
    setLoading(true)
    try {
      await postSleepLog(hours, quality)
      setSaved((s) => !s)
    } catch {}
    setLoading(false)
  }

  const hasTodayLog = todayLog && todayLog.hours_slept !== undefined

  return (
    <div style={{
      background: 'var(--bg-card)', borderRadius: 14, padding: '18px 20px',
      border: '1px solid var(--border)',
    }}>
      <div style={{
        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
        marginBottom: 14,
      }}>
        <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)' }}>
          {t('wellnessTab.sleepLog')}
        </span>
        {hasTodayLog && (
          <span style={{
            fontSize: 11, fontWeight: 500, color: 'var(--text-sub)',
            background: 'var(--bg-glass)', border: '1px solid var(--border)',
            borderRadius: 6, padding: '2px 8px',
          }}>
            Tonight: {todayLog.hours_slept}h &nbsp;{'★'.repeat(todayLog.quality ?? 0)}{'☆'.repeat(5 - (todayLog.quality ?? 0))}
          </span>
        )}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ fontSize: 12, color: 'var(--text-sub)' }}>Hours slept</span>
          <input
            type="number"
            min={1}
            max={14}
            step={0.5}
            value={hours}
            onChange={(e) => setHours(parseFloat(e.target.value))}
            style={{
              width: 68, padding: '4px 8px', textAlign: 'center',
              borderRadius: 7, border: '1px solid var(--border)',
              background: 'var(--bg-input)', color: 'var(--text)', fontSize: 13,
            }}
          />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ fontSize: 12, color: 'var(--text-sub)' }}>Sleep quality</span>
          <div style={{ display: 'flex', gap: 2 }}>
            {[1, 2, 3, 4, 5].map((n) => (
              <span
                key={n}
                onClick={() => setQuality(n)}
                style={{
                  cursor: 'pointer', fontSize: 20, lineHeight: 1,
                  color: n <= quality ? '#f59e0b' : 'var(--border-hi)',
                  transition: 'color 0.15s',
                }}
              >
                ★
              </span>
            ))}
          </div>
        </div>

        <button
          onClick={handleSave}
          disabled={loading}
          style={{
            marginTop: 2, padding: '7px 0', borderRadius: 8, border: 'none',
            cursor: loading ? 'not-allowed' : 'pointer',
            background: 'var(--accent)', color: '#fff',
            fontSize: 13, fontWeight: 600,
            opacity: loading ? 0.65 : 1,
            transition: 'opacity 0.15s',
          }}
        >
          {loading ? 'Saving…' : 'Log sleep'}
        </button>
      </div>
    </div>
  )
}
