import { useState, useEffect } from 'react'
import { getHabitStreaks } from '../api'

type Props = { t: (key: string) => string }

type Streaks = { water_streak: number; break_streak: number; posture_streak: number }

const STREAK_ITEMS = [
  { key: 'water_streak' as const, label: 'Hydration', icon: '💧', color: '#38bdf8' },
  { key: 'break_streak' as const, label: 'Breaks',    icon: '☕', color: '#fb923c' },
  { key: 'posture_streak' as const, label: 'Posture', icon: '🧍', color: '#a78bfa' },
]

function StreakCard({ label, count, icon, color }: { label: string; count: number; icon: string; color: string }) {
  const isActive = count > 0
  return (
    <div style={{
      flex: '1 1 0',
      background: isActive ? `${color}0f` : 'var(--bg-glass)',
      borderRadius: 12, padding: '14px 10px', textAlign: 'center',
      border: `1px solid ${isActive ? color + '40' : 'var(--border)'}`,
      transition: 'all 0.25s',
    }}>
      <div style={{ fontSize: 22, marginBottom: 6, lineHeight: 1 }}>{icon}</div>
      <div style={{
        fontSize: 26, fontWeight: 800, lineHeight: 1,
        color: isActive ? color : 'var(--muted)',
        transition: 'color 0.25s',
      }}>
        {count}
      </div>
      <div style={{ fontSize: 10, color: 'var(--text-sub)', marginTop: 4, fontWeight: 600 }}>
        day streak
      </div>
      <div style={{ fontSize: 11, color: isActive ? 'var(--text-sub)' : 'var(--muted)', marginTop: 3 }}>
        {label}
      </div>
    </div>
  )
}

export default function HabitStreaksPanel({ t }: Props) {
  const [streaks, setStreaks] = useState<Streaks>({ water_streak: 0, break_streak: 0, posture_streak: 0 })

  useEffect(() => {
    getHabitStreaks().then(setStreaks).catch(() => {})
    const id = setInterval(() => {
      getHabitStreaks().then(setStreaks).catch(() => {})
    }, 300_000)
    return () => clearInterval(id)
  }, [])

  return (
    <div style={{
      background: 'var(--bg-card)', borderRadius: 14, padding: '18px 20px',
      border: '1px solid var(--border)',
    }}>
      <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)', marginBottom: 14 }}>
        {t('wellnessTab.habitStreaks')}
      </div>
      <div style={{ display: 'flex', gap: 10 }}>
        {STREAK_ITEMS.map((item) => (
          <StreakCard
            key={item.key}
            label={item.label}
            count={streaks[item.key]}
            icon={item.icon}
            color={item.color}
          />
        ))}
      </div>
    </div>
  )
}
