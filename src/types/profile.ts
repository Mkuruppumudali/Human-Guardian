export type Gender =
  | 'prefer_not_to_say'
  | 'female'
  | 'male'
  | 'non_binary'
  | 'other'

export type Occupation =
  | 'student'
  | 'office_worker'
  | 'software_engineer'
  | 'designer'
  | 'video_editor'
  | 'call_center'
  | 'remote_worker'
  | 'freelancer'
  | 'gamer'
  | 'content_creator'
  | 'other'

export type WorkType = 'full_time' | 'part_time' | 'freelance' | 'student_hours'

export type ReminderLevel = 'light' | 'normal' | 'frequent'

export type HealthFocus =
  | 'eye_strain'
  | 'posture'
  | 'fatigue'
  | 'stress'
  | 'burnout'
  | 'hydration'

export type UserProfile = {
  name: string
  age: number | null
  gender: Gender
  occupation: Occupation
  work_type: WorkType
  wake_time: string
  work_start: string
  work_end: string
  typical_screen_hours: number
  water_reminder: ReminderLevel
  break_reminder: ReminderLevel
  health_focus: HealthFocus[]
  webcam_consent: boolean
  notifications_enabled: boolean
  onboarding_completed: boolean
  updated_at?: string
}

export const EMPTY_PROFILE: UserProfile = {
  name: '',
  age: null,
  gender: 'prefer_not_to_say',
  occupation: 'office_worker',
  work_type: 'full_time',
  wake_time: '07:00',
  work_start: '09:00',
  work_end: '17:00',
  typical_screen_hours: 8,
  water_reminder: 'normal',
  break_reminder: 'normal',
  health_focus: [],
  webcam_consent: false,
  notifications_enabled: true,
  onboarding_completed: false,
}

export const GENDER_OPTIONS: { value: Gender; label: string }[] = [
  { value: 'prefer_not_to_say', label: 'Prefer not to say' },
  { value: 'female', label: 'Female' },
  { value: 'male', label: 'Male' },
  { value: 'non_binary', label: 'Non-binary' },
  { value: 'other', label: 'Other' },
]

export const OCCUPATION_OPTIONS: { value: Occupation; label: string }[] = [
  { value: 'student', label: 'Student' },
  { value: 'office_worker', label: 'Office employee' },
  { value: 'software_engineer', label: 'Software engineer' },
  { value: 'designer', label: 'Designer' },
  { value: 'video_editor', label: 'Video editor' },
  { value: 'call_center', label: 'Call center worker' },
  { value: 'remote_worker', label: 'Remote worker' },
  { value: 'freelancer', label: 'Freelancer' },
  { value: 'gamer', label: 'Gamer' },
  { value: 'content_creator', label: 'Content creator' },
  { value: 'other', label: 'Other' },
]

export const WORK_TYPE_OPTIONS: { value: WorkType; label: string }[] = [
  { value: 'full_time', label: 'Full-time' },
  { value: 'part_time', label: 'Part-time' },
  { value: 'freelance', label: 'Freelance' },
  { value: 'student_hours', label: 'Student schedule' },
]

export const REMINDER_OPTIONS: { value: ReminderLevel; label: string }[] = [
  { value: 'light', label: 'Light (fewer reminders)' },
  { value: 'normal', label: 'Normal' },
  { value: 'frequent', label: 'Frequent (more check-ins)' },
]

export const HEALTH_FOCUS_OPTIONS: { value: HealthFocus; label: string }[] = [
  { value: 'eye_strain', label: 'Eye strain' },
  { value: 'posture', label: 'Posture & neck pain' },
  { value: 'fatigue', label: 'Fatigue & sleepiness' },
  { value: 'stress', label: 'Stress' },
  { value: 'burnout', label: 'Burnout prevention' },
  { value: 'hydration', label: 'Hydration' },
]

export function loadProfileFromStorage(): UserProfile | null {
  try {
    const raw = window.localStorage.getItem('hg_profile')
    if (!raw) return null
    return { ...EMPTY_PROFILE, ...JSON.parse(raw) } as UserProfile
  } catch {
    return null
  }
}

export function saveProfileToStorage(profile: UserProfile) {
  window.localStorage.setItem('hg_profile', JSON.stringify(profile))
}
