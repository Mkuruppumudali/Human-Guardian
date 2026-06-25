import { useTranslation } from '../i18n'
import { isBreakReminder, isWaterReminder } from '../lib/apiErrors'
import type { ActiveReminder } from '../lib/notifications'

type Props = {
  reminder: ActiveReminder | null
  busy?: boolean
  onWater: () => void
  onBreak: () => void
  onDismiss: () => void
}

export default function ReminderActionBar({ reminder, busy, onWater, onBreak, onDismiss }: Props) {
  const { t } = useTranslation()
  if (!reminder) return null

  const showWater = isWaterReminder(reminder.kind, reminder.message)
  const showBreak = isBreakReminder(reminder.kind, reminder.message)

  return (
    <aside className="reminder-action-bar" role="region" aria-label={t('reminders.actionBarLabel')}>
      <p className="reminder-action-bar__message" role="status" aria-live="assertive">
        {reminder.message}
      </p>
      <div className="reminder-action-bar__actions">
        {showWater ? (
          <button type="button" className="btn-primary" disabled={busy} onClick={onWater}>
            {t('reminders.markWater')}
          </button>
        ) : null}
        {showBreak ? (
          <button type="button" className="btn-secondary" disabled={busy} onClick={onBreak}>
            {t('reminders.takingBreak')}
          </button>
        ) : null}
        <button type="button" className="btn-ghost" disabled={busy} onClick={onDismiss}>
          {t('reminders.dismiss')}
        </button>
      </div>
    </aside>
  )
}
