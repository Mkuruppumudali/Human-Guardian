import { useState, useEffect, useRef } from 'react'
import { markBreakComplete, pomodoroComplete } from '../api'

type Props = { t: (key: string) => string }

const WORK_MIN = 25
const BREAK_MIN = 5

export default function PomodoroTimer({ t }: Props) {
  const [phase, setPhase] = useState<'idle' | 'work' | 'break'>('idle')
  const [remaining, setRemaining] = useState(WORK_MIN * 60)
  const [running, setRunning] = useState(false)
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const completedWork = useRef(0)

  const totalSeconds = phase === 'break' ? BREAK_MIN * 60 : WORK_MIN * 60
  const percent = ((totalSeconds - remaining) / totalSeconds) * 100
  const mins = String(Math.floor(remaining / 60)).padStart(2, '0')
  const secs = String(remaining % 60).padStart(2, '0')

  useEffect(() => {
    if (running) {
      intervalRef.current = setInterval(() => {
        setRemaining((r) => {
          if (r <= 1) {
            clearInterval(intervalRef.current!)
            handlePhaseEnd()
            return 0
          }
          return r - 1
        })
      }, 1000)
    } else {
      if (intervalRef.current) clearInterval(intervalRef.current)
    }
    return () => { if (intervalRef.current) clearInterval(intervalRef.current) }
  }, [running, phase])

  function handlePhaseEnd() {
    if (phase === 'work') {
      completedWork.current += WORK_MIN
      setPhase('break')
      setRemaining(BREAK_MIN * 60)
      setRunning(true)
    } else {
      pomodoroComplete(completedWork.current, BREAK_MIN).catch(() => {})
      markBreakComplete().catch(() => {})
      completedWork.current = 0
      setPhase('idle')
      setRemaining(WORK_MIN * 60)
      setRunning(false)
    }
  }

  function startWork() {
    setPhase('work')
    setRemaining(WORK_MIN * 60)
    setRunning(true)
  }

  function stop() {
    setRunning(false)
    setPhase('idle')
    setRemaining(WORK_MIN * 60)
    completedWork.current = 0
    if (intervalRef.current) clearInterval(intervalRef.current)
  }

  const radius = 42
  const circumference = 2 * Math.PI * radius
  const dash = (circumference * percent) / 100

  const phaseColor = phase === 'break' ? '#22c55e' : '#6366f1'
  const phaseLabel = phase === 'work' ? 'Focus' : phase === 'break' ? 'Break' : null

  return (
    <div style={{
      background: 'var(--bg-card)', borderRadius: 14, padding: '18px 20px',
      border: '1px solid var(--border)',
    }}>
      <div style={{
        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
        marginBottom: 16,
      }}>
        <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)' }}>
          {t('wellnessTab.pomodoroTimer')}
        </span>
        {phaseLabel && (
          <span style={{
            fontSize: 11, fontWeight: 700, color: phaseColor,
            background: phaseColor + '18', borderRadius: 5, padding: '2px 8px',
          }}>
            {phaseLabel}
          </span>
        )}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
        <div style={{ position: 'relative', width: 100, height: 100, flexShrink: 0 }}>
          <svg width={100} height={100} style={{ transform: 'rotate(-90deg)' }}>
            <circle cx={50} cy={50} r={radius} fill="none" stroke="var(--border-hi)" strokeWidth={7} />
            <circle
              cx={50} cy={50} r={radius} fill="none"
              stroke={phaseColor} strokeWidth={7}
              strokeDasharray={`${dash} ${circumference}`}
              strokeLinecap="round"
              style={{ transition: 'stroke-dasharray 1s linear', filter: `drop-shadow(0 0 4px ${phaseColor}88)` }}
            />
          </svg>
          <div style={{
            position: 'absolute', inset: 0, display: 'flex',
            alignItems: 'center', justifyContent: 'center',
          }}>
            <span style={{ fontSize: 20, fontWeight: 700, color: 'var(--text)', letterSpacing: 1 }}>
              {mins}:{secs}
            </span>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, flex: 1 }}>
          {phase === 'idle' ? (
            <button onClick={startWork} style={btnStyle('#6366f1')}>
              Start focus
            </button>
          ) : (
            <>
              <button onClick={() => setRunning((r) => !r)} style={btnStyle(running ? '#f59e0b' : '#22c55e')}>
                {running ? 'Pause' : 'Resume'}
              </button>
              <button onClick={stop} style={btnStyle('#ef4444')}>Stop</button>
            </>
          )}
          <div style={{ fontSize: 11, color: 'var(--text-sub)', marginTop: 2 }}>
            {WORK_MIN} min focus · {BREAK_MIN} min break
          </div>
        </div>
      </div>
    </div>
  )
}

function btnStyle(bg: string): React.CSSProperties {
  return {
    padding: '7px 14px', borderRadius: 8, border: 'none', cursor: 'pointer',
    background: bg, color: '#fff', fontSize: 13, fontWeight: 600,
    transition: 'opacity 0.15s',
  }
}
