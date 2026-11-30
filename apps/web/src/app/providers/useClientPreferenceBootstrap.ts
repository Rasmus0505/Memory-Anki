import { useEffect } from 'react'
import { toast } from '@/shared/feedback/toast'
import {
  DEFAULT_PALACE_LIST_VIEW_SETTINGS,
  DEFAULT_PALACE_SHELF_VIEW_SETTINGS,
  isPalaceListViewSettings,
  isPalaceShelfViewSettings,
  PALACE_LIST_VIEW_SETTINGS_KEY,
  PALACE_SHELF_VIEW_SETTINGS_KEY,
} from '@/modules/settings/public'
import {
  DEFAULT_FREESTYLE_FEED_CONFIG,
  FREESTYLE_FEED_CONFIG_STORAGE_KEY,
  FREESTYLE_FEED_CONFIG_UPDATED_EVENT,
  sanitizeFreestyleFeedConfig,
} from '@/modules/practice/public'
import {
  DEFAULT_ENGLISH_PRACTICE_SETTINGS,
  ENGLISH_PRACTICE_SETTINGS_STORAGE_KEY,
  ENGLISH_PRACTICE_SETTINGS_UPDATED_EVENT,
  sanitizeEnglishPracticeSettings,
} from '@/modules/settings/public'
import {
  DEFAULT_REVIEW_FEEDBACK_SETTINGS,
  REVIEW_FEEDBACK_SETTINGS_STORAGE_KEY,
  REVIEW_FEEDBACK_SETTINGS_UPDATED_EVENT,
  sanitizeReviewFeedbackSettings,
} from '@/shared/feedback/reviewFeedbackSettings'
import {
  DEFAULT_MEMORY_ANKI_SHORTCUTS,
  MEMORY_ANKI_SHORTCUTS_STORAGE_KEY,
  MEMORY_ANKI_SHORTCUTS_UPDATED_EVENT,
  sanitizeMemoryAnkiShortcutMap,
} from '@/modules/settings/public'
import {
  getClientPreferenceCacheStatus,
  initializeClientPreferences,
  migrateLocalPreferenceToBackend,
  saveClientPreference,
} from '@/shared/preferences/clientPreferences'
import {
  AI_REMEDIATION_PREFS_STORAGE_KEY,
  DEFAULT_AI_REMEDIATION_PREFS,
  sanitizeAiRemediationPrefs,
} from '@/shared/preferences/aiRemediationPrefs'
import {
  DEFAULT_MARK_COLOR_LABELS_SETTINGS,
  hydrateMarkColorLabelsFromBackend,
  MARK_COLOR_LABELS_STORAGE_KEY,
  sanitizeMarkColorLabelsSettings,
} from '@/shared/preferences/markColorLabels'
import {
  hydrateThemePreferenceFromBackend,
  isThemePreference,
  THEME_STORAGE_KEY,
} from '@/shared/theme/themePreference'
import { emitAppEvent } from '@/shared/events/appEvents'
import { migrateLegacyWindowLayouts } from '@/shared/preferences/windowLayoutMemory'

export function useClientPreferenceBootstrap() {
  useEffect(() => {
    void bootstrapClientPreferences()
  }, [])
}

export async function bootstrapClientPreferences() {
  await initializeClientPreferences()
  if (typeof window === 'undefined') return

  await migrateLegacyWindowLayouts()

  const migrations = [
    migrateAndNotify(
      'memory_anki_shortcuts',
      MEMORY_ANKI_SHORTCUTS_STORAGE_KEY,
      DEFAULT_MEMORY_ANKI_SHORTCUTS,
      sanitizeMemoryAnkiShortcutMap,
      MEMORY_ANKI_SHORTCUTS_UPDATED_EVENT,
    ),
    migrateAndNotify(
      'review_feedback_settings',
      REVIEW_FEEDBACK_SETTINGS_STORAGE_KEY,
      DEFAULT_REVIEW_FEEDBACK_SETTINGS,
      sanitizeReviewFeedbackSettings,
      REVIEW_FEEDBACK_SETTINGS_UPDATED_EVENT,
    ),
    migrateAndNotify(
      'english_practice_settings',
      ENGLISH_PRACTICE_SETTINGS_STORAGE_KEY,
      DEFAULT_ENGLISH_PRACTICE_SETTINGS,
      sanitizeEnglishPracticeSettings,
      ENGLISH_PRACTICE_SETTINGS_UPDATED_EVENT,
    ),
    migrateAndNotify(
      'palace_list_view_settings',
      PALACE_LIST_VIEW_SETTINGS_KEY,
      DEFAULT_PALACE_LIST_VIEW_SETTINGS,
      isPalaceListViewSettings,
    ),
    migrateAndNotify(
      'palace_shelf_view_settings',
      PALACE_SHELF_VIEW_SETTINGS_KEY,
      DEFAULT_PALACE_SHELF_VIEW_SETTINGS,
      isPalaceShelfViewSettings,
    ),
    migrateAndNotify(
      'freestyle_feed_config',
      FREESTYLE_FEED_CONFIG_STORAGE_KEY,
      DEFAULT_FREESTYLE_FEED_CONFIG,
      sanitizeFreestyleFeedConfig,
      FREESTYLE_FEED_CONFIG_UPDATED_EVENT,
    ),
    migrateLocalPreferenceToBackend(
      'mark_color_labels',
      MARK_COLOR_LABELS_STORAGE_KEY,
      DEFAULT_MARK_COLOR_LABELS_SETTINGS,
      sanitizeMarkColorLabelsSettings,
    ).then((value) => {
      // Keep a local mirror so canvas can read without depending on settings module graph.
      hydrateMarkColorLabelsFromBackend(value)
    }),
    migrateLocalPreferenceToBackend(
      'ai_remediation_prefs',
      AI_REMEDIATION_PREFS_STORAGE_KEY,
      DEFAULT_AI_REMEDIATION_PREFS,
      (value) => sanitizeAiRemediationPrefs(value as Partial<typeof DEFAULT_AI_REMEDIATION_PREFS>),
    ),
    syncThemePreferenceBootstrap(),
    syncLegacyBatchScopesBootstrap(),
  ]

  const hadLegacyLocalState =
    Boolean(window.localStorage.getItem(MEMORY_ANKI_SHORTCUTS_STORAGE_KEY)) ||
    Boolean(window.localStorage.getItem(REVIEW_FEEDBACK_SETTINGS_STORAGE_KEY)) ||
    Boolean(window.localStorage.getItem(ENGLISH_PRACTICE_SETTINGS_STORAGE_KEY)) ||
    Boolean(window.localStorage.getItem(PALACE_LIST_VIEW_SETTINGS_KEY)) ||
    Boolean(window.localStorage.getItem(PALACE_SHELF_VIEW_SETTINGS_KEY)) ||
    Boolean(window.localStorage.getItem(FREESTYLE_FEED_CONFIG_STORAGE_KEY))

  await Promise.all(migrations)

  const hasRemainingLegacyLocalState =
    Boolean(window.localStorage.getItem(MEMORY_ANKI_SHORTCUTS_STORAGE_KEY)) ||
    Boolean(window.localStorage.getItem(REVIEW_FEEDBACK_SETTINGS_STORAGE_KEY)) ||
    Boolean(window.localStorage.getItem(ENGLISH_PRACTICE_SETTINGS_STORAGE_KEY)) ||
    Boolean(window.localStorage.getItem(PALACE_LIST_VIEW_SETTINGS_KEY)) ||
    Boolean(window.localStorage.getItem(PALACE_SHELF_VIEW_SETTINGS_KEY)) ||
    Boolean(window.localStorage.getItem(FREESTYLE_FEED_CONFIG_STORAGE_KEY))

  if (hadLegacyLocalState && !hasRemainingLegacyLocalState) {
    toast.success('关键个人设置已迁移到后端保存，改代码和切版本时会更稳。')
  }
}

function syncThemePreferenceBootstrap() {
  const remote = getClientPreferenceCacheStatus('theme_preference', isThemePreference)
  if (remote.value) {
    hydrateThemePreferenceFromBackend(remote.value)
    return Promise.resolve(remote.value)
  }
  try {
    const localRaw = window.localStorage.getItem(THEME_STORAGE_KEY)
    if (isThemePreference(localRaw)) {
      return saveClientPreference('theme_preference', localRaw).then((res) => res.value)
    }
  } catch {
    // Ignore storage read failures.
  }
  return Promise.resolve(null)
}

function syncLegacyBatchScopesBootstrap() {
  const isMap = (value: unknown): value is Record<string, string[]> =>
    Boolean(value && typeof value === 'object' && !Array.isArray(value))
  const remote = getClientPreferenceCacheStatus('freestyle_quiz_batch_scope', isMap)
  if (remote.value) {
    return Promise.resolve(remote.value)
  }
  const prefix = 'memory-anki:freestyle-quiz-batch-scope:v1:'
  const legacyMap: Record<string, string[]> = {}
  try {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i)
      if (!key || !key.startsWith(prefix)) continue
      const roundId = key.slice(prefix.length)
      if (!roundId) continue
      const raw = window.localStorage.getItem(key)
      if (!raw) continue
      const parsed = JSON.parse(raw) as unknown
      if (!Array.isArray(parsed)) continue
      const clean = [...new Set(parsed.map(String).filter(Boolean))]
      if (clean.length > 0) {
        legacyMap[roundId] = clean
      }
    }
  } catch {
    return Promise.resolve(null)
  }
  const entries = Object.entries(legacyMap).slice(-20)
  if (entries.length === 0) return Promise.resolve(null)
  const trimmed = Object.fromEntries(entries)
  return saveClientPreference('freestyle_quiz_batch_scope', trimmed).then((res) => res.value)
}

function migrateAndNotify<T>(
  key: Parameters<typeof migrateLocalPreferenceToBackend<T>>[0],
  localStorageKey: string,
  fallback: T,
  normalizeValue: Parameters<typeof migrateLocalPreferenceToBackend<T>>[3],
  updatedEvent?: string,
) {
  return migrateLocalPreferenceToBackend(key, localStorageKey, fallback, normalizeValue).then((value) => {
    if (updatedEvent) {
      emitAppEvent(updatedEvent, value)
    }
    return value
  })
}
