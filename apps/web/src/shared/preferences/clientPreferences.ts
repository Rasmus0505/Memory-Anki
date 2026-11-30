import type { ClientPreferences } from '@/shared/api/contracts'
import {
  getClientPreferencesApi,
  updateClientPreferencesApi,
} from '@/modules/settings/public'
import { APP_EVENT_NAMES, emitAppEvent } from '@/shared/events/appEvents'

export const CLIENT_PREFERENCES_UPDATED_EVENT = APP_EVENT_NAMES.clientPreferencesUpdated

type PreferenceKey = keyof ClientPreferences
type PreferenceValidator<T> = (value: unknown) => value is T
type PreferenceNormalizer<T> = PreferenceValidator<T> | ((value: unknown) => T)

const cache: Partial<ClientPreferences> = {}
const latestSaveVersion: Partial<Record<PreferenceKey, number>> = {}
const inFlightSaves: Partial<Record<PreferenceKey, number>> = {}
const locallyWrittenBeforeInitialization = new Set<PreferenceKey>()
let initialized = false
let initializationSucceeded = false
let initializePromise: Promise<boolean> | null = null
let refreshPromise: Promise<boolean> | null = null

function emitUpdate(patch?: Partial<ClientPreferences>) {
  emitAppEvent(CLIENT_PREFERENCES_UPDATED_EVENT, patch ?? { ...cache })
}

function arePreferenceValuesEqual(left: unknown, right: unknown) {
  if (Object.is(left, right)) return true
  try {
    return JSON.stringify(left) === JSON.stringify(right)
  } catch {
    return false
  }
}

export function getCachedClientPreference<T>(
  key: PreferenceKey,
  fallback: T,
  isValid: PreferenceValidator<T>,
): T {
  const cached = getClientPreferenceCacheStatus(key, isValid)
  return cached.value ?? fallback
}

export function hasLoadedClientPreferences() {
  return initialized && initializationSucceeded
}

export function getClientPreferenceCacheStatus<T>(
  key: PreferenceKey,
  isValid: PreferenceValidator<T>,
): { hasEntry: boolean; value: T | null } {
  const hasEntry = Object.prototype.hasOwnProperty.call(cache, key)
  const value = cache[key]
  return {
    hasEntry,
    value: isValid(value) ? value : null,
  }
}

export async function initializeClientPreferences() {
  if (initialized) return initializationSucceeded
  if (initializePromise) return initializePromise
  initializePromise = (async () => {
    try {
      const response = await getClientPreferencesApi()
      // A user can save a preference while the initial GET is still pending.
      // Do not let that older GET response roll the optimistic value back.
      Object.entries(response.items || {}).forEach(([rawKey, value]) => {
        const key = rawKey as PreferenceKey
        if (locallyWrittenBeforeInitialization.has(key)) return
        ;(cache as Record<PreferenceKey, ClientPreferences[PreferenceKey]>)[key] =
          value as ClientPreferences[PreferenceKey]
      })
      initialized = true
      initializationSucceeded = true
      emitUpdate()
      locallyWrittenBeforeInitialization.clear()
      return true
    } catch {
      initialized = true
      initializationSucceeded = false
      locallyWrittenBeforeInitialization.clear()
      return false
    } finally {
      initializePromise = null
    }
  })()
  return initializePromise
}

export function applyRemoteClientPreferences(items: Partial<ClientPreferences> | null | undefined) {
  if (!items || typeof items !== 'object') return false
  const changedPatch: Partial<ClientPreferences> = {}
  let changed = false
  Object.entries(items).forEach(([rawKey, value]) => {
    const key = rawKey as PreferenceKey
    if ((inFlightSaves[key] ?? 0) > 0) return
    if (arePreferenceValuesEqual(cache[key], value)) return
    ;(cache as Record<PreferenceKey, ClientPreferences[PreferenceKey]>)[key] =
      value as ClientPreferences[PreferenceKey]
    ;(changedPatch as Record<PreferenceKey, ClientPreferences[PreferenceKey]>)[key] =
      value as ClientPreferences[PreferenceKey]
    changed = true
  })
  initialized = true
  initializationSucceeded = true
  if (changed) {
    emitUpdate(changedPatch)
  }
  return changed
}

export async function refreshClientPreferences() {
  if (refreshPromise) return refreshPromise
  refreshPromise = (async () => {
    try {
      const response = await getClientPreferencesApi()
      applyRemoteClientPreferences(response.items || {})
      return true
    } catch {
      return false
    } finally {
      refreshPromise = null
    }
  })()
  return refreshPromise
}

export async function saveClientPreference<T>(key: PreferenceKey, value: T) {
  if (arePreferenceValuesEqual(cache[key], value)) {
    return {
      value: cache[key] as T,
      persisted: true,
    }
  }
  if (!initialized) locallyWrittenBeforeInitialization.add(key)
  const requestVersion = (latestSaveVersion[key] ?? 0) + 1
  latestSaveVersion[key] = requestVersion
  inFlightSaves[key] = (inFlightSaves[key] ?? 0) + 1
  // Indexed assignment through keyof needs a cast: TS wants intersection of all value types.
  ;(cache as Record<PreferenceKey, ClientPreferences[PreferenceKey]>)[key] =
    value as ClientPreferences[PreferenceKey]
  emitUpdate({ [key]: value } as Partial<ClientPreferences>)
  try {
    const response = await updateClientPreferencesApi({ [key]: value })
    if (latestSaveVersion[key] !== requestVersion) {
      return {
        value: cache[key] as T,
        persisted: true,
      }
    }
    const items = response.items || {}
    const changedPatch: Partial<ClientPreferences> = {}
    Object.entries(items).forEach(([rawKey, nextValue]) => {
      const itemKey = rawKey as PreferenceKey
      if (itemKey !== key && (inFlightSaves[itemKey] ?? 0) > 0) return
      if (!arePreferenceValuesEqual(cache[itemKey], nextValue)) {
        ;(changedPatch as Record<PreferenceKey, ClientPreferences[PreferenceKey]>)[itemKey] =
          nextValue as ClientPreferences[PreferenceKey]
      }
      ;(cache as Record<PreferenceKey, ClientPreferences[PreferenceKey]>)[itemKey] =
        nextValue as ClientPreferences[PreferenceKey]
    })
    if (Object.keys(changedPatch).length > 0) {
      emitUpdate(changedPatch)
    }
    return {
      value: cache[key] as T,
      persisted: true,
    }
  } catch {
    // Keep optimistic cache even if the network request fails.
    return {
      value: cache[key] as T,
      persisted: false,
    }
  } finally {
    inFlightSaves[key] = Math.max(0, (inFlightSaves[key] ?? 1) - 1)
  }
}

export async function setClientPreference<T>(key: PreferenceKey, value: T) {
  const result = await saveClientPreference(key, value)
  return result.value
}

export function resetClientPreferenceCacheForTest() {
  for (const key of Object.keys(cache) as PreferenceKey[]) {
    delete cache[key]
  }
  for (const key of Object.keys(latestSaveVersion) as PreferenceKey[]) {
    delete latestSaveVersion[key]
  }
  for (const key of Object.keys(inFlightSaves) as PreferenceKey[]) {
    delete inFlightSaves[key]
  }
  locallyWrittenBeforeInitialization.clear()
  initialized = false
  initializationSucceeded = false
  initializePromise = null
  refreshPromise = null
}

export async function migrateLocalPreferenceToBackend<T>(
  key: PreferenceKey,
  localStorageKey: string,
  fallback: T,
  normalizeValue: PreferenceNormalizer<T>,
) {
  if (typeof window === 'undefined') return fallback

  const loadedBackend = await initializeClientPreferences()
  if (!loadedBackend) {
    return readLocalPreference(localStorageKey, fallback, normalizeValue)
  }

  const normalizePreference = (value: unknown) => {
    const normalized = normalizeValue(value)
    if (typeof normalized === 'boolean') {
      return normalized ? (value as T) : null
    }
    return normalized
  }

  const hasExisting = Object.prototype.hasOwnProperty.call(cache, key) && cache[key] != null
  if (hasExisting) {
    const normalizedExisting = normalizePreference(cache[key])
    try {
      window.localStorage.removeItem(localStorageKey)
    } catch {
      // Ignore storage cleanup failures.
    }
    return normalizedExisting ?? fallback
  }

  const nextValue = readLocalPreference(localStorageKey, fallback, normalizeValue)

  const saved = await saveClientPreference<T>(key, nextValue)
  if (saved.persisted) {
    try {
      window.localStorage.removeItem(localStorageKey)
    } catch {
      // Ignore storage cleanup failures.
    }
  }
  return saved.value
}

function readLocalPreference<T>(
  localStorageKey: string,
  fallback: T,
  normalizeValue: PreferenceNormalizer<T>,
) {
  if (typeof window === 'undefined') return fallback

  const normalizePreference = (value: unknown) => {
    const normalized = normalizeValue(value)
    if (typeof normalized === 'boolean') {
      return normalized ? (value as T) : null
    }
    return normalized
  }

  try {
    const raw = window.localStorage.getItem(localStorageKey)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as unknown
    return normalizePreference(parsed) ?? fallback
  } catch {
    return fallback
  }
}
