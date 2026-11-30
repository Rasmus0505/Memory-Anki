import { onAppEvent } from '@/shared/events/appEvents'
import {
  CLIENT_PREFERENCES_UPDATED_EVENT,
  getClientPreferenceCacheStatus,
  saveClientPreference,
} from '@/shared/preferences/clientPreferences'
import { themeColorFor } from './themePacks'

export type ThemePreference = 'light' | 'dark' | 'system'

export const THEME_STORAGE_KEY = 'memory-anki-theme'
export const THEME_UPDATED_EVENT = 'memory-anki-theme-updated'

export const LIGHT_THEME_COLOR = '#f8f9fb'
export const DARK_THEME_COLOR = '#101114'

let themePreferenceBridgeRegistered = false

export function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'light' || value === 'dark' || value === 'system'
}

export function getStoredThemePreference(): ThemePreference {
  const cached = getClientPreferenceCacheStatus('theme_preference', isThemePreference)
  if (cached.value) return cached.value
  if (typeof window === 'undefined') return 'system'
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY)
    return isThemePreference(raw) ? raw : 'system'
  } catch {
    return 'system'
  }
}

export function resolveTheme(preference: ThemePreference): 'light' | 'dark' {
  if (preference !== 'system') return preference
  if (typeof window === 'undefined') return 'light'
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

function updateThemeColorMeta(theme: 'light' | 'dark') {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
  if (meta) {
    meta.content = themeColorFor(theme)
  }
}

export function applyThemePreference(preference: ThemePreference) {
  if (typeof document === 'undefined') return
  const theme = resolveTheme(preference)
  document.documentElement.classList.toggle('dark', theme === 'dark')
  document.documentElement.style.colorScheme = theme
  updateThemeColorMeta(theme)
}

function applyMirroredThemePreference(preference: ThemePreference) {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, preference)
  } catch {
    // localStorage 不可用时仅应用到当前会话
  }
  applyThemePreference(preference)
  window.dispatchEvent(new CustomEvent(THEME_UPDATED_EVENT, { detail: preference }))
}

export function setThemePreference(preference: ThemePreference) {
  applyMirroredThemePreference(preference)
  void saveClientPreference('theme_preference', preference)
}

export function hydrateThemePreferenceFromBackend(preference: ThemePreference) {
  applyMirroredThemePreference(preference)
}

export function initializeTheme() {
  if (typeof window === 'undefined') return
  applyThemePreference(getStoredThemePreference())
  if (!themePreferenceBridgeRegistered) {
    themePreferenceBridgeRegistered = true
    onAppEvent(CLIENT_PREFERENCES_UPDATED_EVENT, (detail) => {
      if (!detail || typeof detail !== 'object' || !Object.prototype.hasOwnProperty.call(detail, 'theme_preference')) {
        return
      }
      const next = (detail as { theme_preference?: unknown }).theme_preference
      if (isThemePreference(next)) {
        applyMirroredThemePreference(next)
      }
    })
  }
  const media = window.matchMedia('(prefers-color-scheme: dark)')
  media.addEventListener('change', () => {
    if (getStoredThemePreference() === 'system') {
      applyThemePreference('system')
    }
  })
}
