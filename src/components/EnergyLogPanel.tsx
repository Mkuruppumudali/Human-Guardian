import { useState, useEffect } from 'react'
import { postEnergyLog, getEnergyToday } from '../api'

type Period = 'morning' | 'afternoon' | 'evening'
type Level = 1 | 2 | 3

type Props = { t: (key: string) => string }

const PERIOD_LABELS: Record<Period, string> = { morning: 'Morning', afternoon: 'Afternoon', evening: 'Evening' }
const PERIOD_ICONS: Record<Period, string> = { morning: '🌅', afternoon: '☀️', evening: '🌙' }
const LEVEL_LABELS: Record<Level, string> = { 1: 'Low', 2: 'Med', 3: 'High' }
const LEVEL_COLORS: Record<Level, string> = { 1: '#ef4444', 2: '#f59e0b', 3: '#22c55e' }

export default function EnergyLogPanel({ t }: Props) {
  const [logged, setLogged] = useState<Record<Period, Level | null>>({
    morning: null, afternoon: null, evening: null,
  })
  const [loading, setLoading] = useState<Period | null>(null)

  useEffect(() => {
    getEnergyToday()
      .then((d) => {
        const entries = d.entries as { period: Period; level: Level }[]
        const map: Record<Period, Level | null> = { morning: null, afternoon: null, evening: null }
        for (const e of entries) map[e.period] = e.level
        setLogged(map)
      })
      .catch(() => {})
  }, [])

  async function log(period: Period, level: Level) {
    setLoading(period)
    try {
      await postEnergyLog(period, level)
      setLogged((prev) => ({ ...prev, [period]: level }))
    } catch {}
    setLoading(null)
  }

  return (
    <div style={{
      background: 'var(--bg-card)', borderRadius: 14, padding: '18px 20px',
      border: '1px solid var(--border)',
    }}>
      <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)', marginBottom: 14 }}>
        {t('wellnessTab.energyLog')}
      </div>

      <div style={{ display: 'flex', gap: 10 }}>
        {(['morning', 'afternoon', 'evening'] as Period[]).map((period) => {
          const lvl = logged[period]
          return (
            <div key={period} style={{
              flex: '1 1 0', background: 'var(--bg-glass)',
              borderRadius: 11, padding: '11px 10px',
              border: `1px solid ${lvl !== null ? LEVEL_COLORS[lvl] + '50' : 'var(--border)'}`,
              transition: 'border-color 0.2s',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 9 }}>
                <span style={{ fontSize: 14 }}>{PERIOD_ICONS[period]}</span>
                <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text)' }}>
                  {PERIOD_LABELS[period]}
                </span>
                {lvl !== null && (
                  <span style={{
                    marginLeft: 'auto', fontSize: 10, fontWeight: 700,
                    color: LEVEL_COLORS[lvl],
                    background: LEVEL_COLORS[lvl] + '18',
                    borderRadius: 4, padding: '1px 5px',
                  }}>
                    {LEVEL_LABELS[lvl]}
                  </span>
                )}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                {([1, 2, 3] as Level[]).map((level) => (
                  <button
                    key={level}
                    disabled={loading === period}
                    onClick={() => log(period, level)}
                    style={{
                      padding: '4px 0', border: 'none', borderRadius: 6, cursor: 'pointer',
                      fontSize: 11, fontWeight: 600, transition: 'all 0.15s',
                      background: logged[period] === level ? LEVEL_COLORS[level] : 'var(--bg-raised)',
                      color: logged[period] === level ? '#fff' : 'var(--text-sub)',
                      outline: logged[period] === level ? `2px solid ${LEVEL_COLORS[level]}40` : 'none',
                      outlineOffset: 1,
                    }}
                  >
                    {LEVEL_LABELS[level]}
                  </button>
                ))}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
