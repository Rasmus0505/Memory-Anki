import { useSyncExternalStore } from 'react'

/** 做题手感的个人开关（本机保存）。 */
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

let cache: QuizFeelSettings | null = null
const listeners = new Set<() => void>()

function sanitize(raw: unknown): QuizFeelSettings {
  const value = (raw && typeof raw === 'object' ? raw : {}) as Partial<QuizFeelSettings>
  const seconds = Number(value.timedSeconds)
  return {
    timed: typeof value.timed === 'boolean' ? value.timed : DEFAULT_QUIZ_FEEL_SETTINGS.timed,
    timedSeconds: Number.isFinite(seconds) ? Math.max(5, Math.min(120, Math.round(seconds))) : DEFAULT_QUIZ_FEEL_SETTINGS.timedSeconds,
    rewards: typeof value.rewards === 'boolean' ? value.rewards : DEFAULT_QUIZ_FEEL_SETTINGS.rewards,
  }
}

export function readQuizFeelSettings(): QuizFeelSettings {
  if (cache) return cache
  try {
    cache = sanitize(typeof localStorage === 'undefined' ? null : JSON.parse(localStorage.getItem(KEY) || 'null'))
  } catch {
    cache = { ...DEFAULT_QUIZ_FEEL_SETTINGS }
  }
  return cache
}

export function updateQuizFeelSettings(patch: Partial<QuizFeelSettings>) {
  cache = sanitize({ ...readQuizFeelSettings(), ...patch })
  try {
    localStorage.setItem(KEY, JSON.stringify(cache))
  } catch {
    // 存不下也照样生效到本次会话。
  }
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useQuizFeelSettings(): QuizFeelSettings {
  return useSyncExternalStore(subscribe, readQuizFeelSettings, () => DEFAULT_QUIZ_FEEL_SETTINGS)
}

export function __resetQuizFeelSettingsForTests() {
  cache = null
}
