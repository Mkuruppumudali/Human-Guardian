import { useCallback, useRef } from 'react'
import { useTranslation } from '../i18n'

export type AppTab = 'dashboard' | 'screen' | 'timeline' | 'reports' | 'twin' | 'wellness'

const TAB_IDS: AppTab[] = ['dashboard', 'screen', 'timeline', 'reports', 'twin', 'wellness']

const TAB_I18N: Record<AppTab, string> = {
  dashboard: 'nav.dashboard',
  screen: 'nav.screen',
  timeline: 'nav.timeline',
  reports: 'nav.reports',
  twin: 'nav.twin',
  wellness: 'nav.wellness',
}

type Props = {
  activeTab: AppTab
  onChange: (tab: AppTab) => void
}

export default function TabNav({ activeTab, onChange }: Props) {
  const { t } = useTranslation()
  const tabRefs = useRef<Partial<Record<AppTab, HTMLButtonElement | null>>>({})

  const focusTab = useCallback((tab: AppTab) => {
    tabRefs.current[tab]?.focus()
  }, [])

  const moveFocus = useCallback(
    (direction: 1 | -1) => {
      const idx = TAB_IDS.indexOf(activeTab)
      const next = TAB_IDS[(idx + direction + TAB_IDS.length) % TAB_IDS.length]
      onChange(next)
      requestAnimationFrame(() => focusTab(next))
    },
    [activeTab, focusTab, onChange],
  )

  return (
    <nav className="app-nav" role="tablist" aria-label={t('nav.label')}>
      {TAB_IDS.map((id) => {
        const selected = activeTab === id
        return (
          <button
            key={id}
            ref={(el) => {
              tabRefs.current[id] = el
            }}
            type="button"
            role="tab"
            id={`tab-${id}`}
            aria-selected={selected}
            aria-controls={`panel-${id}`}
            tabIndex={selected ? 0 : -1}
            className={`app-nav__btn${selected ? ' app-nav__btn--active' : ''}`}
            onClick={() => onChange(id)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight') {
                e.preventDefault()
                moveFocus(1)
              } else if (e.key === 'ArrowLeft') {
                e.preventDefault()
                moveFocus(-1)
              } else if (e.key === 'Home') {
                e.preventDefault()
                onChange(TAB_IDS[0])
                requestAnimationFrame(() => focusTab(TAB_IDS[0]))
              } else if (e.key === 'End') {
                e.preventDefault()
                const last = TAB_IDS[TAB_IDS.length - 1]
                onChange(last)
                requestAnimationFrame(() => focusTab(last))
              }
            }}
          >
            {t(TAB_I18N[id])}
          </button>
        )
      })}
    </nav>
  )
}

export function tabPanelProps(tab: AppTab, activeTab: AppTab) {
  const hidden = activeTab !== tab
  return {
    id: `panel-${tab}`,
    role: 'tabpanel' as const,
    'aria-labelledby': `tab-${tab}`,
    hidden,
    tabIndex: hidden ? (-1 as const) : (0 as const),
  }
}
