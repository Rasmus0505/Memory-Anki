import { useSyncExternalStore } from 'react'
import { definePersonalPref } from '@/shared/preferences/personalPrefs'

/** 做题手感的个人开关（存在数据库里，各设备共用）。 */
export interface QuizFeelSettings {
  /** 限时速答：真题与补漏的客观题显示倒计时；到点不扣分，提前答对有额外奖励。预习永远不限时。 */
  timed: boolean
  /** 每题秒数。 */
  timedSeconds: number
  /** 连击里程碑与随机彩蛋（金豆、称号）。 */
  rewards: boolean
}

const KEY = 'memory-anki.quiz-feel.settings.v1'
export const DEFAULT_QUIZ_FEEL_SETTINGS: QuizFeelSettings = { timed: false, timedSeconds: 20, rewards: true }
export const QUIZ_TIMED_SECONDS_CHOICES = [10, 15, 20, 30, 45] as const

function sanitize(raw: unknown): QuizFeelSettings {
  const value = (raw && typeof raw === 'object' ? raw : {}) as Partial<QuizFeelSettings>
  const seconds = Number(value.timedSeconds)
  return {
    timed: typeof value.timed === 'boolean' ? value.timed : DEFAULT_QUIZ_FEEL_SETTINGS.timed,
    timedSeconds: Number.isFinite(seconds) ? Math.max(5, Math.min(120, Math.round(seconds))) : DEFAULT_QUIZ_FEEL_SETTINGS.timedSeconds,
    rewards: typeof value.rewards === 'boolean' ? value.rewards : DEFAULT_QUIZ_FEEL_SETTINGS.rewards,
  }
}

// Saved in the database (personal_prefs), so every device and the phone share it.
const store = definePersonalPref<QuizFeelSettings>({
  subKey: 'quiz_feel',
  localKey: KEY,
  fallback: DEFAULT_QUIZ_FEEL_SETTINGS,
  sanitize,
})

export function readQuizFeelSettings(): QuizFeelSettings {
  return store.read()
}

export function updateQuizFeelSettings(patch: Partial<QuizFeelSettings>) {
  store.write({ ...store.read(), ...patch })
}

export function useQuizFeelSettings(): QuizFeelSettings {
  return useSyncExternalStore(store.subscribe, store.read, () => DEFAULT_QUIZ_FEEL_SETTINGS)
}

export function __resetQuizFeelSettingsForTests() {
  // The store re-reads its sources on every call; nothing to reset.
}
