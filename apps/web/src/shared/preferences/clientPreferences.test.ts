import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClientPreferences } from '@/shared/api/contracts'
import {
  applyRemoteClientPreferences,
  CLIENT_PREFERENCES_UPDATED_EVENT,
  getCachedClientPreference,
  initializeClientPreferences,
  migrateLocalPreferenceToBackend,
  refreshClientPreferences,
  resetClientPreferenceCacheForTest,
  saveClientPreference,
} from '@/shared/preferences/clientPreferences'
import {
  getClientPreferencesApi,
  updateClientPreferencesApi,
} from '@/modules/settings/public'

vi.mock('@/modules/settings/public', () => ({
  getClientPreferencesApi: vi.fn(),
  updateClientPreferencesApi: vi.fn(),
}))

const mockGetClientPreferencesApi = vi.mocked(getClientPreferencesApi)
const mockUpdateClientPreferencesApi = vi.mocked(updateClientPreferencesApi)

function emptyPreferences() {
  return {
    memory_anki_shortcuts: null,
    review_feedback_settings: null,
    english_practice_settings: null,
    study_goals: null,
    palace_list_view_settings: null,
    palace_shelf_view_settings: null,
    freestyle_feed_config: null,
    freestyle_feed_config_secondary: null,
  }
}

describe('clientPreferences', () => {
  beforeEach(() => {
    window.localStorage.clear()
    resetClientPreferenceCacheForTest()
    vi.clearAllMocks()
  })

  it('migrates a local value when the backend has no preference entry', async () => {
    mockGetClientPreferencesApi.mockResolvedValue({ items: emptyPreferences() })
    mockUpdateClientPreferencesApi.mockImplementation(async (data) => ({
      items: {
        ...emptyPreferences(),
        english_practice_settings: data.english_practice_settings as Record<string, unknown>,
      },
    }))
    window.localStorage.setItem(
      'legacy-english',
      JSON.stringify({ sound: { enabled: false, masterVolume: 0.25 } }),
    )

    const migrated = await migrateLocalPreferenceToBackend(
      'english_practice_settings',
      'legacy-english',
      { sound: { enabled: true, masterVolume: 0.5 } },
      (value) => {
        const raw = value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
        const sound = raw.sound && typeof raw.sound === 'object' ? (raw.sound as Record<string, unknown>) : {}
        return {
          sound: {
            enabled: typeof sound.enabled === 'boolean' ? sound.enabled : true,
            masterVolume: typeof sound.masterVolume === 'number' ? sound.masterVolume : 0.5,
          },
        }
      },
    )

    expect(migrated.sound.enabled).toBe(false)
    expect(mockUpdateClientPreferencesApi).toHaveBeenCalledWith({
      english_practice_settings: { sound: { enabled: false, masterVolume: 0.25 } },
    })
    expect(window.localStorage.getItem('legacy-english')).toBeNull()
  })

  it('keeps local migration data when backend loading fails', async () => {
    mockGetClientPreferencesApi.mockRejectedValue(new Error('offline'))
    window.localStorage.setItem('legacy-focus', JSON.stringify({ enabled: true }))

    const migrated = await migrateLocalPreferenceToBackend(
      'study_goals',
      'legacy-focus',
      { enabled: false },
      (value) => ({
        enabled: Boolean((value as { enabled?: unknown } | null)?.enabled),
      }),
    )

    expect(migrated.enabled).toBe(true)
    expect(mockUpdateClientPreferencesApi).not.toHaveBeenCalled()
    expect(window.localStorage.getItem('legacy-focus')).toBe(JSON.stringify({ enabled: true }))
  })

  it('publishes optimistic cache updates even when persistence fails', async () => {
    mockUpdateClientPreferencesApi.mockRejectedValue(new Error('offline'))
    const events: unknown[] = []
    window.addEventListener(CLIENT_PREFERENCES_UPDATED_EVENT, (event) => {
      events.push(event instanceof CustomEvent ? event.detail : null)
    })

    const saved = await saveClientPreference('study_goals', { enabled: true })

    expect(saved.persisted).toBe(false)
    expect(
      getCachedClientPreference(
        'study_goals',
        null,
        (value): value is { enabled: boolean } => Boolean(value && typeof value === 'object'),
      ),
    ).toEqual({ enabled: true })
    expect(events).toHaveLength(1)
  })

  it('keeps the latest value when rapid saves resolve out of order', async () => {
    let resolveFirst: ((value: { items: ReturnType<typeof emptyPreferences> }) => void) | null = null
    let resolveSecond: ((value: { items: ReturnType<typeof emptyPreferences> }) => void) | null = null

    mockUpdateClientPreferencesApi
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFirst = resolve
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveSecond = resolve
          }),
      )

    const firstSave = saveClientPreference('study_goals', { enabled: true })
    const secondSave = saveClientPreference('study_goals', { enabled: false })

    resolveSecond?.({
      items: {
        ...emptyPreferences(),
        study_goals: { enabled: false },
      },
    })
    await secondSave

    resolveFirst?.({
      items: {
        ...emptyPreferences(),
        study_goals: { enabled: true },
      },
    })
    await firstSave

    expect(
      getCachedClientPreference(
        'study_goals',
        null,
        (value): value is { enabled: boolean } => Boolean(value && typeof value === 'object'),
      ),
    ).toEqual({ enabled: false })
  })

  it('does not let initial loading overwrite a preference saved before it finishes', async () => {
    let resolveInitial: ((value: { items: ReturnType<typeof emptyPreferences> }) => void) | null = null
    mockGetClientPreferencesApi.mockImplementation(
      () => new Promise((resolve) => { resolveInitial = resolve }),
    )
    const nextConfig = { specific_palace_ids: [40], subject_scope: 'english' }
    mockUpdateClientPreferencesApi.mockResolvedValue({
      items: {
        ...emptyPreferences(),
        freestyle_feed_config: nextConfig,
      },
    })

    const initialLoad = initializeClientPreferences()
    await saveClientPreference('freestyle_feed_config', nextConfig)
    resolveInitial?.({
      items: {
        ...emptyPreferences(),
        freestyle_feed_config: { specific_palace_ids: [41], subject_scope: 'all' },
      },
    })
    await initialLoad

    expect(
      getCachedClientPreference(
        'freestyle_feed_config',
        null,
        (value): value is typeof nextConfig => Boolean(value && typeof value === 'object'),
      ),
    ).toEqual(nextConfig)
  })

  it('applies remote preference pushes immediately and only emits changed keys', () => {
    const events: unknown[] = []
    const handler = (event: Event) => {
      events.push(event instanceof CustomEvent ? event.detail : null)
    }
    window.addEventListener(CLIENT_PREFERENCES_UPDATED_EVENT, handler)
    try {
      const changed = applyRemoteClientPreferences({
        freestyle_quiz_batch_scope: { 'round-1': ['u1', 'u2'] },
        theme_preference: 'dark',
      })
      expect(changed).toBe(true)
      expect(events).toEqual([
        {
          freestyle_quiz_batch_scope: { 'round-1': ['u1', 'u2'] },
          theme_preference: 'dark',
        },
      ])

      const unchanged = applyRemoteClientPreferences({
        freestyle_quiz_batch_scope: { 'round-1': ['u1', 'u2'] },
        theme_preference: 'dark',
      })
      expect(unchanged).toBe(false)
      expect(events).toHaveLength(1)
    } finally {
      window.removeEventListener(CLIENT_PREFERENCES_UPDATED_EVENT, handler)
    }
  })

  it('refreshes client preferences from backend on demand without overwriting in-flight saves', async () => {
    let resolveSave: ((value: { items: ClientPreferences }) => void) | null = null
    mockUpdateClientPreferencesApi.mockImplementation(
      () => new Promise((resolve) => { resolveSave = resolve }),
    )
    mockGetClientPreferencesApi.mockResolvedValue({
      items: {
        ...emptyPreferences(),
        theme_preference: 'light',
        freestyle_quiz_batch_scope: { 'round-9': ['u9'] },
      },
    })

    const savePromise = saveClientPreference('theme_preference', 'dark')
    await refreshClientPreferences()

    expect(
      getCachedClientPreference(
        'theme_preference',
        'system',
        (v): v is 'light' | 'dark' | 'system' => v === 'light' || v === 'dark' || v === 'system',
      ),
    ).toBe('dark')
    expect(
      getCachedClientPreference(
        'freestyle_quiz_batch_scope',
        {},
        (v): v is Record<string, string[]> => Boolean(v && typeof v === 'object'),
      ),
    ).toEqual({ 'round-9': ['u9'] })

    resolveSave?.({
      items: {
        ...emptyPreferences(),
        theme_preference: 'dark',
        freestyle_quiz_batch_scope: { 'round-9': ['u9'] },
      },
    })
    await savePromise
  })
})
