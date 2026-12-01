import { createContext, useContext, useMemo, type ReactNode } from 'react'
import type { QuizFeelFlavor } from './quizFeelSound'

/**
 * 每个做题入口告诉手感引擎两件事：
 * - flavor：预习（轻、不限时）/ 真题（标准）/ 补漏（脆）/ plain（宫殿编辑、英语等其他页面）
 * - result：判定音由谁来放。真题由顶部 4–6 格进度条逐格放（none），补漏答错由石块变硬放（correct），
 *   预习没有别的声源（all）。没有 Provider 的页面默认 none，避免和旧页面自带的结果音叠在一起。
 */
export interface QuizFeelConfig {
  flavor: QuizFeelFlavor
  result: 'none' | 'correct' | 'all'
}

const DEFAULT_CONFIG: QuizFeelConfig = { flavor: 'plain', result: 'none' }
const QuizFeelContext = createContext<QuizFeelConfig>(DEFAULT_CONFIG)

export function QuizFeelProvider({
  flavor,
  result,
  children,
}: QuizFeelConfig & { children: ReactNode }) {
  const value = useMemo(() => ({ flavor, result }), [flavor, result])
  return <QuizFeelContext.Provider value={value}>{children}</QuizFeelContext.Provider>
}

export function useQuizFeelConfig(): QuizFeelConfig {
  return useContext(QuizFeelContext)
}
