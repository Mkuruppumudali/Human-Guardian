import { useEffect, useState } from 'react'
import api from '../api'
import { isTauri } from '../lib/tauriBridge'

type Props = {
  screenSeconds: number
  activeSeconds: number
  idleSeconds: number
  interactionCount: number
}

function fmt(sec: number) {
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  return h ? `${h}h ${m}m` : `${m}m`
}

export default function ScreenTimePanel({ screenSeconds, activeSeconds, idleSeconds, interactionCount }: Props) {
  const [remote, setRemote] = useState<Record<string, unknown> | null>(null)

  useEffect(() => {
    api.getActivityToday().then(setRemote).catch(() => setRemote(null))
  }, [screenSeconds])

  const work = Number(remote?.work_seconds ?? 0)
  const ent = Number(remote?.entertainment_seconds ?? 0)
  const apps = (remote?.top_apps as { window_title: string; category: string; seconds: number }[]) ?? []

  return (
    <article className="panel panel--wide">
      <div className="panel__header">
        <div>
          <p className="eyebrow">Screen-time monitor</p>
          <h3>Work, entertainment, and idle (local)</h3>
        </div>
      </div>
      <div className="metrics-grid" style={{ marginBottom: 16 }}>
        <div className="metric-card metric-card--info">
          <span className="metric-card__label">Screen today</span>
          <strong className="metric-card__value">{fmt(screenSeconds)}</strong>
        </div>
        <div className="metric-card metric-card--good">
          <span className="metric-card__label">Active</span>
          <strong className="metric-card__value">{fmt(activeSeconds)}</strong>
        </div>
        <div className="metric-card metric-card--warn">
          <span className="metric-card__label">Idle</span>
          <strong className="metric-card__value">{fmt(idleSeconds)}</strong>
        </div>
        <div className="metric-card metric-card--info">
          <span className="metric-card__label">Interactions</span>
          <strong className="metric-card__value">{interactionCount}</strong>
        </div>
      </div>
      <p style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 12 }}>
        Work {fmt(work)} · Entertainment {fmt(ent)} · Keyboard/mouse activity tracked while this app is running.
        {isTauri()
          ? ' Background tracking continues when the Tauri app is hidden or closed on Windows.'
          : ' Run the Tauri desktop app (npm run dev) for per-app work vs entertainment labels.'}
      </p>
      {apps.length ? (
        <ul className="reminder-list">
          {apps.map((a) => (
            <li key={a.window_title}>
              <strong>{a.category}</strong> — {a.window_title.slice(0, 48)} ({fmt(a.seconds)})
            </li>
          ))}
        </ul>
      ) : (
        <p style={{ fontSize: 13, color: 'var(--muted)' }}>App usage appears after live sync with an active window title.</p>
      )}
    </article>
  )
}
