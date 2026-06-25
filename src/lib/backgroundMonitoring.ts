import { useEffect, useRef } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { listen, UnlistenFn } from '@tauri-apps/api/event'
import { showNotification } from './tauriBridge'

export type ProximityAlertHandler = (proximity: 'danger' | 'warning' | 'ok') => void
export type AppSwitchAlertHandler = (appTitle: string) => void

interface BackgroundMonitorConfig {
  onProximityChange?: ProximityAlertHandler
  onAppSwitch?: AppSwitchAlertHandler
  checkIntervalMs?: number
  proximityDangerThreshold?: number // 0-1, how close is too close
  proximityWarningThreshold?: number // 0-1
}

export function useBackgroundMonitoring(config: BackgroundMonitorConfig) {
  const unlistenersRef = useRef<UnlistenFn[]>([])
  const lastProximityRef = useRef<'danger' | 'warning' | 'ok' | null>(null)
  const lastAppRef = useRef<string>('')

  useEffect(() => {
    const setup = async () => {
      try {
        // Listen for proximity events from Rust backend
        const unlistenProximity = await listen<{
          proximity: 'danger' | 'warning' | 'ok'
          confidence: number
        }>('proximity-alert', (event) => {
          if (event.payload.proximity !== lastProximityRef.current) {
            lastProximityRef.current = event.payload.proximity
            config.onProximityChange?.(event.payload.proximity)
          }
        })

        // Listen for app switch events
        const unlistenAppSwitch = await listen<{
          appTitle: string
          timestamp: number
        }>('app-switch-alert', (event) => {
          if (event.payload.appTitle !== lastAppRef.current) {
            lastAppRef.current = event.payload.appTitle
            config.onAppSwitch?.(event.payload.appTitle)
          }
        })

        unlistenersRef.current = [unlistenProximity, unlistenAppSwitch]

        // Start background monitoring
        await invoke('start_background_monitoring')
      } catch (error) {
        console.warn('Background monitoring not available:', error)
      }
    }

    setup()

    return () => {
      unlistenersRef.current.forEach((unlisten) => unlisten())
      unlistenersRef.current = []
    }
  }, [config])

  const stopMonitoring = async () => {
    try {
      await invoke('stop_background_monitoring')
      unlistenersRef.current.forEach((unlisten) => unlisten())
      unlistenersRef.current = []
    } catch (error) {
      console.error('Error stopping background monitoring:', error)
    }
  }

  return { stopMonitoring }
}

// Helper hook to get face proximity from camera stream
export function useFaceProximity(
  sketch: { mesh: [number, number][] } | null,
  onProximityChange?: (proximity: 'danger' | 'warning' | 'ok') => void,
) {
  const lastStateRef = useRef<'danger' | 'warning' | 'ok'>('ok')
  const lastNotificationRef = useRef<number>(0)

  useEffect(() => {
    if (!sketch?.mesh || sketch.mesh.length === 0) {
      return
    }

    // Calculate face bounding box from mesh points
    let minX = Infinity,
      maxX = -Infinity,
      minY = Infinity,
      maxY = -Infinity

    for (const [x, y] of sketch.mesh) {
      minX = Math.min(minX, x)
      maxX = Math.max(maxX, x)
      minY = Math.min(minY, y)
      maxY = Math.max(maxY, y)
    }

    const faceWidth = maxX - minX
    const faceHeight = maxY - minY
    const faceArea = faceWidth * faceHeight

    // Normalize to 0-1 range (based on full canvas)
    // Larger face = closer to camera
    const normalizedSize = Math.min(faceArea * 2, 1)

    // Determine proximity level
    let proximity: 'danger' | 'warning' | 'ok' = 'ok'
    if (normalizedSize > 0.35) {
      proximity = 'danger' // Too close!
    } else if (normalizedSize > 0.2) {
      proximity = 'warning' // Getting close
    }

    if (proximity !== lastStateRef.current) {
      lastStateRef.current = proximity
      onProximityChange?.(proximity)

      // Show notification when dangerous
      if (proximity === 'danger') {
        const now = Date.now()
        if (now - lastNotificationRef.current > 30000) {
          lastNotificationRef.current = now
          showNotification(
            'proximity',
            'Too Close!',
            'Move back from the screen to maintain healthy distance and reduce eye strain.',
          ).catch(() => {})
        }
      }
    }
  }, [sketch, onProximityChange])

  return lastStateRef.current
}
