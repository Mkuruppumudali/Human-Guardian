import { useEffect, useState } from 'react'
import styles from './AlertNotification.module.css'

export type AlertType = 'proximity' | 'app-switch' | 'reminder' | 'info'

export type AlertPayload = {
  type: AlertType
  title: string
  message: string
  icon?: string
  duration?: number // ms, 0 = persist until dismissed
  action?: {
    label: string
    callback: () => void
  }
}

type Props = {
  alert: AlertPayload | null
  onDismiss?: () => void
}

export function AlertNotification({ alert, onDismiss }: Props) {
  const [isVisible, setIsVisible] = useState(false)
  const [isExiting, setIsExiting] = useState(false)

  useEffect(() => {
    if (!alert) {
      setIsVisible(false)
      setIsExiting(false)
      return
    }

    setIsExiting(false)
    setIsVisible(true)

    const dismissTimeout = alert.duration
      ? setTimeout(() => {
          setIsExiting(true)
          setTimeout(() => {
            setIsVisible(false)
            onDismiss?.()
          }, 300)
        }, alert.duration)
      : null

    return () => {
      if (dismissTimeout) clearTimeout(dismissTimeout)
    }
  }, [alert, onDismiss])

  if (!isVisible || !alert) return null

  const getAlertColor = (type: AlertType) => {
    switch (type) {
      case 'proximity':
        return 'from-red-500 to-orange-500'
      case 'app-switch':
        return 'from-blue-500 to-cyan-500'
      case 'reminder':
        return 'from-amber-400 to-orange-400'
      case 'info':
        return 'from-emerald-500 to-teal-500'
      default:
        return 'from-slate-400 to-slate-500'
    }
  }

  const getIcon = (type: AlertType) => {
    switch (type) {
      case 'proximity':
        return '⚠️'
      case 'app-switch':
        return '👀'
      case 'reminder':
        return '⏰'
      case 'info':
        return 'ℹ️'
      default:
        return '•'
    }
  }

  const icon = alert.icon || getIcon(alert.type)
  const colorClass = getAlertColor(alert.type)

  return (
    <div
      className={`${styles.alert} ${isExiting ? styles.exit : styles.enter}`}
      style={
        {
          '--color-class': colorClass,
        } as React.CSSProperties & { '--color-class': string }
      }
    >
      {/* Animated gradient background */}
      <div className={`${styles.background} bg-gradient-to-r ${colorClass}`} />

      {/* Glow effect */}
      <div className={styles.glow} />

      {/* Content container */}
      <div className={styles.content}>
        <div className={styles.icon}>{icon}</div>

        <div className={styles.text}>
          <div className={styles.title}>{alert.title}</div>
          <div className={styles.message}>{alert.message}</div>
        </div>

        {alert.action && (
          <button
            className={styles.actionButton}
            onClick={() => {
              alert.action?.callback()
              setIsExiting(true)
              setTimeout(() => {
                setIsVisible(false)
                onDismiss?.()
              }, 300)
            }}
          >
            {alert.action.label}
          </button>
        )}

        <button
          className={styles.closeButton}
          onClick={() => {
            setIsExiting(true)
            setTimeout(() => {
              setIsVisible(false)
              onDismiss?.()
            }, 300)
          }}
          aria-label="Dismiss alert"
        >
          ✕
        </button>
      </div>

      {/* Progress bar for auto-dismiss */}
      {alert.duration && alert.duration > 0 && (
        <div
          className={styles.progressBar}
          style={{ animationDuration: `${alert.duration}ms` }}
        />
      )}

      {/* Particle effects */}
      <div className={styles.particles}>
        {[...Array(3)].map((_, i) => (
          <div
            key={i}
            className={styles.particle}
            style={{
              '--delay': `${i * 0.2}s`,
            } as React.CSSProperties & { '--delay': string }}
          />
        ))}
      </div>
    </div>
  )
}
