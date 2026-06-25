import { useEffect, useState } from 'react'
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import api from '../api'

export default function TimelinePanel() {
  const [points, setPoints] = useState<Record<string, unknown>[]>([])
  const [activity, setActivity] = useState<Record<string, unknown>[]>([])

  useEffect(() => {
    api.getTimeline(14).then((data) => {
      setPoints((data.wellness_points as Record<string, unknown>[]) ?? [])
      setActivity((data.activity_days as Record<string, unknown>[]) ?? [])
    }).catch(() => {})
  }, [])

  const chartData = points.map((p) => ({
    time: new Date(String(p.time)).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit' }),
    wellness: p.wellness,
    fatigue: p.fatigue,
    eye: p.eye,
    posture: p.posture,
    stress: p.stress,
  }))

  return (
    <article className="panel panel--wide">
      <div className="panel__header">
        <div>
          <p className="eyebrow">Health timeline</p>
          <h3>Wellness, fatigue, eye strain, posture, stress</h3>
        </div>
      </div>
      <div className="chart-wrap chart-wrap--large">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={chartData.length ? chartData : [{ time: '—', wellness: 0 }]}>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" />
            <XAxis dataKey="time" tickLine={false} axisLine={false} hide={chartData.length > 8} />
            <YAxis tickLine={false} axisLine={false} domain={[0, 100]} />
            <Tooltip contentStyle={{ background: '#0f172a', border: '1px solid rgba(255,255,255,0.08)' }} />
            <Legend />
            <Area type="monotone" dataKey="wellness" stroke="#34d399" fill="rgba(52,211,153,0.2)" strokeWidth={2} />
            <Line type="monotone" dataKey="fatigue" stroke="#7dd3fc" strokeWidth={2} dot={false} />
            <Line type="monotone" dataKey="eye" stroke="#facc15" strokeWidth={2} dot={false} />
            <Line type="monotone" dataKey="posture" stroke="#a78bfa" strokeWidth={2} dot={false} />
            <Line type="monotone" dataKey="stress" stroke="#fb7185" strokeWidth={2} dot={false} />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      {activity.length ? (
        <ul className="reminder-list" style={{ marginTop: 16 }}>
          {activity.map((d) => (
            <li key={String(d.date)}>
              {String(d.date)} — screen {Math.round(Number(d.screen_seconds) / 60)}m · work {Math.round(Number(d.work_seconds) / 60)}m
            </li>
          ))}
        </ul>
      ) : null}
    </article>
  )
}
