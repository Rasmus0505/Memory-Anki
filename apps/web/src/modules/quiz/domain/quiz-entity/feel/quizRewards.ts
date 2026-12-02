import { useSyncExternalStore } from 'react'
import { definePersonalPref } from '@/shared/preferences/personalPrefs'

/**
 * 正向刺激：连击里程碑（必有）+ 随机彩蛋（偶尔、有冷却）。
 *
 * - 里程碑：连对 3 / 5 / 10 / 20 / 30 / 50 题，各给一次庆祝，越往后越华丽。
 * - 彩蛋：每次答对有小概率掉落；两次彩蛋之间至少再答对 3 题；答得快（或限时内答对）概率翻倍。
 *   彩蛋种类：金豆（最常见）、称号（带 5 金豆）、手感爆棚（稀有，10 金豆 + 大特效）。
 * - 金豆只是累计数字，存本机，在刷题流顶栏显示，不影响排期与统计。
 */

export const COMBO_MILESTONES = [3, 5, 10, 20, 30, 50, 80, 100] as const

export function comboMilestoneLevel(combo: number): number {
  const index = COMBO_MILESTONES.indexOf(combo as (typeof COMBO_MILESTONES)[number])
  if (index < 0) return 0
  return Math.min(3, index + 1)
}

export const COMBO_MILESTONE_LINES: Record<number, string> = {
  3: '手热了',
  5: '稳！',
  10: '十连对，状态在线',
  20: '二十连对，太顺了',
  30: '三十连对，窑火正旺',
  50: '五十连对，传说级手感',
  80: '八十连对，你是题库的主人',
  100: '一百连对！',
}

const TITLES = ['手快的陶匠', '窑火正旺', '一泥不染', '稳手匠人', '考点猎人', '记忆捏塑师', '泥豆快递员', '今日最佳状态'] as const

export type QuizEgg =
  | { kind: 'coins'; coins: number; icon: string; title: string; sub: string }
  | { kind: 'title'; coins: number; icon: string; title: string; sub: string }
  | { kind: 'jackpot'; coins: number; icon: string; title: string; sub: string }

const COINS_KEY = 'memory-anki.quiz-feel.coins.v1'
const MIN_GAP = 3
const BASE_CHANCE = 0.12

let correctSinceEgg = MIN_GAP
const coinStore = definePersonalPref<number>({
  subKey: 'quiz_coins',
  localKey: COINS_KEY,
  fallback: 0,
  sanitize: (value) => Math.max(0, Math.floor(Number(value)) || 0),
  parseLocal: (raw) => Number(raw),
})
const listeners = new Set<() => void>()

function readCoins(): number {
  return coinStore.read()
}

function addCoins(n: number) {
  coinStore.write(readCoins() + n)
  listeners.forEach((listener) => listener())
}

/** 答对一题后调用：可能掉落一个彩蛋。random 可注入，方便测试。 */
export function rollQuizEgg({ fast = false, random = Math.random }: { fast?: boolean; random?: () => number } = {}): QuizEgg | null {
  correctSinceEgg += 1
  if (correctSinceEgg < MIN_GAP) return null
  const chance = fast ? BASE_CHANCE * 2 : BASE_CHANCE
  if (random() >= chance) return null
  correctSinceEgg = 0
  const roll = random()
  let egg: QuizEgg
  if (roll < 0.08) {
    egg = { kind: 'jackpot', coins: 10, icon: '🌟', title: '手感爆棚！', sub: '+10 金豆' }
  } else if (roll < 0.33) {
    const title = TITLES[Math.floor(random() * TITLES.length)] ?? TITLES[0]
    egg = { kind: 'title', coins: 5, icon: '🏅', title: `获得称号「${title}」`, sub: '+5 金豆' }
  } else {
    const n = 2 + Math.floor(random() * 4)
    egg = { kind: 'coins', coins: n, icon: '🫘', title: `掉落 ${n} 颗金豆`, sub: fast ? '答得又快又对' : '继续保持' }
  }
  addCoins(egg.coins)
  return egg
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useQuizCoins(): number {
  return useSyncExternalStore(subscribe, readCoins, () => 0)
}

export function __resetQuizRewardsForTests() {
  correctSinceEgg = MIN_GAP
  // Coins live in personal_prefs (tests clear localStorage between cases).
}
