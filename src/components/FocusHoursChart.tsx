import { useState, useEffect } from 'react'
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell } from 'recharts'
import { getFocusHoursReport } from '../api'

type Props = { t: (key: string) => string }

function fmtHour(h: number) {
  if (h === 0) return '12am'
  if (h < 12) return `${h}am`
  if (h === 12) return '12pm'
  return `${h - 12}pm`
}

export default function FocusHoursChart({ t }: Props) {
  const [data, setData] = useState<{ hour: number; avg_wellness: number }[]>([])
  const [bestHour, setBestHour] = useState<number | null>(null)

  useEffect(() => {
    getFocusHoursReport()
      .then((r) => {
        setData(r.hours as { hour: number; avg_wellness: number }[])
        setBestHour(r.best_hour)
      })
      .catch(() => {})
    const id = setInterval(() => {
      getFocusHoursReport()
        .then((r) => {
          setData(r.hours as { hour: number; avg_wellness: number }[])
          setBestHour(r.best_hour)
        })
        .catch(() => {})
    }, 600_000)
    return () => clearInterval(id)
  }, [])

  return (
    <div style={{
      background: 'var(--bg-card)', borderRadius: 14, padding: '18px 20px',
      border: '1px solid var(--border)',
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
        <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)' }}>
          {t('wellnessTab.focusHours')}
        </span>
        {bestHour !== null && (
          <span style={{
            fontSize: 11, fontWeight: 700, color: '#6366f1',
            background: '#6366f118', borderRadius: 5, padding: '2px 8px',
          }}>
            Peak: {fmtHour(bestHour)}
          </span>
        )}
      </div>

      {data.length === 0 ? (
        <div style={{ fontSize: 12, color: 'var(--text-sub)', padding: '24px 0', textAlign: 'center' }}>
          No data yet — keep the app running to build your focus pattern.
        </div>
      ) : (
        <ResponsiveContainer width="100%" height={140}>
          <BarChart data={data} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
            <XAxis dataKey="hour" tickFormatter={fmtHour} tick={{ fontSize: 10, fill: 'var(--text-sub)' }} />
            <YAxis domain={[0, 100]} tick={{ fontSize: 10, fill: 'var(--text-sub)' }} />
            <Tooltip
              formatter={(v: number) => [`${v}%`, 'Wellness']}
              labelFormatter={(h: number) => fmtHour(h)}
              contentStyle={{ background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12 }}
            />
            <Bar dataKey="avg_wellness" radius={[4, 4, 0, 0]}>
              {data.map((entry) => (
                <Cell key={entry.hour} fill={entry.hour === bestHour ? '#6366f1' : '#818cf8aa'} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      )}
    </div>
  )
}
