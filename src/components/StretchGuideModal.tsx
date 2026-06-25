import { useState, useEffect, useRef } from 'react'
import { markStretchDone } from '../api'

type Props = {
  onClose: () => void
  t: (key: string) => string
}

const STRETCHES = [
  { title: 'Neck Roll', instruction: 'Slowly roll your neck: chin to chest, left, back (gently), right. Repeat 3×.', seconds: 20 },
  { title: 'Shoulder Shrug', instruction: 'Raise both shoulders to ears, hold 3s, release. Repeat 5×.', seconds: 20 },
  { title: 'Wrist Rotation', instruction: 'Extend both arms, rotate wrists in circles — 10× each direction.', seconds: 20 },
  { title: 'Eye Rest (20-20-20)', instruction: 'Look at something 20 feet away for 20 seconds. Blink slowly.', seconds: 25 },
]

export default function StretchGuideModal({ onClose, t }: Props) {
  const [step, setStep] = useState(0)
  const [timeLeft, setTimeLeft] = useState(STRETCHES[0].seconds)
  const [done, setDone] = useState(false)
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null)

  useEffect(() => {
    if (done) return
    if (intervalRef.current) clearInterval(intervalRef.current)
    setTimeLeft(STRETCHES[step].seconds)
    intervalRef.current = setInterval(() => {
      setTimeLeft((t) => {
        if (t <= 1) {
          clearInterval(intervalRef.current!)
          if (step + 1 < STRETCHES.length) {
            setStep((s) => s + 1)
          } else {
            setDone(true)
            markStretchDone().catch(() => {})
          }
          return 0
        }
        return t - 1
      })
    }, 1000)
    return () => { if (intervalRef.current) clearInterval(intervalRef.current) }
  }, [step, done])

  const current = STRETCHES[step]
  const progress = done ? 100 : ((current.seconds - timeLeft) / current.seconds) * 100

  return (
    <div style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', zIndex: 9000,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
    }}>
      <div style={{
        background: 'var(--card-bg)', borderRadius: 16, padding: '28px 32px',
        width: 380, boxShadow: '0 8px 40px rgba(0,0,0,0.35)',
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18 }}>
          <div style={{ fontWeight: 700, fontSize: 17, color: 'var(--text-primary)' }}>
            Micro-Stretch Guide
          </div>
          <button
            onClick={onClose}
            style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 18, color: 'var(--text-secondary)' }}
          >
            ✕
          </button>
        </div>

        {done ? (
          <div style={{ textAlign: 'center', padding: '20px 0' }}>
            <div style={{ fontSize: 48, marginBottom: 12 }}>✅</div>
            <div style={{ fontSize: 16, fontWeight: 600, color: '#22c55e', marginBottom: 8 }}>Great stretch!</div>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 20 }}>
              Your break has been recorded.
            </div>
            <button onClick={onClose} style={btnStyle('#6366f1')}>Done</button>
          </div>
        ) : (
          <>
            <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginBottom: 6 }}>
              Step {step + 1} of {STRETCHES.length}
            </div>
            <div style={{ fontWeight: 700, fontSize: 16, color: 'var(--text-primary)', marginBottom: 10 }}>
              {current.title}
            </div>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.6, marginBottom: 16 }}>
              {current.instruction}
            </div>

            <div style={{ position: 'relative', background: 'var(--border)', borderRadius: 8, height: 8, overflow: 'hidden', marginBottom: 8 }}>
              <div style={{
                position: 'absolute', left: 0, top: 0, height: '100%', borderRadius: 8,
                background: '#6366f1', width: `${progress}%`, transition: 'width 1s linear',
              }} />
            </div>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 18 }}>
              {timeLeft}s remaining
            </div>

            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={onClose} style={btnStyle('#6b7280')}>Skip</button>
              {step + 1 < STRETCHES.length && (
                <button
                  onClick={() => { if (intervalRef.current) clearInterval(intervalRef.current); setStep((s) => s + 1) }}
                  style={btnStyle('#6366f1')}
                >
                  Next
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  )
}

function btnStyle(bg: string) {
  return {
    padding: '7px 20px', borderRadius: 8, border: 'none', cursor: 'pointer',
    background: bg, color: '#fff', fontSize: 13, fontWeight: 600,
  } as React.CSSProperties
}
