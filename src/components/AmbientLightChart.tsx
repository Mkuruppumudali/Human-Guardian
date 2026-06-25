import { useState, useEffect } from 'react'
import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts'
import { getLightTrend } from '../api'

type Props = { t: (key: string) => string }

function fmtBucket(bucket: string) {
  const hour = parseInt(bucket.slice(11, 13), 10)
  if (hour === 0) return '12am'
  if (hour < 12) return `${hour}am`
  if (hour === 12) return '12pm'
  return `${hour - 12}pm`
}

function lightnessColor(v: number) {
  if (v < 40) return '#818cf8'
  if (v < 80) return '#22c55e'
  return '#f59e0b'
}

export default function AmbientLightChart({ t }: Props) {
  const [data, setData] = useState<{ hour_bucket: string; avg_brightness: number }[]>([])

  function load() {
    getLightTrend(8)
      .then((r) => setData(r.data as { hour_bucket: string; avg_brightness: number }[]))
      .catch(() => {})
  }

  useEffect(() => {
    load()
    const id = setInterval(load, 300_000)
    return () => clearInterval(id)
  }, [])

  const latestBrightness = data.length > 0 ? data[data.length - 1].avg_brightness : null
  const statusColor = latestBrightness !== null ? lightnessColor(latestBrightness) : 'var(--text-secondary)'
  const statusLabel =
    latestBrightness === null
      ? ''
      : latestBrightness < 40
      ? 'Dim'
      : latestBrightness < 80
      ? 'Good'
      : 'Bright'

  return (
    <div style={{
      background: 'var(--bg-card)', borderRadius: 14, padding: '18px 20px',
      border: '1px solid var(--border)',
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
        <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)' }}>
          {t('wellnessTab.ambientLight')}
        </span>
        {latestBrightness !== null && (
          <span style={{
            fontSize: 11, fontWeight: 700, color: statusColor,
            background: statusColor + '18', borderRadius: 5, padding: '2px 8px',
          }}>
            {statusLabel} · {Math.round(latestBrightness)}
          </span>
        )}
      </div>

      {data.length === 0 ? (
        <div style={{ fontSize: 12, color: 'var(--text-sub)', padding: '24px 0', textAlign: 'center' }}>
          Light data will appear after the first session.
        </div>
      ) : (
        <ResponsiveContainer width="100%" height={120}>
          <AreaChart data={data} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
            <defs>
              <linearGradient id="lightGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.4} />
                <stop offset="95%" stopColor="#f59e0b" stopOpacity={0.05} />
              </linearGradient>
            </defs>
            <XAxis
              dataKey="hour_bucket"
              tickFormatter={fmtBucket}
              tick={{ fontSize: 10, fill: 'var(--text-sub)' }}
            />
            <YAxis domain={[0, 120]} tick={{ fontSize: 10, fill: 'var(--text-sub)' }} />
            <Tooltip
              formatter={(v: number) => [Math.round(v), 'Brightness']}
              labelFormatter={fmtBucket}
              contentStyle={{ background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12 }}
            />
            <Area
              type="monotone"
              dataKey="avg_brightness"
              stroke="#f59e0b"
              fill="url(#lightGrad)"
              strokeWidth={2}
              dot={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      )}
    </div>
  )
}
