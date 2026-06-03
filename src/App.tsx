import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import api, { liveAnalyzeUrl } from './api'
import Onboarding from './components/Onboarding'
import Preferences from './components/Preferences'
import Settings from './components/Settings'
import {
  loadProfileFromStorage,
  saveProfileToStorage,
  type UserProfile,
} from './types/profile'

type HistoryRow = {
  day: string
  fatigue: number
  posture: number
  eye: number
  stress: number
  wellness_score: number
  notes: string
}

type SummaryCard = { label: string; value: string; tone: string }

function MetricCard({ label, value, tone }: SummaryCard) {
  return (
    <article className={`metric-card metric-card--${tone}`}>
      <span className="metric-card__label">{label}</span>
      <strong className="metric-card__value">{value}</strong>
    </article>
  )
}

function cardsFromSnapshot(row: HistoryRow | Record<string, unknown> | null): SummaryCard[] {
  if (!row) {
    return [
      { label: 'Wellness', value: '—', tone: 'good' },
      { label: 'Fatigue', value: '—', tone: 'warn' },
      { label: 'Eye Strain', value: '—', tone: 'danger' },
      { label: 'Posture', value: '—', tone: 'warn' },
    ]
  }
  const raw = row as Record<string, unknown>
  const wellness = Number(raw.wellness_score ?? 0)
  return [
    { label: 'Wellness', value: wellness ? `${wellness}%` : '—', tone: wellness >= 70 ? 'good' : 'warn' },
    { label: 'Fatigue', value: String(raw.fatigue ?? raw.fatigue_score ?? '—'), tone: 'warn' },
    { label: 'Eye Strain', value: String(raw.eye ?? raw.eye_strain_score ?? '—'), tone: 'danger' },
    { label: 'Posture', value: String(raw.posture ?? raw.posture_score ?? '—'), tone: 'warn' },
  ]
}

type ActivityState = {
  date: string
  lastActivityAt: string
  screenSeconds: number
  activeSeconds: number
  idleSeconds: number
  interactionCount: number
  visible: boolean
}

function formatDuration(totalSeconds: number) {
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes}m ${seconds}s`
}

function mapHistory(items: Record<string, unknown>[]): HistoryRow[] {
  return items.slice(0, 14).reverse().map((it) => ({
    day: new Date(String(it.timestamp)).toLocaleDateString(undefined, { weekday: 'short' }),
    fatigue: Number(it.fatigue_score),
    posture: Number(it.posture_score),
    eye: Number(it.eye_strain_score),
    stress: Number(it.stress_score),
    wellness_score: Number(it.wellness_score),
    notes: String(it.notes ?? ''),
  }))
}

function App() {
  const [trendData, setTrendData] = useState<HistoryRow[]>([])
  const [summaryCards, setSummaryCards] = useState<SummaryCard[]>(cardsFromSnapshot(null))
  const [reminders, setReminders] = useState<string[]>([])
  const [primaryAlert, setPrimaryAlert] = useState('Start live monitoring to receive personalized alerts.')
  const [setupItems, setSetupItems] = useState<string[]>(['Checking API...'])
  const [liveEnabled, setLiveEnabled] = useState(false)
  const [liveMetrics, setLiveMetrics] = useState<Record<string, unknown> | null>(null)
  const [wsClient, setWsClient] = useState<WebSocket | null>(null)
  const [liveFrameSrc, setLiveFrameSrc] = useState<string | null>(null)
  const [consentGiven, setConsentGiven] = useState(false)
  const [prefsOpen, setPrefsOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [appSettings, setAppSettings] = useState<Record<string, unknown> | null>(null)
  const [liveUsedSettings, setLiveUsedSettings] = useState<Record<string, unknown> | null>(null)
  const [baselineNote, setBaselineNote] = useState('')
  const [weeklySummary, setWeeklySummary] = useState('')
  const [monthlySummary, setMonthlySummary] = useState('')
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null)
  const [showOnboarding, setShowOnboarding] = useState(false)
  const [editProfileOpen, setEditProfileOpen] = useState(false)
  const [profileReady, setProfileReady] = useState(false)
  const [activityState, setActivityState] = useState<ActivityState>({
    date: new Date().toISOString().slice(0, 10),
    lastActivityAt: new Date().toISOString(),
    screenSeconds: 0,
    activeSeconds: 0,
    idleSeconds: 0,
    interactionCount: 0,
    visible: typeof document !== 'undefined' ? document.visibilityState === 'visible' : true,
  })
  const lastInteractionRef = useRef<number>(Date.now())

  const refreshHistory = useCallback(async () => {
    const hist = await api.getHistory(14)
    const items = (hist.items ?? []) as Record<string, unknown>[]
    const mapped = mapHistory(items)
    if (mapped.length) {
      setTrendData(mapped)
      const latest = items[0] as Record<string, unknown>
      setSummaryCards(cardsFromSnapshot(latest))
      setPrimaryAlert(String(latest.notes ?? primaryAlert))
    }
  }, [])

  const applyProfile = useCallback((profile: UserProfile) => {
    setUserProfile(profile)
    saveProfileToStorage(profile)
    if (profile.webcam_consent) setConsentGiven(true)
    setShowOnboarding(false)
    setEditProfileOpen(false)
    setProfileReady(true)
  }, [])

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem('hg_settings')
      if (raw) setAppSettings(JSON.parse(raw))
      const cached = loadProfileFromStorage()
      if (cached?.onboarding_completed) {
        setUserProfile(cached)
        if (cached.webcam_consent) setConsentGiven(true)
      }
    } catch {
      // ignore
    }
  }, [])

  useEffect(() => {
    try {
      window.localStorage.setItem('hg_consent', consentGiven ? '1' : '0')
    } catch {
      // ignore
    }
  }, [consentGiven])

  useEffect(() => {
    const storageKey = 'hg_activity_metrics'
    const today = new Date().toISOString().slice(0, 10)
    try {
      const raw = window.localStorage.getItem(storageKey)
      if (raw) {
        const parsed = JSON.parse(raw)
        if (parsed?.date === today) {
          setActivityState(parsed)
          if (parsed.lastActivityAt) {
            lastInteractionRef.current = new Date(parsed.lastActivityAt).getTime()
          }
        }
      }
    } catch {
      // ignore invalid storage
    }

    const persistState = (state: typeof activityState) => {
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(state))
      } catch {
        // ignore storage errors
      }
    }

    const updateFromEvent = () => {
      lastInteractionRef.current = Date.now()
      setActivityState((prev) => {
        const next = {
          ...prev,
          lastActivityAt: new Date().toISOString(),
          interactionCount: prev.interactionCount + 1,
          visible: document.visibilityState === 'visible',
        }
        persistState(next)
        return next
      })
    }

    const handleVisibility = () => {
      setActivityState((prev) => {
        const next = { ...prev, visible: document.visibilityState === 'visible' }
        persistState(next)
        return next
      })
    }

    const events = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll'] as const
    events.forEach((eventName) => window.addEventListener(eventName, updateFromEvent, { passive: true }))
    document.addEventListener('visibilitychange', handleVisibility)

    const interval = window.setInterval(() => {
      const now = Date.now()
      const idle = now - lastInteractionRef.current > 60_000
      setActivityState((prev) => {
        const next = {
          ...prev,
          screenSeconds: prev.screenSeconds + 1,
          activeSeconds: prev.activeSeconds + (idle ? 0 : 1),
          idleSeconds: prev.idleSeconds + (idle ? 1 : 0),
          visible: document.visibilityState === 'visible',
        }
        persistState(next)
        return next
      })
    }, 1000)

    return () => {
      events.forEach((eventName) => window.removeEventListener(eventName, updateFromEvent))
      document.removeEventListener('visibilitychange', handleVisibility)
      window.clearInterval(interval)
    }
  }, [])

  useEffect(() => {
    const load = async () => {
      const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
      let healthy = false
      for (let i = 1; i <= 12; i++) {
        try {
          await api.getHealth()
          healthy = true
          break
        } catch {
          setSetupItems([`Waiting for local API (${i}/12)...`])
          await sleep(1000)
        }
      }

      if (!healthy) {
        setSetupItems(['Local API unavailable', 'Run: npm run dev'])
        const cached = loadProfileFromStorage()
        if (!cached?.onboarding_completed) setShowOnboarding(true)
        else {
          applyProfile(cached)
        }
        setProfileReady(Boolean(cached?.onboarding_completed))
        return
      }

      try {
        const profile = await api.getProfile()
        if (!profile.onboarding_completed) {
          setShowOnboarding(true)
          setProfileReady(false)
        } else {
          applyProfile(profile)
        }

        await refreshHistory()
        const baseline = await api.getBaseline()
        const samples = Number(baseline.sample_count ?? 0)
        if (samples < 10) {
          setBaselineNote('Baseline learning: use live monitoring for about 7 days for personalized alerts.')
        } else {
          setBaselineNote(`Personal baseline ready (${Math.round(samples)} samples).`)
        }
        const weekly = await api.getWeeklyReport()
        setWeeklySummary(
          `Weekly avg wellness ${weekly.average_wellness ?? '—'}% · fatigue ${weekly.average_fatigue ?? '—'} · eye strain ${weekly.average_eye_strain ?? '—'}`,
        )
        const monthly = await api.getMonthlyReport()
        setMonthlySummary(
          `Monthly avg wellness ${monthly.average_wellness ?? '—'}% · burnout risk ${String(monthly.burnout_risk ?? 'stable')}`,
        )
        const remote = await api.getSettings()
        setSetupItems([
          profile.onboarding_completed ? `Profile: ${profile.name}` : 'Complete setup to begin',
          remote.monitoring_paused ? 'Monitoring paused in settings' : 'Ready for webcam monitoring',
          'Local API connected',
          'Data stored locally only',
        ])
      } catch {
        const cached = loadProfileFromStorage()
        if (!cached?.onboarding_completed) setShowOnboarding(true)
        else if (cached) applyProfile(cached)
        setSetupItems(['Local API connected', 'Could not load full history yet'])
      }
    }
    load()
  }, [refreshHistory, applyProfile])

  async function doAnalyzeSample() {
    await api.analyzeMock({
      blink_rate: 12,
      eye_closure_ratio: 22,
      head_angle: 8,
      shoulder_balance: 4,
      session_minutes: 55,
      break_minutes: 2,
      activity_bursts: 3,
      yawn_count: 1,
    })
    await refreshHistory()
  }

  function stopLive() {
    wsClient?.close()
    setWsClient(null)
    setLiveEnabled(false)
    setLiveUsedSettings(null)
    setLiveFrameSrc(null)
  }

  async function toggleLive() {
    if (wsClient) {
      stopLive()
      return
    }

    if (!consentGiven) return

    const settings = { ...(appSettings ?? {}) }
    try {
      const remote = await api.getSettings()
      if (remote.monitoring_paused) {
        setPrimaryAlert('Monitoring is paused. Open Settings to resume.')
        return
      }
    } catch {
      // continue if API check fails
    }

    const used = {
      frames: Boolean(settings.streamFramesDefault),
      simulate: Boolean(settings.simulateByDefault),
      sampleInterval: settings.sampleInterval ? Number(settings.sampleInterval) : 0.8,
    }
    setLiveUsedSettings(used)

    const ws = new WebSocket(
      liveAnalyzeUrl({
        frames: used.frames,
        simulate: used.simulate,
        sampleInterval: used.sampleInterval,
      }),
    )

    ws.onopen = () => {
      setLiveEnabled(true)
      setWsClient(ws)
      setSetupItems((prev) => {
        const next = prev.filter((p) => !p.startsWith('Live'))
        return [...next, used.simulate ? 'Live: simulated capture' : 'Live: webcam analysis running']
      })
    }

    ws.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data) as Record<string, unknown>
        if (data.paused) {
          setPrimaryAlert(String(data.notes))
          stopLive()
          return
        }
        setLiveMetrics(data)
        setSummaryCards(cardsFromSnapshot(data))
        const list = Array.isArray(data.reminders) ? (data.reminders as string[]) : []
        setReminders(list)
        if (list[0]) setPrimaryAlert(list[0])
        else if (data.notes) setPrimaryAlert(String(data.notes))
        if (data.frame_b64) {
          setLiveFrameSrc(`data:image/jpeg;base64,${data.frame_b64}`)
        }
      } catch {
        // ignore
      }
    }

    ws.onclose = () => {
      setLiveEnabled(false)
      setWsClient(null)
      setLiveUsedSettings(null)
      refreshHistory()
    }

    ws.onerror = () => {
      setPrimaryAlert('Live connection failed. Is the Python service running on port 8000?')
      stopLive()
    }
  }

  useEffect(() => () => stopLive(), [])

  useEffect(() => {
    if (!reminders.length || !consentGiven) return

    const primary = reminders[0]
    if (!primary) return

    if ('Notification' in window) {
      if (Notification.permission === 'default') {
        Notification.requestPermission()
      }
      if (Notification.permission === 'granted') {
        new Notification('HumanGuardian AI reminder', {
          body: primary,
        })
      }
    }
  }, [reminders, consentGiven])

  const focusData = trendData.length
    ? trendData.map((row, idx) => ({
        time: row.day,
        focus: Math.max(0, 100 - row.fatigue),
        key: idx,
      }))
    : []

  if (showOnboarding || editProfileOpen) {
    return (
      <Onboarding
        initialProfile={userProfile ?? loadProfileFromStorage()}
        editMode={editProfileOpen}
        onComplete={applyProfile}
        onCancel={editProfileOpen ? () => setEditProfileOpen(false) : undefined}
      />
    )
  }

  if (!profileReady) {
    return (
      <div className="onboarding-overlay">
        <div className="onboarding-card" style={{ textAlign: 'center' }}>
          <p className="eyebrow">HumanGuardian AI</p>
          <h2>Loading your profile…</h2>
          <p className="onboarding-lead">Connecting to local wellness service.</p>
        </div>
      </div>
    )
  }

  return (
    <div className="app-shell">
      <aside className="side-rail">
        <div>
          <div className="brand-mark">HG</div>
          <p className="eyebrow">HumanGuardian AI</p>
          <h1>
            {userProfile?.name
              ? `Hello, ${userProfile.name.split(' ')[0]}`
              : 'Personal Digital Wellness Twin'}
          </h1>
          <p className="intro">
            Privacy-first desktop wellness monitoring for long screen-time sessions, fatigue awareness,
            posture correction, and burnout prevention.
            {userProfile ? (
              <> Focus: {userProfile.health_focus.length ? userProfile.health_focus.join(', ').replace(/_/g, ' ') : 'general wellness'}.</>
            ) : null}
          </p>
        </div>

        <div className="side-panel">
          <h2>Setup Status</h2>
          <ul className="check-list">
            {setupItems.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          {baselineNote ? <p style={{ fontSize: 12, color: '#94a3b8', marginTop: 8 }}>{baselineNote}</p> : null}
        </div>

        <div className="side-panel">
          <h2>Activity tracking</h2>
          <ul className="check-list">
            <li>Screen time today: {formatDuration(activityState.screenSeconds)}</li>
            <li>Active time: {formatDuration(activityState.activeSeconds)}</li>
            <li>Idle time: {formatDuration(activityState.idleSeconds)}</li>
            <li>Interactions: {activityState.interactionCount}</li>
            <li>App visible: {activityState.visible ? 'Yes' : 'No'}</li>
          </ul>
        </div>

        <div className="side-panel side-panel--accent">
          <h2>Today&apos;s Alert</h2>
          <p>{primaryAlert}</p>
          {weeklySummary ? <p style={{ fontSize: 12, marginTop: 8, opacity: 0.85 }}>{weeklySummary}</p> : null}
          {monthlySummary ? <p style={{ fontSize: 12, marginTop: 8, opacity: 0.85 }}>{monthlySummary}</p> : null}
        </div>
      </aside>

      <main className="dashboard">
        <header className="hero-banner">
          <div>
            <p className="eyebrow">Local-only wellness intelligence</p>
            <h2>Healthy work habits without random reminders.</h2>
            <p>
              Webcam AI, screen-time tracking, and local history combine to detect tiredness, eye strain,
              posture drift, and overwork patterns. This app does not diagnose disease.
            </p>
          </div>
          <div className="hero-score">
            <span>Wellness Score</span>
            <strong>{summaryCards[0]?.value ?? '—'}</strong>
            <small>{liveMetrics?.notes ? String(liveMetrics.notes) : 'From your local baseline'}</small>
            <div style={{ marginTop: 8 }}>
              <button type="button" onClick={doAnalyzeSample}>Save sample snapshot</button>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 }}>
                <input
                  type="checkbox"
                  checked={consentGiven}
                  onChange={(e) => setConsentGiven(e.target.checked)}
                />
                <span style={{ fontSize: 12 }}>I consent to local webcam capture (never uploaded)</span>
              </label>
              <button type="button" onClick={() => toggleLive()} style={{ marginLeft: 0, marginTop: 8 }} disabled={!consentGiven && !liveEnabled}>
                {liveEnabled ? 'Stop Live' : 'Start Live'}
              </button>
              <button type="button" onClick={() => setPrefsOpen(true)} style={{ marginLeft: 8 }}>Preferences</button>
              <button type="button" onClick={() => setSettingsOpen(true)} style={{ marginLeft: 8 }}>Settings</button>
              {liveMetrics ? (
                <div style={{ marginTop: 6, fontSize: 12 }}>
                  Live: blink {String(liveMetrics.blink_rate)}/min · eye {String(liveMetrics.eye_closure_ratio)} · yawns {String(liveMetrics.yawn_count ?? 0)}
                  {liveMetrics.camera_ok === false ? ' · no camera' : ''}
                </div>
              ) : null}
              {liveUsedSettings ? (
                <div style={{ marginTop: 8, fontSize: 12, background: 'rgba(255,255,255,0.02)', padding: 8, borderRadius: 6 }}>
                  <div style={{ fontSize: 12, color: '#cbd5e1', marginBottom: 6 }}>Active Live Settings</div>
                  <div>Sample interval: {String(liveUsedSettings.sampleInterval ?? 'default')}s</div>
                  <div>Stream frames: {liveUsedSettings.frames ? 'yes' : 'no'}</div>
                  <div>Simulated: {liveUsedSettings.simulate ? 'yes' : 'no'}</div>
                </div>
              ) : null}
              {liveFrameSrc ? (
                <div style={{ marginTop: 8 }}>
                  <img src={liveFrameSrc} alt="Live preview" style={{ width: 240, height: 'auto', borderRadius: 8, border: '1px solid rgba(255,255,255,0.06)' }} />
                </div>
              ) : null}
            </div>
          </div>
        </header>

        <section className="metrics-grid" aria-label="Summary metrics">
          {summaryCards.map((card) => (
            <MetricCard key={card.label} {...card} />
          ))}
        </section>

        <section className="content-grid">
          <article className="panel panel--wide">
            <div className="panel__header">
              <div>
                <p className="eyebrow">Weekly trends</p>
                <h3>Fatigue, posture, eye strain, and stress</h3>
              </div>
              <span className="pill">Local SQLite history</span>
            </div>
            <div className="chart-wrap chart-wrap--large">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={trendData.length ? trendData : [{ day: '—', fatigue: 0, posture: 0, eye: 0, stress: 0 }]}>
                  <defs>
                    <linearGradient id="fatigueFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#7dd3fc" stopOpacity={0.45} />
                      <stop offset="95%" stopColor="#7dd3fc" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="eyeFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#facc15" stopOpacity={0.45} />
                      <stop offset="95%" stopColor="#facc15" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" />
                  <XAxis dataKey="day" tickLine={false} axisLine={false} />
                  <YAxis tickLine={false} axisLine={false} />
                  <Tooltip contentStyle={{ background: '#0f172a', border: '1px solid rgba(255,255,255,0.08)' }} />
                  <Legend />
                  <Area type="monotone" dataKey="fatigue" stroke="#7dd3fc" fill="url(#fatigueFill)" strokeWidth={2} />
                  <Area type="monotone" dataKey="eye" stroke="#facc15" fill="url(#eyeFill)" strokeWidth={2} />
                  <Line type="monotone" dataKey="posture" stroke="#34d399" strokeWidth={2} dot={false} />
                  <Line type="monotone" dataKey="stress" stroke="#fb7185" strokeWidth={2} dot={false} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </article>

          <article className="panel">
            <div className="panel__header">
              <div>
                <p className="eyebrow">Focus pattern</p>
                <h3>Energy from history</h3>
              </div>
            </div>
            <div className="chart-wrap chart-wrap--compact">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={focusData.length ? focusData : [{ time: '—', focus: 0 }]}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" />
                  <XAxis dataKey="time" tickLine={false} axisLine={false} />
                  <YAxis tickLine={false} axisLine={false} />
                  <Tooltip contentStyle={{ background: '#0f172a', border: '1px solid rgba(255,255,255,0.08)' }} />
                  <Bar dataKey="focus" fill="#60a5fa" radius={[10, 10, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </article>

          <article className="panel">
            <div className="panel__header">
              <div>
                <p className="eyebrow">Reminder engine</p>
                <h3>Next suggested actions</h3>
              </div>
            </div>
            <ul className="reminder-list">
              {reminders.length ? reminders.map((item) => (
                <li key={item}>{item}</li>
              )) : (
                <li>Start live monitoring or save a sample to generate reminders.</li>
              )}
            </ul>
          </article>
        </section>
      </main>
      <Preferences open={prefsOpen} onClose={() => setPrefsOpen(false)} consentGiven={consentGiven} setConsentGiven={setConsentGiven} />
      <Settings
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onEditProfile={() => {
          setSettingsOpen(false)
          setEditProfileOpen(true)
        }}
        onDataCleared={() => {
          setTrendData([])
          setSummaryCards(cardsFromSnapshot(null))
          setReminders([])
          refreshHistory()
        }}
      />
    </div>
  )
}

export default App
