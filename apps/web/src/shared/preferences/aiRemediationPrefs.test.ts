import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import {
  applyRemoteClientPreferences,
  resetClientPreferenceCacheForTest,
} from './clientPreferences'
import {
  DEFAULT_AI_REMEDIATION_PREFS,
  readAiRemediationPrefs,
  sanitizeAiRemediationPrefs,
  useAiRemediationPrefs,
  writeAiRemediationPrefs,
} from './aiRemediationPrefs'

describe('aiRemediationPrefs', () => {
  beforeEach(() => {
    window.localStorage.clear()
    resetClientPreferenceCacheForTest()
    writeAiRemediationPrefs(DEFAULT_AI_REMEDIATION_PREFS)
  })

  it('sanitizes invalid values to safe defaults', () => {
    expect(
      sanitizeAiRemediationPrefs({
        mode: 'invalid' as never,
        triggerTiming: 'unknown' as never,
        placement: 'bad' as never,
        escalation: 'nope' as never,
      }),
    ).toEqual(DEFAULT_AI_REMEDIATION_PREFS)
  })

  it('persists and syncs across hook instances immediately', () => {
    const a = renderHook(() => useAiRemediationPrefs())
    const b = renderHook(() => useAiRemediationPrefs())

    act(() => {
      a.result.current[1]({
        mode: 'automatic',
        triggerTiming: 'blocking',
        escalation: 'until_all_correct',
      })
    })

    expect(b.result.current[0]).toEqual({
      ...DEFAULT_AI_REMEDIATION_PREFS,
      mode: 'automatic',
      triggerTiming: 'blocking',
      placement: 'remediation_block',
      escalation: 'until_all_correct',
    })
    expect(readAiRemediationPrefs().mode).toBe('automatic')
  })
})


describe('preference storage failures', () => {
  it('keeps same-tab changes when localStorage rejects writes', () => {
    writeAiRemediationPrefs(DEFAULT_AI_REMEDIATION_PREFS)
    const storage = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full') })
    try {
      const { result } = renderHook(() => useAiRemediationPrefs())
      act(() => { result.current[1]({ mode: 'automatic' }) })
      expect(result.current[0].mode).toBe('automatic')
      expect(readAiRemediationPrefs().mode).toBe('automatic')
    } finally {
      storage.mockRestore()
    }
  })

  it('syncs when another tab clears localStorage', () => {
    writeAiRemediationPrefs({ mode: 'automatic' })
    const { result } = renderHook(() => useAiRemediationPrefs())
    act(() => {
      localStorage.clear()
      window.dispatchEvent(new StorageEvent('storage', { key: null }))
    })
    expect(result.current[0]).toEqual(DEFAULT_AI_REMEDIATION_PREFS)
  })

  it('updates hook immediately when remote preferences arrive', () => {
    resetClientPreferenceCacheForTest()
    const { result } = renderHook(() => useAiRemediationPrefs())
    act(() => {
      applyRemoteClientPreferences({
        ai_remediation_prefs: {
          mode: 'automatic',
          triggerTiming: 'after_round',
          placement: 'random_interleave',
          escalation: 'until_all_correct',
        },
      })
    })
    expect(result.current[0]).toEqual({
      ...DEFAULT_AI_REMEDIATION_PREFS,
      mode: 'automatic',
      triggerTiming: 'after_round',
      placement: 'random_interleave',
      escalation: 'until_all_correct',
    })
  })
})
