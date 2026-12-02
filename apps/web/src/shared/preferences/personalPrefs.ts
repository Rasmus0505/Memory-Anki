import {
  CLIENT_PREFERENCES_UPDATED_EVENT,
  getClientPreferenceCacheStatus,
  hasLoadedClientPreferences,
  saveClientPreference,
} from '@/shared/preferences/clientPreferences'
import { onAppEvent } from '@/shared/events/appEvents'

/**
 * Small personal settings that used to live only in one browser's localStorage
 * (so a new device / the phone started from factory defaults). They now live in
 * the database under one `personal_prefs` group, which travels with the data —
 * including between computers via the USB courier.
 *
 * localStorage stays as a boot cache: the value paints before the server
 * answers, and keeps working if the server is unreachable.
 *
 * Layout sizes (panel widths, window rects) deliberately stay per device: the
 * screens differ.
 */
type Group = Record<string, unknown>

interface Spec {
  subKey: string
  localKey: string
  /** Turns the raw localStorage string into the stored value, or undefined. */
  parseLocal: (raw: string) => unknown
}

const specs = new Map<string, Spec>()
const listeners = new Map<string, Set<() => void>>()
let bridged = false
const uploaded = new Set<string>()

function isGroup(value: unknown): value is Group {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function serverGroup(): Group | null {
  const status = getClientPreferenceCacheStatus('personal_prefs', isGroup)
  return status.value
}

function ensureBridge() {
  if (bridged || typeof window === 'undefined') return
  bridged = true
  onAppEvent(CLIENT_PREFERENCES_UPDATED_EVENT, (detail) => {
    if (!isGroup(detail) || !Object.prototype.hasOwnProperty.call(detail, 'personal_prefs')) return
    listeners.forEach((set) => set.forEach((listener) => listener()))
  })
}

function readLocal(spec: Spec): unknown {
  try {
    const raw = window.localStorage.getItem(spec.localKey)
    return raw == null ? undefined : spec.parseLocal(raw)
  } catch {
    return undefined
  }
}

function writeLocal(spec: Spec, value: unknown) {
  try {
    window.localStorage.setItem(spec.localKey, typeof value === 'string' ? value : JSON.stringify(value))
  } catch {
    // Private mode / quota: the server copy still holds it.
  }
}

export function definePersonalPref<T>(options: {
  subKey: string
  localKey: string
  fallback: T
  sanitize: (value: unknown) => T
  /** Default: JSON.parse. Override for keys that stored plain strings. */
  parseLocal?: (raw: string) => unknown
}) {
  const spec: Spec = {
    subKey: options.subKey,
    localKey: options.localKey,
    parseLocal:
      options.parseLocal ??
      ((raw) => {
        try {
          return JSON.parse(raw) as unknown
        } catch {
          return undefined
        }
      }),
  }
  specs.set(spec.subKey, spec)
  let cachedRaw: unknown = Symbol('unset')
  let cachedValue = options.fallback

  const read = (): T => {
    ensureBridge()
    const group = serverGroup()
    let raw: unknown
    if (group && Object.prototype.hasOwnProperty.call(group, spec.subKey)) raw = group[spec.subKey]
    else if (typeof window !== 'undefined') {
      raw = readLocal(spec)
      // Set in this browser before it synced: upload once so nothing resets.
      if (raw !== undefined && hasLoadedClientPreferences() && !uploaded.has(spec.subKey)) {
        uploaded.add(spec.subKey)
        const value = options.sanitize(raw)
        queueMicrotask(() => {
          write(value)
        })
      }
    }
    if (raw === cachedRaw) return cachedValue
    cachedRaw = raw
    cachedValue = raw === undefined ? options.fallback : options.sanitize(raw)
    return cachedValue
  }

  const write = (value: T) => {
    const sanitized = options.sanitize(value)
    if (typeof window !== 'undefined') writeLocal(spec, sanitized)
    const group = { ...(serverGroup() ?? {}), [spec.subKey]: sanitized }
    void saveClientPreference('personal_prefs', group)
    notify(spec.subKey)
    return sanitized
  }

  const subscribe = (listener: () => void) => {
    ensureBridge()
    const set = listeners.get(spec.subKey) ?? new Set()
    set.add(listener)
    listeners.set(spec.subKey, set)
    return () => {
      set.delete(listener)
    }
  }

  return { read, write, subscribe }
}

function notify(subKey: string) {
  listeners.get(subKey)?.forEach((listener) => listener())
}
