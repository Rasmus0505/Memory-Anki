import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { QuizRuntimeState } from '@/modules/quiz/public'
import type {
  FreestyleCard,
  FreestyleQuizRatingSettings,
  PalaceQuizQuestion,
} from '@/shared/api/contracts'
import { toast } from '@/shared/feedback/toast'
import {
  CLIENT_PREFERENCES_UPDATED_EVENT,
  getCachedClientPreference,
  saveClientPreference,
} from '@/shared/preferences/clientPreferences'
import {
  enrichCardsWithUnitMembers,
  extractQuizPalaceIds,
  loadQuizUnitBindingData,
  type QuizUnitBindingData,
} from './quizUnitBindingData'
import {
  summarizeQuizUnitRatings,
  type QuizUnitRating,
  type QuizUnitResult,
  type QuizUnitSyncHandler,
} from './quizUnitRatings'

const DEFAULT_SETTINGS: Required<FreestyleQuizRatingSettings> = {
  auto_sync: false,
  strict: false,
}

function isRatingSettingsObject(value: unknown): value is FreestyleQuizRatingSettings {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function normalizeSettings(value: FreestyleQuizRatingSettings | null | undefined): Required<FreestyleQuizRatingSettings> {
  return {
    auto_sync: Boolean(value?.auto_sync),
    strict: Boolean(value?.strict),
  }
}

function readRatingSettings(): Required<FreestyleQuizRatingSettings> {
  return normalizeSettings(
    getCachedClientPreference<FreestyleQuizRatingSettings>(
      'freestyle_quiz_rating_settings',
      DEFAULT_SETTINGS,
      isRatingSettingsObject,
    ),
  )
}

function failureSignature(row: QuizUnitResult) {
  return `${row.rating}:${row.answered}:${row.wrong}`
}

export function useQuizAutoUnitRating({
  enabled,
  roundId,
  questions,
  states,
  cards,
  onSync,
  remediatedPassedUnitIds,
  loadBindingsAlways = false,
  suppressAutoSync = false,
}: {
  enabled: boolean
  roundId: string
  questions: readonly PalaceQuizQuestion[]
  states: Readonly<Record<number, QuizRuntimeState>>
  cards: readonly FreestyleCard[]
  onSync?: QuizUnitSyncHandler
  remediatedPassedUnitIds?: ReadonlySet<string>
  loadBindingsAlways?: boolean
  suppressAutoSync?: boolean
}) {
  const [settings, setSettings] = useState<Required<FreestyleQuizRatingSettings>>(readRatingSettings)
  const [bindingCache, setBindingCache] = useState<{ key: string; data: QuizUnitBindingData } | null>(null)
  const [autoSyncing, setAutoSyncing] = useState(false)

  const settingsRef = useRef(settings)
  settingsRef.current = settings
  const onSyncRef = useRef(onSync)
  onSyncRef.current = onSync

  // Per-round tracking of ratings already auto-synced (or manually confirmed)
  // and failed snapshots, keyed by unitId so spawning a retry card for the same
  // unit does not re-trigger an identical weak rating in a loop.
  const syncedByUnitRef = useRef<Map<string, QuizUnitRating>>(new Map())
  const failedByUnitRef = useRef<Map<string, string>>(new Map())
  const inFlightByUnitRef = useRef<Map<string, QuizUnitRating>>(new Map())
  const cardsRef = useRef(cards)
  cardsRef.current = cards
  const roundIdRef = useRef(roundId)
  roundIdRef.current = roundId
  const pendingEnableNoticeRef = useRef(false)
  const activeRunCountRef = useRef(0)

  useEffect(() => {
    const update = (event: Event) => {
      const detail = (event as CustomEvent<{
        freestyle_quiz_rating_settings?: FreestyleQuizRatingSettings | null
      }>).detail
      if (detail && 'freestyle_quiz_rating_settings' in detail) {
        setSettings(normalizeSettings(detail.freestyle_quiz_rating_settings))
      } else {
        setSettings(readRatingSettings())
      }
    }
    window.addEventListener(CLIENT_PREFERENCES_UPDATED_EVENT, update)
    return () => window.removeEventListener(CLIENT_PREFERENCES_UPDATED_EVENT, update)
  }, [])

  useEffect(() => {
    syncedByUnitRef.current.clear()
    failedByUnitRef.current.clear()
    inFlightByUnitRef.current.clear()
  }, [roundId])

  const persistSettings = useCallback((next: Required<FreestyleQuizRatingSettings>) => {
    setSettings(next)
    settingsRef.current = next
    void saveClientPreference('freestyle_quiz_rating_settings', next).then((result) => {
      if (!result.persisted) toast.error('评分偏好未保存，请稍后重试。')
    })
  }, [])

  const setAutoSync = useCallback((nextAutoSync: boolean) => {
    if (nextAutoSync) {
      failedByUnitRef.current.clear()
      pendingEnableNoticeRef.current = true
    } else {
      pendingEnableNoticeRef.current = false
    }
    persistSettings({ ...settingsRef.current, auto_sync: nextAutoSync })
  }, [persistSettings])

  const setStrict = useCallback((nextStrict: boolean) => {
    failedByUnitRef.current.clear()
    persistSettings({ ...settingsRef.current, strict: nextStrict })
  }, [persistSettings])

  const palaceIds = useMemo(() => extractQuizPalaceIds(questions), [questions])
  const palaceKey = palaceIds.join(',')
  const active = enabled && !suppressAutoSync && settings.auto_sync && Boolean(roundId) && Boolean(onSync) && cards.length > 0

  useEffect(() => {
    if (!(active || (loadBindingsAlways && enabled)) || palaceIds.length === 0) return
    if (bindingCache?.key === palaceKey) return
    let cancelled = false
    void loadQuizUnitBindingData(palaceIds)
      .then((data) => {
        if (!cancelled) setBindingCache({ key: palaceKey, data })
      })
      .catch(() => {
        if (!cancelled && pendingEnableNoticeRef.current) {
          pendingEnableNoticeRef.current = false
          toast.error('无法读取题目所属单元，自动评分暂不可用。', { id: 'freestyle-quiz-auto-rating-error' })
        }
      })
    return () => { cancelled = true }
  }, [active, bindingCache?.key, enabled, loadBindingsAlways, palaceIds, palaceKey])

  const bindingData = bindingCache?.key === palaceKey ? bindingCache.data : null

  const rows = useMemo(() => {
    if (!bindingData) return []
    return summarizeQuizUnitRatings({
      questions,
      states,
      cards: enrichCardsWithUnitMembers(cards, bindingData.members),
      bindings: bindingData.bindings,
      rootUids: bindingData.roots,
      strict: settings.strict,
      remediatedPassedUnitIds,
    })
  }, [bindingData, cards, questions, remediatedPassedUnitIds, settings.strict, states])

  const markManualSynced = useCallback((syncedRows: readonly { cardId: string; computedRating: QuizUnitRating }[]) => {
    for (const row of syncedRows) {
      const matched = cardsRef.current.find((card) => card.id === row.cardId)
      const unitKey = (matched?.type === 'mindmap_branch' && matched.unit_id) || row.cardId
      syncedByUnitRef.current.set(unitKey, row.computedRating)
      failedByUnitRef.current.delete(unitKey)
    }
  }, [])

  useEffect(() => {
    if (!active) return
    if (palaceIds.length === 0) {
      if (pendingEnableNoticeRef.current) {
        pendingEnableNoticeRef.current = false
        toast.info('已开启自动评分', { id: 'freestyle-quiz-auto-rating' })
      }
      return
    }
    if (!bindingData) return

    const eligible = rows.filter((row) => row.selected)
    const eligibleUnitIds = new Set(eligible.map((row) => row.unitId))
    for (const unitId of [...syncedByUnitRef.current.keys()]) {
      if (!eligibleUnitIds.has(unitId)) syncedByUnitRef.current.delete(unitId)
    }
    for (const unitId of [...failedByUnitRef.current.keys()]) {
      if (!eligibleUnitIds.has(unitId)) failedByUnitRef.current.delete(unitId)
    }

    const pending = eligible.filter((row) => (
      syncedByUnitRef.current.get(row.unitId) !== row.rating
      && inFlightByUnitRef.current.get(row.unitId) !== row.rating
      && failedByUnitRef.current.get(row.unitId) !== failureSignature(row)
    ))

    if (pending.length === 0) {
      if (pendingEnableNoticeRef.current) {
        pendingEnableNoticeRef.current = false
        toast.info('已开启自动评分', { id: 'freestyle-quiz-auto-rating' })
      }
      return
    }

    const syncFn = onSyncRef.current
    if (!syncFn) return

    const announceCatchup = pendingEnableNoticeRef.current
    pendingEnableNoticeRef.current = false

    for (const row of pending) {
      inFlightByUnitRef.current.set(row.unitId, row.rating)
    }
    activeRunCountRef.current += 1
    setAutoSyncing(true)

    const capturedRoundId = roundId
    void syncFn(pending.map(({ cardId, rating }) => ({ cardId, rating })))
      .then(() => {
        if (roundIdRef.current !== capturedRoundId) return
        for (const row of pending) {
          if (inFlightByUnitRef.current.get(row.unitId) === row.rating) {
            inFlightByUnitRef.current.delete(row.unitId)
          }
          syncedByUnitRef.current.set(row.unitId, row.rating)
          failedByUnitRef.current.delete(row.unitId)
        }
        if (announceCatchup) {
          toast.success(`已自动同步 ${pending.length} 个单元评分`, { id: 'freestyle-quiz-auto-rating' })
        }
      })
      .catch((error: unknown) => {
        if (roundIdRef.current !== capturedRoundId) return
        for (const row of pending) {
          if (inFlightByUnitRef.current.get(row.unitId) === row.rating) {
            inFlightByUnitRef.current.delete(row.unitId)
          }
          failedByUnitRef.current.set(row.unitId, failureSignature(row))
        }
        const detail = error instanceof Error && error.message.trim() ? `（${error.message.trim()}）` : ''
        toast.error(`自动评分未保存${detail}，可点右侧「写入排期」重试`, {
          id: 'freestyle-quiz-auto-rating-error',
        })
      })
      .finally(() => {
        activeRunCountRef.current = Math.max(0, activeRunCountRef.current - 1)
        if (activeRunCountRef.current === 0) setAutoSyncing(false)
      })
  }, [active, bindingData, palaceIds.length, roundId, rows])

  return {
    autoSync: settings.auto_sync,
    strict: settings.strict,
    autoSyncing,
    bindingData,
    rows,
    setAutoSync,
    setStrict,
    markManualSynced,
  }
}
