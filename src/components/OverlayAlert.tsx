import { useEffect, useRef, useState } from 'react'
import { listen } from '@tauri-apps/api/event'
import { invoke } from '@tauri-apps/api/core'

type Severity = 'danger' | 'warning' | 'light'

interface OverlayPayload {
  alertType: string
  title: string
  message: string
  severity: Severity
  autoDismissMs: number
}

const SEVERITY_STYLES: Record<Severity, { bg: string; border: string; icon: string; progress: string }> = {
  danger: {
    bg: 'linear-gradient(135deg, rgba(220,38,38,0.92) 0%, rgba(185,28,28,0.96) 100%)',
    border: 'rgba(252,165,165,0.5)',
    icon: '⚠️',
    progress: '#fca5a5',
  },
  warning: {
    bg: 'linear-gradient(135deg, rgba(180,83,9,0.92) 0%, rgba(146,64,14,0.96) 100%)',
    border: 'rgba(253,186,116,0.5)',
    icon: '📏',
    progress: '#fbd38d',
  },
  light: {
    bg: 'linear-gradient(135deg, rgba(30,64,175,0.88) 0%, rgba(29,78,216,0.92) 100%)',
    border: 'rgba(147,197,253,0.4)',
    icon: '💡',
    progress: '#93c5fd',
  },
}

export default function OverlayAlert() {
  const [payload, setPayload] = useState<OverlayPayload | null>(null)
  const [visible, setVisible] = useState(false)
  const [progress, setProgress] = useState(100)
  const dismissTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const progressIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null)

  function clearTimers() {
    if (dismissTimerRef.current) clearTimeout(dismissTimerRef.current)
    if (progressIntervalRef.current) clearInterval(progressIntervalRef.current)
  }

  async function dismiss() {
    setVisible(false)
    clearTimers()
    setTimeout(async () => {
      setPayload(null)
      try { await invoke('hide_distance_overlay') } catch {}
    }, 300)
  }

  useEffect(() => {
    const unlisten = listen<OverlayPayload>('distance-overlay-show', (e) => {
      clearTimers()
      setPayload(e.payload)
      setProgress(100)
      setVisible(true)

      const ms = e.payload.autoDismissMs
      if (ms > 0) {
        const tick = 100
        const steps = ms / tick
        let remaining = 100
        progressIntervalRef.current = setInterval(() => {
          remaining -= 100 / steps
          setProgress(Math.max(0, remaining))
        }, tick)
        dismissTimerRef.current = setTimeout(dismiss, ms)
      }
    })
    return () => {
      unlisten.then((fn) => fn())
      clearTimers()
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (!payload) return null

  const style = SEVERITY_STYLES[payload.severity] ?? SEVERITY_STYLES.warning

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'transparent',
        fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      }}
    >
      <div
        style={{
          width: '100%',
          borderRadius: '14px',
          overflow: 'hidden',
          background: style.bg,
          border: `1.5px solid ${style.border}`,
          transform: visible ? 'translateY(0)' : 'translateY(-110%)',
          opacity: visible ? 1 : 0,
          transition: 'transform 0.35s cubic-bezier(.22,1,.36,1), opacity 0.3s ease',
        }}
      >
        {/* Main content */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            padding: '14px 16px',
          }}
        >
          <span style={{ fontSize: '28px', flexShrink: 0 }}>{style.icon}</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div
              style={{
                color: '#fff',
                fontWeight: 700,
                fontSize: '14px',
                letterSpacing: '0.3px',
                marginBottom: '3px',
              }}
            >
              {payload.title}
            </div>
            <div
              style={{
                color: 'rgba(255,255,255,0.88)',
                fontSize: '12px',
                lineHeight: '1.4',
              }}
            >
              {payload.message}
            </div>
          </div>
          <button
            onClick={dismiss}
            style={{
              background: 'rgba(255,255,255,0.15)',
              border: '1px solid rgba(255,255,255,0.25)',
              borderRadius: '8px',
              color: '#fff',
              cursor: 'pointer',
              fontSize: '12px',
              fontWeight: 600,
              padding: '5px 12px',
              flexShrink: 0,
              transition: 'background 0.15s',
            }}
            onMouseEnter={(e) => (e.currentTarget.style.background = 'rgba(255,255,255,0.25)')}
            onMouseLeave={(e) => (e.currentTarget.style.background = 'rgba(255,255,255,0.15)')}
          >
            OK
          </button>
        </div>

        {/* Progress bar */}
        {payload.autoDismissMs > 0 && (
          <div style={{ height: '3px', background: 'rgba(255,255,255,0.15)' }}>
            <div
              style={{
                height: '100%',
                width: `${progress}%`,
                background: style.progress,
                transition: 'width 0.1s linear',
              }}
            />
          </div>
        )}
      </div>
    </div>
  )
}
