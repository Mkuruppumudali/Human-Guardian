import { useCallback, useEffect, useState } from 'react'
import { en, type TranslationDict } from './en'
import { es } from './es'

export type Locale = 'en' | 'es'

const locales: Record<Locale, TranslationDict> = { en, es }

const STORAGE_KEY = 'hg_locale'

type Leaf = string | { [key: string]: Leaf }

function getNested(obj: Leaf, path: string): string | undefined {
  const parts = path.split('.')
  let cur: Leaf = obj
  for (const part of parts) {
    if (typeof cur !== 'object' || cur === null || !(part in cur)) return undefined
    cur = cur[part]
  }
  return typeof cur === 'string' ? cur : undefined
}

function interpolate(template: string, params?: Record<string, string | number>) {
  if (!params) return template
  return template.replace(/\{(\w+)\}/g, (_, key: string) =>
    params[key] !== undefined ? String(params[key]) : `{${key}}`,
  )
}

let currentLocale: Locale = 'en'
const listeners = new Set<() => void>()

function readStoredLocale(): Locale {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw === 'es' || raw === 'en') return raw
  } catch {
    // ignore
  }
  return 'en'
}

currentLocale = readStoredLocale()

export function getLocale(): Locale {
  return currentLocale
}

export function setLocale(locale: Locale) {
  if (locale === currentLocale) return
  currentLocale = locale
  try {
    localStorage.setItem(STORAGE_KEY, locale)
  } catch {
    // ignore
  }
  listeners.forEach((fn) => fn())
}

export function t(path: string, params?: Record<string, string | number>): string {
  const dict = locales[currentLocale]
  const value = getNested(dict, path) ?? getNested(en, path)
  return value ? interpolate(value, params) : path
}

export function useTranslation() {
  const [, tick] = useState(0)
  useEffect(() => {
    const bump = () => tick((n) => n + 1)
    listeners.add(bump)
    return () => {
      listeners.delete(bump)
    }
  }, [])
  const translate = useCallback((path: string, params?: Record<string, string | number>) => t(path, params), [])
  return { t: translate, locale: currentLocale, setLocale }
}

export const LOCALE_OPTIONS: { value: Locale; label: string }[] = [
  { value: 'en', label: 'English' },
  { value: 'es', label: 'Español' },
]
