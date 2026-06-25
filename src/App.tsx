import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import api, { liveAnalyzeUrl, type CameraStatus, type ModelsStatus } from './api'
import Onboarding from './components/Onboarding'
import Preferences from './components/Preferences'
import ReminderActionBar from './components/ReminderActionBar'
import ReportsPanel from './components/ReportsPanel'
import ScreenTimePanel from './components/ScreenTimePanel'
import Settings from './components/Settings'
import TabNav, { tabPanelProps, type AppTab } from './components/TabNav'
import TimelinePanel from './components/TimelinePanel'
import WellnessTwinPanel from './components/WellnessTwinPanel'
import FaceSketch, { type FaceSketchPayload } from './components/FaceSketch'
import MovementVisionPanel, { type MovementMetrics, type VisionMetrics } from './components/MovementVisionPanel'
import { AlertNotification, type AlertPayload } from './components/AlertNotification'
import SleepLogPanel from './components/SleepLogPanel'
import EnergyLogPanel from './components/EnergyLogPanel'
import PomodoroTimer from './components/PomodoroTimer'
import HabitStreaksPanel from './components/HabitStreaksPanel'
import FocusHoursChart from './components/FocusHoursChart'
import AmbientLightChart from './components/AmbientLightChart'
import StretchGuideModal from './components/StretchGuideModal'
import AutoBrightnessWidget from './components/AutoBrightnessWidget'
import ErgonomicPanel, { type ErgonomicMetrics } from './components/ErgonomicPanel'
import { useTranslation } from './i18n'
import { formatBaselineNote } from './lib/baselineProgress'
import { healthFocusI18nKey } from './lib/healthFocus'
import { apiErrorParams, describeApiError, describeCameraIssue, describeLiveWsNotes } from './lib/apiErrors'
import {
  ensureNotificationPermission,
  showHealthAlert,
  HEALTH_NOTIFICATION_COOLDOWN_MS,
  type ActiveReminder,
} from './lib/notifications'
import { getActiveWindowTitle, isTauri } from './lib/tauriBridge'
import { useBackgroundMonitoring, useFaceProximity } from './lib/backgroundMonitoring'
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
    <article className={`metric-card metric-card--${tone}`} aria-label={`${label}: ${value}`}>
      <span className="metric-card__label">{label}</span>
      <strong className="metric-card__value">{value}</strong>
    </article>
  )
}

const DISTANCE_OVERLAY_COOLDOWN: Record<string, number> = {
  too_close: 30_000,
  close_light: 90_000,
  too_far: 60_000,
  far_light: 120_000,
}

type TranslateFn = (path: string, params?: Record<string, string | number>) => string

function cardsFromSnapshot(row: HistoryRow | Record<string, unknown> | null, tr: TranslateFn): SummaryCard[] {
  if (!row) {
    return [
      { label: tr('metrics.wellness'), value: '—', tone: 'good' },
      { label: tr('metrics.fatigue'), value: '—', tone: 'warn' },
      { label: tr('metrics.eyeStrain'), value: '—', tone: 'danger' },
      { label: tr('metrics.posture'), value: '—', tone: 'warn' },
    ]
  }
  const raw = row as Record<string, unknown>
  const wellness = Number(raw.wellness_score ?? 0)
  return [
    { label: tr('metrics.wellness'), value: wellness ? `${wellness}%` : '—', tone: wellness >= 70 ? 'good' : 'warn' },
    { label: tr('metrics.fatigue'), value: String(raw.fatigue ?? raw.fatigue_score ?? '—'), tone: 'warn' },
    { label: tr('metrics.eyeStrain'), value: String(raw.eye ?? raw.eye_strain_score ?? '—'), tone: 'danger' },
    { label: tr('metrics.posture'), value: String(raw.posture ?? raw.posture_score ?? '—'), tone: 'warn' },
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

type ReminderDetail = { kind: string; message: string; stretch_guide?: boolean }

function App() {
  const { t, locale } = useTranslation()

  useEffect(() => {
    const labels = [
      t('metrics.wellness'),
      t('metrics.fatigue'),
      t('metrics.eyeStrain'),
      t('metrics.posture'),
    ]
    setSummaryCards((cards) => cards.map((card, index) => ({ ...card, label: labels[index] ?? card.label })))
  }, [locale, t])
  // Theme
  const [theme, setTheme] = useState<'dark' | 'light'>(() =>
    (localStorage.getItem('hg-theme') as 'dark' | 'light') ?? 'dark'
  )
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    localStorage.setItem('hg-theme', theme)
  }, [theme])

  const [trendData, setTrendData] = useState<HistoryRow[]>([])
  const [summaryCards, setSummaryCards] = useState<SummaryCard[]>(() => cardsFromSnapshot(null, t))
  const [reminders, setReminders] = useState<string[]>([])
  const [reminderDetails, setReminderDetails] = useState<ReminderDetail[]>([])
  const [activeReminder, setActiveReminder] = useState<ActiveReminder | null>(null)
  const [reminderBusy, setReminderBusy] = useState(false)
  const [primaryAlert, setPrimaryAlert] = useState(() => t('alerts.startLive'))
  const [setupItems, setSetupItems] = useState<string[]>(() => [t('setup.checkingApi')])
  const [liveEnabled, setLiveEnabled] = useState(false)
  const [liveMetrics, setLiveMetrics] = useState<Record<string, unknown> | null>(null)
  const [visionGuideActive, setVisionGuideActive] = useState(false)
  const [wsClient, setWsClient] = useState<WebSocket | null>(null)
  const [liveFrameSrc, setLiveFrameSrc] = useState<string | null>(null)
  const [faceSketch, setFaceSketch] = useState<FaceSketchPayload | null>(null)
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
  const [cameraStatus, setCameraStatus] = useState<CameraStatus | null>(null)
  const [modelsStatus, setModelsStatus] = useState<ModelsStatus | null>(null)
  const [activeTab, setActiveTab] = useState<AppTab>('dashboard')
  const [burnoutSummary, setBurnoutSummary] = useState<string>('')
  const [showStretchGuide, setShowStretchGuide] = useState(false)
  const [autoBrightnessEnabled, setAutoBrightnessEnabled] = useState(() => {
    try { return window.localStorage.getItem('hg_auto_brightness') !== '0' } catch { return true }
  })
  const [ambientBrightness, setAmbientBrightness] = useState<number | null>(null)
  const [recommendedBrightness, setRecommendedBrightness] = useState<number | null>(null)
  const [lastSetBrightness, setLastSetBrightness] = useState<number | null>(null)
  const lastBrightnessSetRef = useRef<number>(0)
  const lastBrightnessLevelRef = useRef<number>(-1)
  const autoBrightnessEnabledRef = useRef(autoBrightnessEnabled)
  const [autoWarmthEnabled, setAutoWarmthEnabled] = useState(() => {
    try {
      const stored = window.localStorage.getItem('hg_auto_warmth')
      return stored === null ? true : stored !== '0' // default ON, like brightness
    } catch { return true }
  })
  const [recommendedWarmth, setRecommendedWarmth] = useState<number | null>(null)
  const [lastSetWarmth, setLastSetWarmth] = useState<number | null>(null)
  const lastWarmthSetRef = useRef<number>(0)
  const lastWarmthLevelRef = useRef<number>(-99) // ensures first frame always applies
  const autoWarmthEnabledRef = useRef(autoWarmthEnabled)
  // Tracks last applied display profile so both brightness and warmth go in one GDI call
  const currentDisplayBrightnessRef = useRef<number>(50)
  const currentDisplayWarmthRef = useRef<number>(0)
  const lastReminderRef = useRef<string>('')
  const lastWindowPollRef = useRef<string>('')
  // Tracks when each notification kind was last shown — prevents spam while allowing re-alerts
  const lastNotifPerKindRef = useRef<Map<string, number>>(new Map())
  // Whether the user intentionally has live running (used for auto-reconnect)
  const wantLiveRef = useRef(false)
  const [activityState, setActivityState] = useState<ActivityState>({
    date: new Date().toISOString().slice(0, 10),
    lastActivityAt: new Date().toISOString(),
    screenSeconds: 0,
    activeSeconds: 0,
    idleSeconds: 0,
    interactionCount: 0,
    visible: typeof document !== 'undefined' ? document.visibilityState === 'visible' : true,
  })
  const activityStateRef = useRef<ActivityState>(activityState)
  const lastInteractionRef = useRef<number>(Date.now())

  // Alert and proximity monitoring state
  const [currentAlert, setCurrentAlert] = useState<AlertPayload | null>(null)
  // Per-status cooldown tracking for the system overlay (ms since last alert)
  const lastDistanceOverlayRef = useRef<Record<string, number>>({})
  const lastDistanceStatusRef  = useRef<string>('ok')
  // Posture alert tracking
  const badPostureStartRef    = useRef<number | null>(null)
  const lastPostureAlertRef   = useRef<number>(0)
  const POSTURE_ALERT_COOLDOWN = 5 * 60 * 1000  // don't re-alert within 5 min

  // Show system-level always-on-top overlay for distance warnings
  const triggerDistanceOverlay = useCallback(async (distanceStatus: string) => {
    if (distanceStatus === 'ok' || distanceStatus === 'unknown') return
    const cooldown = DISTANCE_OVERLAY_COOLDOWN[distanceStatus] ?? 60_000
    const now = Date.now()
    const last = lastDistanceOverlayRef.current[distanceStatus] ?? 0
    if (now - last < cooldown) return
    lastDistanceOverlayRef.current[distanceStatus] = now

    type OverlayConfig = { title: string; message: string; severity: 'danger' | 'warning' | 'light'; ms: number }
    const configs: Record<string, OverlayConfig> = {
      too_close: {
        title: t('alerts.tooClose'),
        message: t('alerts.moveBackFromScreen'),
        severity: 'danger',
        ms: 7000,
      },
      close_light: {
        title: t('alerts.gettingClose'),
        message: t('alerts.moveBackSlightly'),
        severity: 'light',
        ms: 5000,
      },
      too_far: {
        title: t('alerts.tooFar'),
        message: t('alerts.moveCloserToScreen'),
        severity: 'warning',
        ms: 6000,
      },
      far_light: {
        title: t('alerts.movingFar'),
        message: t('alerts.adjustYourPosition'),
        severity: 'light',
        ms: 5000,
      },
    }
    const cfg = configs[distanceStatus]
    if (!cfg) return

    if (isTauri()) {
      try {
        const { invoke } = await import('@tauri-apps/api/core')
        await invoke('show_distance_overlay', {
          alertType: distanceStatus,
          title: cfg.title,
          message: cfg.message,
          severity: cfg.severity,
          autoDismissMs: cfg.ms,
        })
        return
      } catch {}
    }

    // Fallback: show in-app alert when not Tauri or overlay unavailable
    setCurrentAlert({
      type: 'proximity',
      title: cfg.title,
      message: cfg.message,
      icon: cfg.severity === 'danger' ? '⚠️' : cfg.severity === 'warning' ? '📏' : '💡',
      duration: cfg.ms,
    })
  }, [t])

  const refreshHistory = useCallback(async () => {
    try {
      const hist = await api.getHistory(14)
      const items = (hist.items ?? []) as Record<string, unknown>[]
      const mapped = mapHistory(items)
      if (mapped.length) {
        setTrendData(mapped)
        const latest = items[0] as Record<string, unknown>
        setSummaryCards(cardsFromSnapshot(latest, t))
        if (latest.notes) setPrimaryAlert(String(latest.notes))
      }
    } catch {
      // history optional on first load
    }
  }, [t])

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
      if (raw) {
        const parsed = JSON.parse(raw)
        const sampleInterval = Number(parsed.sampleInterval)
        setAppSettings({
          ...parsed,
          sampleInterval:
            Number.isFinite(sampleInterval) && sampleInterval > 0 && sampleInterval < 0.3
              ? Math.max(0.02, sampleInterval)
              : 0.033,
        })
      }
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
    autoBrightnessEnabledRef.current = autoBrightnessEnabled
    try {
      window.localStorage.setItem('hg_auto_brightness', autoBrightnessEnabled ? '1' : '0')
    } catch {
      // ignore
    }
  }, [autoBrightnessEnabled])

  useEffect(() => {
    autoWarmthEnabledRef.current = autoWarmthEnabled
    try {
      window.localStorage.setItem('hg_auto_warmth', autoWarmthEnabled ? '1' : '0')
    } catch {
      // ignore
    }
    // Reset display colour when user turns warmth off
    if (!autoWarmthEnabled && isTauri()) {
      import('@tauri-apps/api/core')
        .then(({ invoke }) => invoke('reset_display_profile'))
        .catch(() => {})
    }
  }, [autoWarmthEnabled])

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

    let lastPersistAt = 0
    const PERSIST_INTERVAL_MS = 10_000

    const persistState = (state: typeof activityState, force = false) => {
      const now = Date.now()
      if (!force && now - lastPersistAt < PERSIST_INTERVAL_MS) return
      lastPersistAt = now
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
        persistState(next, true)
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
    activityStateRef.current = activityState
  }, [activityState])

  useEffect(() => {
    if (!profileReady) return
    ensureNotificationPermission().catch(() => {})
  }, [profileReady])

  useEffect(() => {
    if (!profileReady) return
    let cancelled = false
    let timer: number | undefined

    const poll = async () => {
      try {
        let status = await api.getModelsStatus()
        if (!status.ready && status.status !== 'downloading') {
          status = await api.ensureModels()
        }
        if (cancelled) return
        setModelsStatus(status)
        if (!status.ready && (status.status === 'downloading' || status.status === 'idle')) {
          timer = window.setTimeout(poll, 1000)
        }
      } catch {
        if (!cancelled) setModelsStatus(null)
      }
    }

    poll()
    return () => {
      cancelled = true
      if (timer) window.clearTimeout(timer)
    }
  }, [profileReady])

  useEffect(() => {
    if (!profileReady) return
    const sync = async () => {
      const windowTitle = await getActiveWindowTitle()
      lastWindowPollRef.current = windowTitle
      const current = activityStateRef.current
      try {
        const systemIdleSec = Math.max(
          0,
          Math.floor((Date.now() - lastInteractionRef.current) / 1000),
        )
        await api.syncActivity({
          date: current.date,
          screen_seconds: current.screenSeconds,
          active_seconds: current.activeSeconds,
          idle_seconds: current.idleSeconds,
          interaction_count: current.interactionCount,
          system_idle_sec: systemIdleSec,
          active_window: windowTitle,
          tick_seconds: 30,
        })
      } catch (err) {
        console.warn('Activity sync failed:', err)
      }
    }
    sync()
    const intervalMs = isTauri() ? 10_000 : 30_000
    const id = window.setInterval(sync, intervalMs)
    return () => window.clearInterval(id)
  }, [profileReady])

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
          setSetupItems([t('setup.waitingApi', { n: i })])
          await sleep(1000)
        }
      }

      if (!healthy) {
        setSetupItems([t('setup.apiUnavailable'), t('setup.runDev')])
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

        try {
          const cam = await api.getCameraStatus()
          setCameraStatus(cam)
        } catch {
          setCameraStatus(null)
        }

        await refreshHistory()
        const baseline = await api.getBaseline()
        setBaselineNote(formatBaselineNote(baseline, t))
        const weekly = await api.getWeeklyReport()
        setWeeklySummary(
          `Weekly avg wellness ${weekly.average_wellness ?? '—'}% · fatigue ${weekly.average_fatigue ?? '—'} · eye strain ${weekly.average_eye_strain ?? '—'}`,
        )
        const monthly = await api.getMonthlyReport()
        setMonthlySummary(
          `Monthly avg wellness ${monthly.average_wellness ?? '—'}% · burnout risk ${String(monthly.burnout_risk ?? 'stable')}`,
        )
        try {
          const burnout = await api.getBurnout()
          setBurnoutSummary(String(burnout.message ?? ''))
        } catch {
          setBurnoutSummary('')
        }
        const remote = await api.getSettings()
        setSetupItems([
          profile.onboarding_completed ? t('setup.profileLabel', { name: profile.name }) : t('setup.completeSetup'),
          remote.monitoring_paused ? t('setup.monitoringPaused') : t('setup.readyMonitoring'),
          t('setup.apiConnected'),
          t('setup.dataLocal'),
        ])
      } catch (err) {
        const cached = loadProfileFromStorage()
        if (!cached?.onboarding_completed) setShowOnboarding(true)
        else if (cached) applyProfile(cached)
        setSetupItems([t('setup.apiConnected'), t('setup.historyPending')])
        setPrimaryAlert(t(describeApiError(err), apiErrorParams(err)))
      }
    }
    load()
  }, [refreshHistory, applyProfile, t])

  useFaceProximity(faceSketch, () => {})
  useBackgroundMonitoring({})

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

  function stopLive(userInitiated = false) {
    wsClient?.close()
    setWsClient(null)
    setLiveEnabled(false)
    setLiveUsedSettings(null)
    setLiveFrameSrc(null)
    if (userInitiated) wantLiveRef.current = false
  }

  async function toggleLive() {
    if (wsClient) {
      stopLive(true)
      return
    }
    wantLiveRef.current = true

    if (!consentGiven) return

    const settings = { ...(appSettings ?? {}) }
    try {
      const remote = await api.getSettings()
      if (remote.monitoring_paused) {
        setPrimaryAlert(t('alerts.monitoringPaused'))
        return
      }
    } catch {
      // continue if API check fails
    }

    const sampleIntervalRaw = Number(settings.sampleInterval)
    const sampleInterval =
      Number.isFinite(sampleIntervalRaw) && sampleIntervalRaw > 0 && sampleIntervalRaw < 0.3
        ? Math.max(0.02, sampleIntervalRaw)
        : 0.033

    const used = {
      frames: Boolean(settings.streamFramesDefault),
      simulate: Boolean(settings.simulateByDefault),
      sampleInterval,
    }

    if (!used.simulate) {
      try {
        const cam = await api.getCameraStatus()
        setCameraStatus(cam)
        const cameraIssue = describeCameraIssue(cam)
        if (cameraIssue) {
          setPrimaryAlert(t(cameraIssue))
          return
        }
        if (!cam.available) {
          setPrimaryAlert(cam.hint || t('errors.cameraBlocked'))
          return
        }
      } catch (err) {
        setPrimaryAlert(t(describeApiError(err), apiErrorParams(err)))
        return
      }
    }

    setLiveUsedSettings(used)

    const ws = new WebSocket(
      await liveAnalyzeUrl({
        frames: used.frames,
        simulate: used.simulate,
        sampleInterval: used.sampleInterval,
      }),
    )

    ws.onopen = () => {
      setLiveEnabled(true)
      setWsClient(ws)
      if (!used.simulate) {
        setVisionGuideActive(true)
      }
      setSetupItems((prev) => {
        const next = prev.filter((p) => !p.toLowerCase().includes('live') && !p.toLowerCase().includes('vivo'))
        return [...next, used.simulate ? t('hero.liveSimulated') : t('hero.liveWebcam')]
      })
    }

    ws.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data) as Record<string, unknown>
        if (data.paused) {
          const notes = String(data.notes ?? '')
          const mapped = describeLiveWsNotes(notes)
          setPrimaryAlert(mapped ? t(mapped) : notes)
          stopLive()
          return
        }
        setLiveMetrics(data)
        const sketch = data.face_sketch as FaceSketchPayload | undefined
        if (sketch?.mesh?.length) setFaceSketch(sketch)
        setSummaryCards(cardsFromSnapshot(data, t))
        const list = Array.isArray(data.reminders) ? (data.reminders as string[]) : []
        const details = Array.isArray(data.reminder_details)
          ? (data.reminder_details as ReminderDetail[])
          : list.map((message) => ({ kind: 'wellness', message }))
        setReminders(list)
        setReminderDetails(details)
        if (data.camera_ok === false && data.notes) {
          const notes = String(data.notes)
          const mapped = describeCameraIssue({
            available: false,
            opened: false,
            reads_frames: false,
            mediapipe_ok: true,
            message: notes,
            hint: notes,
          })
          setPrimaryAlert(mapped ? t(mapped) : notes)
        } else if (list[0]) setPrimaryAlert(list[0])
        else if (data.notes) setPrimaryAlert(String(data.notes))
        if (data.frame_b64) {
          setLiveFrameSrc(`data:image/jpeg;base64,${data.frame_b64}`)
        }
        // Trigger system overlay for distance warnings (works even when minimized)
        const vision = data.vision as {
          distance_status?: string
          brightness?: number
          recommended_screen_brightness?: number
          recommended_color_warmth?: number
        } | undefined
        if (vision?.distance_status) {
          const ds = vision.distance_status
          // Reset cooldowns when distance returns to ok so the next
          // too-close / too-far event always fires a fresh alert
          if ((ds === 'ok' || ds === 'unknown') && lastDistanceStatusRef.current !== 'ok') {
            lastDistanceOverlayRef.current = {}
          }
          lastDistanceStatusRef.current = ds
          triggerDistanceOverlay(ds)
        }

        // Auto screen brightness + color temperature — adjust based on ambient light, time, and fatigue
        if (typeof vision?.brightness === 'number') {
          setAmbientBrightness(vision.brightness)
        }

        const applyDisplayProfile = (brightness: number, warmth: number) => {
          import('@tauri-apps/api/core')
            .then(({ invoke }) => invoke<string>('set_display_profile', { brightness, warmth }))
            .catch(() => {})
        }

        if (typeof vision?.recommended_screen_brightness === 'number') {
          const rec = vision.recommended_screen_brightness
          setRecommendedBrightness(rec)
          currentDisplayBrightnessRef.current = rec

          if (autoBrightnessEnabledRef.current && isTauri()) {
            const now = Date.now()
            const timeSinceLast = now - lastBrightnessSetRef.current
            const levelDiff = Math.abs(rec - lastBrightnessLevelRef.current)
            if (timeSinceLast > 5_000 && levelDiff >= 1) {
              lastBrightnessSetRef.current = now
              lastBrightnessLevelRef.current = rec
              setLastSetBrightness(rec)
              const warmth = autoWarmthEnabledRef.current ? currentDisplayWarmthRef.current : 0
              if (warmth > 0) {
                // Combined brightness + color temperature in one GDI call
                applyDisplayProfile(rec, warmth)
              } else {
                // Brightness-only — use existing command (no Rust recompile needed)
                import('@tauri-apps/api/core')
                  .then(({ invoke }) => invoke<string>('set_screen_brightness', { level: rec }))
                  .catch(() => {})
              }
            }
          }
        }

        if (typeof vision?.recommended_color_warmth === 'number') {
          const warm = vision.recommended_color_warmth
          setRecommendedWarmth(warm)
          currentDisplayWarmthRef.current = warm

          if (autoWarmthEnabledRef.current && isTauri()) {
            const now = Date.now()
            const timeSinceLast = now - lastWarmthSetRef.current
            const levelDiff = Math.abs(warm - lastWarmthLevelRef.current)
            if (timeSinceLast > 5_000 && levelDiff >= 1) {
              lastWarmthSetRef.current = now
              lastWarmthLevelRef.current = warm
              setLastSetWarmth(warm)
              const brightness = autoBrightnessEnabledRef.current
                ? currentDisplayBrightnessRef.current
                : 100
              applyDisplayProfile(brightness, warm)
            }
          }
        }

        // ── Posture alert: fire after 5 min of continuous bad posture ────────
        const erg = data.ergonomic as {
          ergonomic_score?: number
          calibrated?: boolean
          primary_issue?: { severity: string; message: string; type: string } | null
          issues?: { severity: string }[]
        } | undefined

        if (erg && erg.calibrated !== false) {
          const score = erg.ergonomic_score ?? 100
          const hasHighIssue = (erg.issues ?? []).some(i => i.severity === 'high')
          const isBadPosture = score < 65 || hasHighIssue

          const now = Date.now()
          if (isBadPosture) {
            if (badPostureStartRef.current === null) {
              badPostureStartRef.current = now
            } else if (
              now - badPostureStartRef.current >= (parseInt(localStorage.getItem('hg-posture-alert-minutes') ?? '1', 10) || 1) * 60_000 &&
              now - lastPostureAlertRef.current >= POSTURE_ALERT_COOLDOWN
            ) {
              lastPostureAlertRef.current = now
              badPostureStartRef.current = now

              const primaryMsg = erg.primary_issue?.message
                ?? 'Your posture has been poor for a while. Sit up straight and adjust your position.'

              const hasHigh = erg.issues?.some((i: { severity: string }) => i.severity === 'high')
              const severity = hasHigh ? 'danger' : 'warning'

              if (isTauri()) {
                import('@tauri-apps/api/core')
                  .then(({ invoke }) => invoke('show_distance_overlay', {
                    alertType: 'posture',
                    title: 'Poor Posture Detected',
                    message: primaryMsg,
                    severity,
                    autoDismissMs: 10000,
                  }))
                  .catch(() => {
                    setCurrentAlert({ type: 'reminder', title: 'Poor Posture Detected', message: primaryMsg, icon: '🪑', duration: 10000 })
                  })
              } else {
                setCurrentAlert({ type: 'reminder', title: 'Poor Posture Detected', message: primaryMsg, icon: '🪑', duration: 10000 })
              }
            }
          } else {
            badPostureStartRef.current = null
            lastPostureAlertRef.current = 0    // posture improved — next slump fires a fresh alert
          }
        }
      } catch {
        // ignore
      }
    }

    ws.onclose = () => {
      badPostureStartRef.current = null
      // Reset display colour profile when live monitoring stops
      if (isTauri()) {
        import('@tauri-apps/api/core')
          .then(({ invoke }) => invoke('reset_display_profile'))
          .catch(() => {})
      }
      setLiveEnabled(false)
      setWsClient(null)
      setLiveUsedSettings(null)
      setFaceSketch(null)
      setVisionGuideActive(false)
      refreshHistory().then(async () => {
        try {
          const baseline = await api.getBaseline()
          setBaselineNote(formatBaselineNote(baseline, t))
        } catch {
          // ignore
        }
      })
    }

    ws.onerror = () => {
      setPrimaryAlert(t('errors.liveConnectionFailed'))
      stopLive()
    }
  }

  async function handleWaterReminder() {
    setReminderBusy(true)
    try {
      await api.markWaterComplete()
      setPrimaryAlert(t('alerts.waterDone'))
      setActiveReminder(null)
      lastReminderRef.current = ''
    } catch (err) {
      setPrimaryAlert(t(describeApiError(err), apiErrorParams(err)))
    } finally {
      setReminderBusy(false)
    }
  }

  function handleBreakReminder() {
    setPrimaryAlert(t('alerts.breakAck'))
    setActiveReminder(null)
    lastReminderRef.current = ''
  }

  function handleDismissReminder() {
    setPrimaryAlert(t('alerts.reminderDismissed'))
    setActiveReminder(null)
    lastReminderRef.current = ''
  }

  useEffect(() => () => stopLive(), [])

  useEffect(() => {
    if (!isTauri()) return

    let unlistenPause: (() => void) | null = null
    let unlistenResume: (() => void) | null = null

    ;(async () => {
      try {
        const { listen } = await import('@tauri-apps/api/event')
        unlistenPause = await listen('tray-monitoring-pause', () => {
          setPrimaryAlert(t('alerts.monitoringPausedTray'))
          stopLive(true)
          setAppSettings((prev) => ({ ...(prev ?? {}), monitoringPaused: true }))
          setSetupItems((prev) =>
            prev.map((item) =>
              item === t('setup.readyMonitoring') ? t('setup.monitoringPaused') : item,
            ),
          )
        })
        unlistenResume = await listen('tray-monitoring-resume', () => {
          setPrimaryAlert(t('alerts.monitoringResumedTray'))
          setAppSettings((prev) => ({ ...(prev ?? {}), monitoringPaused: false }))
          setSetupItems((prev) =>
            prev.map((item) =>
              item === t('setup.monitoringPaused') ? t('setup.readyMonitoring') : item,
            ),
          )
        })
      } catch {
        // ignore if event API unavailable
      }
    })()

    return () => {
      unlistenPause?.()
      unlistenResume?.()
    }
  }, [stopLive, t])

  useEffect(() => {
    if (!reminders.length) {
      setActiveReminder(null)
      return
    }
    // Update the in-app action bar with the first reminder
    const detail = reminderDetails[0] ?? { kind: 'wellness', message: reminders[0]! }
    setActiveReminder(detail)

    // Show stretch guide modal if a break reminder includes stretch_guide flag
    if (reminderDetails.some((d) => d.stretch_guide)) {
      setShowStretchGuide(true)
    }

    if (userProfile && !userProfile.notifications_enabled) return

    // Fire a native OS notification for every overdue reminder kind.
    // This fires even when the window is minimized — Tauri shows these on top of any app.
    const now = Date.now()
    const cooldownMap = lastNotifPerKindRef.current
    for (const { kind, message } of reminderDetails) {
      const lastFired = cooldownMap.get(kind) ?? 0
      const cooldown = HEALTH_NOTIFICATION_COOLDOWN_MS[kind] ?? 5 * 60_000
      if (now - lastFired >= cooldown) {
        cooldownMap.set(kind, now)
        showHealthAlert(kind, message).catch(() => {})
      }
    }
  }, [reminders, reminderDetails, userProfile])

  // Auto-reconnect: if the window was hidden and the WebSocket dropped,
  // restart live monitoring when the window becomes visible again.
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && wantLiveRef.current && !wsClient) {
        toggleLive().catch(() => {})
      }
    }
    document.addEventListener('visibilitychange', handleVisibility)
    return () => document.removeEventListener('visibilitychange', handleVisibility)
  }, [wsClient])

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
          <p className="eyebrow">{t('app.name')}</p>
          <h2>{t('app.loadingProfile')}</h2>
          <p className="onboarding-lead">{t('app.connectingService')}</p>
        </div>
      </div>
    )
  }

  const yesNo = (value: boolean) => (value ? t('activity.yes') : t('activity.no'))

  return (
    <div className="app-shell">
      <AlertNotification alert={currentAlert} onDismiss={() => setCurrentAlert(null)} />
      {showStretchGuide && (
        <StretchGuideModal t={t} onClose={() => setShowStretchGuide(false)} />
      )}
      <a href="#main-content" className="skip-link">
        {t('common.skip')}
      </a>
      <aside className="side-rail">
        <div>
          <div className="rail-header">
            <div className="brand-mark">HG</div>
            <button
              className="theme-toggle"
              onClick={() => setTheme(th => th === 'dark' ? 'light' : 'dark')}
              title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {theme === 'dark' ? '☀' : '🌙'}
            </button>
          </div>
          <p className="eyebrow">{t('app.name')}</p>
          <h1>
            {userProfile?.name
              ? t('app.hello', { name: userProfile.name.split(' ')[0] })
              : t('app.brandSubtitle')}
          </h1>
          <p className="intro">{t('app.intro')}</p>
        </div>

        <div className="side-panel">
          <h2>{t('side.setupStatus')}</h2>
          <ul className="check-list">
            {setupItems.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          {baselineNote ? <p style={{ fontSize: 12, color: '#94a3b8', marginTop: 8 }}>{baselineNote}</p> : null}
        </div>

        <div className="side-panel">
          <h2>{t('activity.title')}</h2>
          <ul className="check-list">
            <li>{t('activity.screenToday', { duration: formatDuration(activityState.screenSeconds) })}</li>
            <li>{t('activity.activeTime', { duration: formatDuration(activityState.activeSeconds) })}</li>
            <li>{t('activity.idleTime', { duration: formatDuration(activityState.idleSeconds) })}</li>
            <li>{t('activity.interactions', { count: activityState.interactionCount })}</li>
            <li>{t('activity.appVisible', { yes: yesNo(activityState.visible) })}</li>
          </ul>
        </div>

        <div className="side-panel side-panel--accent">
          <h2>{t('side.todayAlert')}</h2>
          <p id="primary-alert" role="status" aria-live="polite">
            {primaryAlert}
          </p>
          {weeklySummary ? <p style={{ fontSize: 12, marginTop: 8, opacity: 0.85 }}>{weeklySummary}</p> : null}
          {monthlySummary ? <p style={{ fontSize: 12, marginTop: 8, opacity: 0.85 }}>{monthlySummary}</p> : null}
          {burnoutSummary ? <p style={{ fontSize: 12, marginTop: 8, opacity: 0.85 }}>{burnoutSummary}</p> : null}
        </div>
      </aside>

      <main id="main-content" className="dashboard" tabIndex={-1}>
        <header className="hero-banner">
          <div className="hero-banner__main">
            <p className="eyebrow">{t('hero.eyebrow')}</p>
            <h2>{t('hero.title')}</h2>
            <p>{t('hero.body')}</p>
            {userProfile ? (
              <div className="health-focus" aria-label={t('healthFocus.label')}>
                {userProfile.health_focus.length ? (
                  userProfile.health_focus.map((focus) => (
                    <span key={focus} className="health-focus__chip">
                      {t(healthFocusI18nKey(focus))}
                    </span>
                  ))
                ) : (
                  <span className="health-focus__chip health-focus__chip--general">
                    {t('app.focusGeneral')}
                  </span>
                )}
              </div>
            ) : null}
            {modelsStatus && !modelsStatus.ready ? (
              <div className="models-banner" role="status" aria-live="polite">
                <p className="models-banner__title">
                  {modelsStatus.status === 'error'
                    ? t('models.errorTitle')
                    : t('models.downloadingTitle')}
                </p>
                <p className="models-banner__body">
                  {modelsStatus.status === 'error'
                    ? modelsStatus.error || t('models.errorBody')
                    : t('models.downloadingBody', {
                        file: modelsStatus.current_file || t('models.defaultFile'),
                        percent: modelsStatus.percent,
                      })}
                </p>
                <div
                  className="models-banner__bar"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={modelsStatus.percent}
                  aria-label={t('models.progressLabel')}
                >
                  <span
                    className="models-banner__fill"
                    style={{ width: `${Math.max(4, modelsStatus.percent)}%` }}
                  />
                </div>
              </div>
            ) : null}
            <FaceSketch
              sketch={faceSketch}
              live={liveEnabled}
              cameraOk={liveMetrics?.camera_ok !== false}
            />
          </div>
          <div className="hero-score" aria-labelledby="wellness-score-label">
            <div className="hero-score__header">
              <span id="wellness-score-label" className="hero-score__title">{t('hero.wellnessScore')}</span>
            </div>
            
            {(() => {
              const percent = Math.min(Math.max(parseFloat(String(summaryCards[0]?.value ?? 0)) || 0, 0), 100)
              const radius = 42
              const circumference = 2 * Math.PI * radius
              const offset = (circumference * (100 - percent)) / 100
              const circStr = circumference.toFixed(2)
              const offsetStr = offset.toFixed(2)
              return (
                <div className="hero-score__metric">
                  <svg className="hero-score__progress" viewBox="0 0 100 100" aria-hidden>
                    <defs>
                      <linearGradient id="progress-grad-wellness" x1="0%" y1="0%" x2="100%" y2="100%">
                        <stop offset="0%"   stopColor="#6366f1" stopOpacity="1" />
                        <stop offset="45%"  stopColor="#2563eb" stopOpacity="1" />
                        <stop offset="100%" stopColor="#06b6d4" stopOpacity="1" />
                      </linearGradient>
                    </defs>
                    <circle cx="50" cy="50" r={radius} className="hero-score__progress-bg" />
                    <circle
                      cx="50"
                      cy="50"
                      r={radius}
                      className="hero-score__progress-fg"
                      style={{
                        strokeDasharray: circStr,
                        strokeDashoffset: offsetStr,
                      }}
                      stroke="url(#progress-grad-wellness)"
                    />
                  </svg>
                  <div className="hero-score__value">
                    <strong aria-live="polite">{Math.round(percent)}</strong>
                    <span className="hero-score__unit">%</span>
                  </div>
                </div>
              )
            })()}
            
            <div className="hero-score__info">
              <p className="hero-score__note">{liveMetrics?.notes ? String(liveMetrics.notes) : t('hero.fromBaseline')}</p>
            </div>
            
            <div className="hero-score__actions" role="group" aria-label={t('hero.startLive')}>
              <button
                type="button"
                className="btn-primary hero-score__primary"
                onClick={() => toggleLive()}
                disabled={!consentGiven && !liveEnabled}
                aria-pressed={liveEnabled}
              >
                {liveEnabled ? t('hero.stopLive') : t('hero.startLive')}
              </button>
              
              <div className="hero-score__toolbar">
                <button type="button" className="btn-icon" onClick={doAnalyzeSample} title={t('hero.saveSample')}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
                    <polyline points="17 21 17 13 7 13 7 21" />
                    <polyline points="7 3 7 8 15 8" />
                  </svg>
                </button>
                <button type="button" className="btn-icon" onClick={() => setPrefsOpen(true)} title={t('hero.preferences')}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <circle cx="12" cy="12" r="3" />
                    <path d="M12 1v6m0 6v6M4.22 4.22l4.24 4.24m2.12 2.12l4.24 4.24M1 12h6m6 0h6m-16.78 7.78l4.24-4.24m2.12-2.12l4.24-4.24" />
                  </svg>
                </button>
                <button type="button" className="btn-icon" onClick={() => setSettingsOpen(true)} title={t('hero.settings')}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <circle cx="12" cy="12" r="3" />
                    <path d="M12 1v6m0 6v6M4.22 4.22l4.24 4.24m2.12 2.12l4.24 4.24M1 12h6m6 0h6m-16.78 7.78l4.24-4.24m2.12-2.12l4.24-4.24" />
                  </svg>
                </button>
              </div>
            </div>
            
            <label className="hero-score__consent">
              <input
                type="checkbox"
                checked={consentGiven}
                onChange={(e) => {
                  if (!e.target.checked && liveEnabled) {
                    if (!window.confirm(t('hero.consentDisableConfirm'))) {
                      e.preventDefault()
                      return
                    }
                  }
                  setConsentGiven(e.target.checked)
                }}
              />
              <span>{t('hero.consent')}</span>
            </label>
            
            {cameraStatus && !cameraStatus.available && !(appSettings?.simulateByDefault) ? (
              <p className="hero-score__warning">
                {cameraStatus.message} {cameraStatus.hint}
              </p>
            ) : null}
            
            <div className="hero-score__live-controls">
              {liveMetrics ? (
                <div className="live-metrics" aria-live="polite">
                  {t('hero.liveMetrics', {
                    blink: String(liveMetrics.blink_rate),
                    eye: String(liveMetrics.eye_closure_ratio),
                    yawns: String(liveMetrics.yawn_count ?? 0),
                    movement:
                      typeof liveMetrics.movement_score === 'number'
                        ? t('hero.movementSuffix', { score: String(liveMetrics.movement_score) })
                        : '',
                    eyeHealth:
                      typeof liveMetrics.eye_health_score === 'number'
                        ? t('hero.eyeHealthSuffix', { score: String(liveMetrics.eye_health_score) })
                        : '',
                    noCamera: liveMetrics.camera_ok === false ? t('hero.noCameraSuffix') : '',
                  })}
                </div>
              ) : null}
              {liveUsedSettings ? (
                <div className="live-settings-summary" aria-label={t('hero.activeLiveSettings')}>
                  <div className="live-settings-summary__title">{t('hero.activeLiveSettings')}</div>
                  <div>{t('hero.sampleInterval', { value: String(liveUsedSettings.sampleInterval ?? 'default') })}</div>
                  <div>{t('hero.streamFrames', { yes: yesNo(Boolean(liveUsedSettings.frames)) })}</div>
                  <div>{t('hero.simulated', { yes: yesNo(Boolean(liveUsedSettings.simulate)) })}</div>
                </div>
              ) : null}
              {liveFrameSrc ? (
                <div className="live-preview">
                  <img src={liveFrameSrc} alt={t('common.livePreview')} className="live-preview__img" />
                </div>
              ) : null}
            </div>
          </div>
        </header>

        <TabNav activeTab={activeTab} onChange={setActiveTab} />

        <ReminderActionBar
          reminder={activeReminder}
          busy={reminderBusy}
          onWater={handleWaterReminder}
          onBreak={handleBreakReminder}
          onDismiss={handleDismissReminder}
        />

        {activeTab === 'dashboard' ? (
          <div {...tabPanelProps('dashboard', activeTab)}>
        <AutoBrightnessWidget
          ambientBrightness={ambientBrightness}
          recommendedBrightness={recommendedBrightness}
          enabled={autoBrightnessEnabled}
          onToggle={setAutoBrightnessEnabled}
          lastSetBrightness={lastSetBrightness}
          onForceApply={() => {
            lastBrightnessSetRef.current = Date.now()
            if (recommendedBrightness !== null) {
              lastBrightnessLevelRef.current = recommendedBrightness
              setLastSetBrightness(recommendedBrightness)
            }
          }}
          recommendedWarmth={recommendedWarmth}
          warmthEnabled={autoWarmthEnabled}
          onWarmthToggle={setAutoWarmthEnabled}
          lastSetWarmth={lastSetWarmth}
        />
        <MovementVisionPanel
          live={liveEnabled}
          movement={(liveMetrics?.movement as MovementMetrics | undefined) ?? null}
          vision={(liveMetrics?.vision as VisionMetrics | undefined) ?? null}
          calibrationGuideActive={visionGuideActive}
          onDismissCalibrationGuide={() => setVisionGuideActive(false)}
          onCalibrate={async () => {
            setVisionGuideActive(true)
            try {
              await api.calibrateVision()
              setPrimaryAlert(t('visionCal.step2'))
            } catch (err) {
              setPrimaryAlert(t(describeApiError(err), apiErrorParams(err)))
            }
          }}
        />

        <ErgonomicPanel
          data={(liveMetrics?.ergonomic as ErgonomicMetrics | undefined) ?? null}
          onRecalibrate={() => api.calibrateErgonomics().catch(console.error)}
        />

        <section className="metrics-grid" aria-label={t('metrics.summaryLabel')}>
          {summaryCards.map((card) => (
            <MetricCard key={card.label} {...card} />
          ))}
        </section>

        <section className="content-grid">
          <article className="panel panel--wide">
            <div className="panel__header">
              <div>
                <p className="eyebrow">{t('charts.weeklyEyebrow')}</p>
                <h3>{t('charts.weeklyTitle')}</h3>
              </div>
              <span className="pill">{t('charts.weeklySource')}</span>
            </div>
            {!trendData.length ? (
              <p className="empty-state">{t('charts.emptyTrend')}</p>
            ) : null}
            <div
              className="chart-wrap chart-wrap--large"
              role="img"
              aria-label={t('charts.weeklyTrends')}
            >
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
                <p className="eyebrow">{t('charts.focusEyebrow')}</p>
                <h3>{t('charts.focusTitle')}</h3>
              </div>
            </div>
            <div
              className="chart-wrap chart-wrap--compact"
              role="img"
              aria-label={t('charts.focusChart')}
            >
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
                <p className="eyebrow">{t('reminders.eyebrow')}</p>
                <h3>{t('reminders.title')}</h3>
              </div>
            </div>
            <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">
              {reminders[0] ?? t('reminders.empty')}
            </p>
            <ul className="reminder-list" aria-label={t('reminders.title')} aria-live="polite">
              {reminders.length ? (
                reminders.map((item) => <li key={item}>{item}</li>)
              ) : (
                <li>{t('reminders.empty')}</li>
              )}
            </ul>
          </article>
        </section>
          </div>
        ) : null}

        {activeTab === 'screen' ? (
          <div {...tabPanelProps('screen', activeTab)}>
          <ScreenTimePanel
            screenSeconds={activityState.screenSeconds}
            activeSeconds={activityState.activeSeconds}
            idleSeconds={activityState.idleSeconds}
            interactionCount={activityState.interactionCount}
          />
          </div>
        ) : null}
        {activeTab === 'timeline' ? (
          <div {...tabPanelProps('timeline', activeTab)}>
            <TimelinePanel />
          </div>
        ) : null}
        {activeTab === 'reports' ? (
          <div {...tabPanelProps('reports', activeTab)}>
            <ReportsPanel />
          </div>
        ) : null}
        {activeTab === 'twin' ? (
          <div {...tabPanelProps('twin', activeTab)}>
            <WellnessTwinPanel />
          </div>
        ) : null}
        {activeTab === 'wellness' ? (
          <div {...tabPanelProps('wellness', activeTab)} style={{ padding: '0 4px' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))', gap: 16 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <SleepLogPanel t={t} />
                <EnergyLogPanel t={t} />
                <HabitStreaksPanel t={t} />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <PomodoroTimer t={t} />
                <FocusHoursChart t={t} />
                <AmbientLightChart t={t} />
              </div>
            </div>
          </div>
        ) : null}
      </main>
      <Preferences
        open={prefsOpen}
        onClose={() => setPrefsOpen(false)}
        consentGiven={consentGiven}
        setConsentGiven={setConsentGiven}
        profile={userProfile}
        onProfileSaved={applyProfile}
        onCaptureSaved={(prefs) => setAppSettings((prev) => ({ ...(prev ?? {}), ...prefs }))}
      />
      <footer className="legal-footer">{t('app.legalFooter')}</footer>
      <Settings
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onEditProfile={() => {
          setSettingsOpen(false)
          setEditProfileOpen(true)
        }}
        onDataCleared={() => {
          setTrendData([])
          setSummaryCards(cardsFromSnapshot(null, t))
          setReminders([])
          setReminderDetails([])
          setActiveReminder(null)
          refreshHistory()
        }}
        onSaved={(settings) =>
          setAppSettings((prev) => ({ ...(prev ?? {}), monitoringPaused: settings.monitoringPaused }))
        }
        onAccountDeleted={() => {
          setUserProfile(null)
          setTrendData([])
          setSummaryCards(cardsFromSnapshot(null, t))
          setReminders([])
          setReminderDetails([])
          setActiveReminder(null)
          setShowOnboarding(true)
        }}
      />
    </div>
  )
}

export default App
