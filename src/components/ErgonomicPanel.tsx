import { useState } from 'react'

export type ErgonomicIssue = {
  type: string
  severity: 'low' | 'medium' | 'high'
  message: string
}

export type ErgonomicMetrics = {
  ergonomic_score: number
  issues: ErgonomicIssue[]
  primary_issue: ErgonomicIssue | null
  head_rotation_deg: number
  neck_forward_idx: number
  shoulder_balance: number
  head_pitch_deg: number
  monitor_height_status: 'ok' | 'low' | 'high'
  calibrated?: boolean
}

type Props = {
  data: ErgonomicMetrics | null
  onRecalibrate?: () => void
}

// Fixed semantic status palette — intentionally not theme-dependent
const STATUS = {
  green:  '#4ade80',
  yellow: '#facc15',
  orange: '#fb923c',
  red:    '#f87171',
}

function scoreColor(s: number) {
  if (s >= 80) return STATUS.green
  if (s >= 60) return STATUS.yellow
  if (s >= 40) return STATUS.orange
  return STATUS.red
}

function scoreLabel(s: number) {
  if (s >= 85) return 'Excellent'
  if (s >= 70) return 'Good'
  if (s >= 50) return 'Fair'
  return 'Poor'
}

function severityColor(sev: string) {
  if (sev === 'high')   return STATUS.red
  if (sev === 'medium') return STATUS.orange
  return STATUS.yellow
}

// ── Score arc (SVG) ───────────────────────────────────────────────────────────
function ScoreArc({ score }: { score: number }) {
  const r = 40, cx = 54, cy = 54
  const circumference = 2 * Math.PI * r
  const arcLen = circumference * (240 / 360)
  const filled  = arcLen * (score / 100)
  const gap     = arcLen - filled
  const color   = scoreColor(score)
  const rotate  = 'rotate(150 54 54)'

  return (
    <svg width={108} height={108} viewBox="0 0 108 108" style={{ display: 'block' }}>
      <circle cx={cx} cy={cy} r={r} fill="none" stroke="var(--border)"
        strokeWidth={8} strokeLinecap="round"
        strokeDasharray={`${arcLen} ${circumference - arcLen}`} transform={rotate} />
      <circle cx={cx} cy={cy} r={r} fill="none" stroke={color}
        strokeWidth={8} strokeLinecap="round"
        strokeDasharray={`${filled} ${gap + (circumference - arcLen)}`}
        transform={rotate}
        style={{ transition: 'stroke-dasharray 0.6s ease, stroke 0.4s ease', filter: `drop-shadow(0 0 6px ${color}88)` }} />
      <text x={cx} y={cy - 4} textAnchor="middle" dominantBaseline="middle"
        fill={color} fontSize={20} fontWeight={700} style={{ transition: 'fill 0.4s' }}>
        {score}
      </text>
      <text x={cx} y={cy + 14} textAnchor="middle" dominantBaseline="middle"
        fill="var(--text-sub)" fontSize={9} letterSpacing={0.5}>
        {scoreLabel(score).toUpperCase()}
      </text>
    </svg>
  )
}

// ── Metric gauge bar ──────────────────────────────────────────────────────────
type GaugeProps = {
  icon: string
  label: string
  value: string
  fill: number
  status: 'ok' | 'warn' | 'high'
}

function MetricGauge({ icon, label, value, fill, status }: GaugeProps) {
  const barColor = status === 'ok' ? STATUS.green : status === 'warn' ? STATUS.orange : STATUS.red
  return (
    <div style={{ background: 'var(--bg-glass)', border: '1px solid var(--border)', borderRadius: 10, padding: '10px 12px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
        <span style={{ fontSize: 11, color: 'var(--text-sub)', display: 'flex', alignItems: 'center', gap: 4 }}>
          <span>{icon}</span> {label}
        </span>
        <span style={{
          fontSize: 11, fontWeight: 700, color: barColor,
          background: `${barColor}18`, borderRadius: 4, padding: '1px 6px', transition: 'color 0.3s',
        }}>{value}</span>
      </div>
      <div style={{ height: 4, background: 'var(--border)', borderRadius: 4, overflow: 'hidden' }}>
        <div style={{
          height: '100%', width: `${Math.min(100, fill)}%`,
          background: `linear-gradient(90deg, ${barColor}88, ${barColor})`,
          borderRadius: 4, transition: 'width 0.5s ease, background 0.3s',
        }} />
      </div>
    </div>
  )
}

// ── Issue card ────────────────────────────────────────────────────────────────
function IssueCard({ issue, primary }: { issue: ErgonomicIssue; primary: boolean }) {
  const color = severityColor(issue.severity)
  const icon  = issue.severity === 'high' ? '⚠️' : issue.severity === 'medium' ? '⚡' : 'ℹ️'
  return (
    <div style={{
      display: 'flex', gap: 10, padding: '9px 12px', borderRadius: 9,
      background: primary ? `${color}12` : 'var(--bg-glass)',
      border: `1px solid ${primary ? color + '50' : 'var(--border)'}`,
      borderLeft: `3px solid ${color}`,
    }}>
      <span style={{ fontSize: 14, flexShrink: 0, marginTop: 1 }}>{icon}</span>
      <div>
        <div style={{ fontSize: 11, fontWeight: 700, color, marginBottom: 2, textTransform: 'uppercase', letterSpacing: 0.5 }}>
          {issue.type.replace(/_/g, ' ')}
        </div>
        <div style={{ fontSize: 11, color: 'var(--text-sub)', lineHeight: 1.5 }}>{issue.message}</div>
      </div>
    </div>
  )
}

// ── Gauge status helpers ──────────────────────────────────────────────────────
function rotationGauge(deg: number): GaugeProps['status'] {
  const a = Math.abs(deg); return a >= 15 ? 'high' : a >= 8 ? 'warn' : 'ok'
}
function neckGauge(v: number): GaugeProps['status'] {
  return v >= 8 ? 'high' : v >= 5 ? 'warn' : 'ok'
}
function shoulderGauge(v: number): GaugeProps['status'] {
  const a = Math.abs(v); return a >= 6 ? 'high' : a >= 3 ? 'warn' : 'ok'
}
function pitchGauge(deg: number): GaugeProps['status'] {
  const a = Math.abs(deg); return a >= 10 ? 'high' : a >= 5 ? 'warn' : 'ok'
}

// ── Recalibrate button ────────────────────────────────────────────────────────
function RecalibrateBtn({ onRecalibrate }: { onRecalibrate: () => void }) {
  const [busy, setBusy] = useState(false)
  function handle() {
    if (busy) return
    setBusy(true)
    onRecalibrate()
    setTimeout(() => setBusy(false), 4000)
  }
  return (
    <button onClick={handle} disabled={busy} style={{
      fontSize: 10, padding: '5px 10px', borderRadius: 6, flexShrink: 0,
      border: '1px solid var(--border-mid)', background: 'var(--bg-glass)',
      color: 'var(--text-sub)', cursor: busy ? 'default' : 'pointer', whiteSpace: 'nowrap',
      transition: 'all 0.2s',
    }}>
      {busy ? '⏳ …' : '↺ Recalibrate'}
    </button>
  )
}

// ── Main panel ────────────────────────────────────────────────────────────────
export default function ErgonomicPanel({ data, onRecalibrate }: Props) {
  if (!data) {
    return (
      <div style={{
        background: 'var(--bg-card)', borderRadius: 14, padding: '20px 16px',
        border: '1px solid var(--border)', textAlign: 'center', color: 'var(--muted)', fontSize: 13,
      }}>
        🪑 Posture Analysis — waiting for camera data…
      </div>
    )
  }

  const score      = data.ergonomic_score ?? 100
  const issues     = data.issues ?? []
  const calibrated = data.calibrated !== false
  const monitorLabel =
    data.monitor_height_status === 'low'  ? '⬇ Too Low' :
    data.monitor_height_status === 'high' ? '⬆ Too High' : '✓ OK'
  const monitorStatus: GaugeProps['status'] =
    data.monitor_height_status === 'ok' ? 'ok' : data.monitor_height_status === 'low' ? 'high' : 'warn'

  return (
    <div style={{
      background: 'var(--bg-card)', borderRadius: 14, padding: 16,
      border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 14,
    }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
        <ScoreArc score={calibrated ? score : 0} />
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 700, fontSize: 15, color: 'var(--text)', marginBottom: 2 }}>
            Posture Analysis
          </div>
          <div style={{ fontSize: 11, color: 'var(--text-sub)', marginBottom: 8 }}>
            {calibrated ? 'Real-time posture analysis via webcam' : 'Sit in your natural posture — calibrating baseline…'}
          </div>

          {!calibrated ? (
            <div style={{
              fontSize: 11, color: STATUS.yellow,
              background: '#facc1512', border: '1px solid #facc1535',
              borderRadius: 8, padding: '6px 10px', display: 'flex', alignItems: 'center', gap: 6,
            }}>
              <span style={{ animation: 'pulse 1.4s ease-in-out infinite' }}>⏳</span>
              Calibrating — ~3 seconds remaining
            </div>
          ) : issues.length === 0 ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <div style={{
                flex: 1, fontSize: 12, color: STATUS.green,
                background: '#4ade8015', border: '1px solid #4ade8035',
                borderRadius: 8, padding: '6px 10px',
              }}>
                ✓ Great posture — keep it up!
              </div>
              {onRecalibrate && <RecalibrateBtn onRecalibrate={onRecalibrate} />}
            </div>
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <div style={{ fontSize: 11, color: 'var(--text-sub)', flex: 1 }}>
                <span style={{ color: STATUS.red, fontWeight: 700 }}>{issues.filter(i => i.severity === 'high').length}</span> critical&nbsp;&nbsp;
                <span style={{ color: STATUS.orange, fontWeight: 700 }}>{issues.filter(i => i.severity === 'medium').length}</span> moderate&nbsp;&nbsp;
                <span style={{ color: STATUS.yellow, fontWeight: 700 }}>{issues.filter(i => i.severity === 'low').length}</span> minor
              </div>
              {onRecalibrate && <RecalibrateBtn onRecalibrate={onRecalibrate} />}
            </div>
          )}
        </div>
      </div>

      {/* Issues */}
      {calibrated && issues.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
          {issues.map((iss, i) => <IssueCard key={i} issue={iss} primary={i === 0} />)}
        </div>
      )}

      {/* Metric gauges */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, opacity: calibrated ? 1 : 0.35, transition: 'opacity 0.5s' }}>
        <MetricGauge icon="↔" label="Head Rotation"
          value={`${data.head_rotation_deg > 0 ? '+' : ''}${data.head_rotation_deg}°`}
          fill={Math.min(100, Math.abs(data.head_rotation_deg) / 15 * 100)}
          status={rotationGauge(data.head_rotation_deg)} />
        <MetricGauge icon="↕" label="Neck Lean"
          value={String(data.neck_forward_idx)}
          fill={Math.min(100, data.neck_forward_idx / 8 * 100)}
          status={neckGauge(data.neck_forward_idx)} />
        <MetricGauge icon="⟺" label="Shoulder Balance"
          value={`${data.shoulder_balance > 0 ? '+' : ''}${data.shoulder_balance}`}
          fill={Math.min(100, Math.abs(data.shoulder_balance) / 6 * 100)}
          status={shoulderGauge(data.shoulder_balance)} />
        <MetricGauge icon="🖥" label="Monitor Height"
          value={monitorLabel}
          fill={Math.min(100, Math.abs(data.head_pitch_deg) / 10 * 100)}
          status={monitorStatus} />
      </div>
    </div>
  )
}
