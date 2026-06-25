import { useEffect, useState } from 'react'
import { isTauri } from '../lib/tauriBridge'

type Props = {
  ambientBrightness: number | null
  recommendedBrightness: number | null
  enabled: boolean
  onToggle: (enabled: boolean) => void
  lastSetBrightness: number | null
  onForceApply?: () => void
  // Color temperature props
  recommendedWarmth: number | null
  warmthEnabled: boolean
  onWarmthToggle: (enabled: boolean) => void
  lastSetWarmth: number | null
}

function BrightnessBar({ value, color, label }: { value: number; color: string; label: string }) {
  return (
    <div style={{ marginBottom: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--text-secondary)', marginBottom: 3 }}>
        <span>{label}</span>
        <span style={{ fontWeight: 600, color }}>{value}%</span>
      </div>
      <div style={{ background: 'var(--border)', borderRadius: 4, height: 6, overflow: 'hidden' }}>
        <div style={{
          height: '100%', borderRadius: 4, background: color,
          width: `${value}%`, transition: 'width 1.5s ease',
        }} />
      </div>
    </div>
  )
}

function warmthInfo(warmth: number): { label: string; color: string; description: string } {
  if (warmth < 15) return { label: 'Cool white', color: '#60a5fa', description: 'No adjustment' }
  if (warmth < 35) return { label: 'Neutral', color: '#94a3b8', description: 'Slight warmth' }
  if (warmth < 55) return { label: 'Warm white', color: '#fbbf24', description: 'Reduced blue light' }
  if (warmth < 75) return { label: 'Warm amber', color: '#f97316', description: 'Eye-friendly evening tone' }
  return { label: 'Night mode', color: '#ef4444', description: 'Max blue light reduction' }
}

function lightLabel(ambient: number): { text: string; color: string; icon: string } {
  if (ambient < 30) return { text: 'Very dark room', color: '#818cf8', icon: '🌙' }
  if (ambient < 60) return { text: 'Dim room', color: '#6366f1', icon: '🕯️' }
  if (ambient < 100) return { text: 'Normal room', color: '#22c55e', icon: '💡' }
  if (ambient < 160) return { text: 'Bright room', color: '#f59e0b', icon: '☀️' }
  return { text: 'Very bright room', color: '#ef4444', icon: '🌟' }
}

function ToggleRow({
  label,
  sublabel,
  enabled,
  onToggle,
  icon,
}: {
  label: string
  sublabel?: string
  enabled: boolean
  onToggle: (v: boolean) => void
  icon: string
}) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ fontSize: 18 }}>{icon}</span>
        <div>
          <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>{label}</div>
          {sublabel && <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 1 }}>{sublabel}</div>}
        </div>
      </div>
      <button
        onClick={() => onToggle(!enabled)}
        style={{
          width: 44, height: 24, borderRadius: 12, border: 'none', cursor: 'pointer',
          background: enabled ? '#6366f1' : 'var(--border)',
          position: 'relative', transition: 'background 0.2s', flexShrink: 0,
        }}
        aria-pressed={enabled}
        aria-label={`Toggle ${label}`}
      >
        <span style={{
          position: 'absolute', top: 3, left: enabled ? 23 : 3,
          width: 18, height: 18, borderRadius: 9,
          background: '#fff', transition: 'left 0.2s',
        }} />
      </button>
    </div>
  )
}

export default function AutoBrightnessWidget({
  ambientBrightness,
  recommendedBrightness,
  enabled,
  onToggle,
  lastSetBrightness,
  onForceApply,
  recommendedWarmth,
  warmthEnabled,
  onWarmthToggle,
  lastSetWarmth,
}: Props) {
  const [supported, setSupported] = useState(true)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<string | null>(null)

  useEffect(() => {
    setSupported(isTauri())
  }, [])

  if (!supported) return null

  const ambientPct = ambientBrightness !== null
    ? Math.round((ambientBrightness / 255) * 100)
    : null

  const envInfo = ambientBrightness !== null ? lightLabel(ambientBrightness) : null
  const warmInfo = recommendedWarmth !== null ? warmthInfo(recommendedWarmth) : null

  // Whether a combined suggestion is active (strained eyes + warm tone needed)
  const eyeStrainSuggestion = recommendedWarmth !== null && recommendedWarmth >= 40

  async function handleTest() {
    if (!recommendedBrightness) return
    setTesting(true)
    setTestResult(null)
    try {
      const { invoke } = await import('@tauri-apps/api/core')
      const warmth = warmthEnabled && recommendedWarmth !== null ? recommendedWarmth : 0
      const result = await invoke<string>('set_display_profile', {
        brightness: recommendedBrightness,
        warmth,
      })
      const allOk = typeof result === 'string' && result.includes('wmi:ok')
      setTestResult(allOk
        ? `Applied ${recommendedBrightness}% brightness${warmth > 0 ? `, warmth ${warmth}%` : ''}`
        : `Result: ${result}`)
      if (allOk) onForceApply?.()
    } catch (e) {
      setTestResult(`Error: ${e}`)
    }
    setTesting(false)
    setTimeout(() => setTestResult(null), 8000)
  }

  const hasData = ambientPct !== null && recommendedBrightness !== null

  return (
    <div style={{
      background: 'var(--card-bg)', borderRadius: 12, padding: '14px 18px',
      border: `1px solid ${(enabled || warmthEnabled) ? '#6366f133' : 'var(--border)'}`,
      marginBottom: 12,
    }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
        <span style={{ fontSize: 20 }}>{envInfo?.icon ?? '💡'}</span>
        <div>
          <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>Display Wellness</div>
          {envInfo && (
            <div style={{ fontSize: 11, color: envInfo.color, marginTop: 1 }}>{envInfo.text}</div>
          )}
        </div>
      </div>

      {/* Auto Brightness toggle */}
      <ToggleRow
        label="Auto Brightness"
        sublabel={enabled ? 'Adjusts as light changes' : 'Toggle to enable'}
        enabled={enabled}
        onToggle={onToggle}
        icon="🔆"
      />

      {/* Auto Color Temperature toggle */}
      <ToggleRow
        label="Warm Tone"
        sublabel={warmthEnabled ? 'Reduces blue light automatically' : 'Toggle to enable'}
        enabled={warmthEnabled}
        onToggle={onWarmthToggle}
        icon="🌅"
      />

      {/* Metric bars */}
      {hasData ? (
        <>
          <div style={{ marginTop: 4 }}>
            <BrightnessBar value={ambientPct!} color={envInfo?.color ?? '#6366f1'} label="Ambient light" />
            <BrightnessBar
              value={recommendedBrightness!}
              color="#06b6d4"
              label={enabled ? 'Target brightness' : 'Recommended brightness'}
            />
            {recommendedWarmth !== null && (
              <BrightnessBar
                value={recommendedWarmth}
                color={warmInfo?.color ?? '#f59e0b'}
                label={warmthEnabled ? 'Target warm tone' : 'Recommended warm tone'}
              />
            )}
          </div>

          {/* Status row */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 }}>
            <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
              {lastSetBrightness !== null && enabled ? (
                <>Brightness: <strong style={{ color: '#06b6d4' }}>{lastSetBrightness}%</strong></>
              ) : lastSetWarmth !== null && warmthEnabled ? (
                <>Warmth: <strong style={{ color: warmInfo?.color }}>{lastSetWarmth}%</strong> · {warmInfo?.description}</>
              ) : warmInfo && (
                <span style={{ color: warmInfo.color }}>{warmInfo.label} · {warmInfo.description}</span>
              )}
            </div>

            {(enabled || warmthEnabled) && (
              <button
                onClick={handleTest}
                disabled={testing || !recommendedBrightness}
                style={{
                  padding: '4px 12px', fontSize: 11, fontWeight: 600, borderRadius: 6,
                  border: 'none', cursor: 'pointer',
                  background: testing ? 'var(--border)' : '#6366f1',
                  color: testing ? 'var(--text-secondary)' : '#fff',
                  transition: 'all 0.15s',
                }}
              >
                {testing ? 'Applying…' : 'Apply now'}
              </button>
            )}
          </div>

          {testResult && (
            <div style={{
              marginTop: 8, fontSize: 11, padding: '5px 10px', borderRadius: 6,
              background: testResult.startsWith('Applied') ? '#22c55e22' : '#f59e0b22',
              color: testResult.startsWith('Applied') ? '#22c55e' : '#f59e0b',
              wordBreak: 'break-all', whiteSpace: 'pre-wrap',
            }}>
              {testResult}
            </div>
          )}
        </>
      ) : (
        <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
          Start live monitoring to detect ambient light and enable display adjustments.
        </div>
      )}
    </div>
  )
}
