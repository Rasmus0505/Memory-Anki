import { createContext, useContext, useMemo, type ReactNode } from 'react'
import type { QuizFeelFlavor } from './quizFeelSound'

export interface QuizFeelConfig {
  flavor: QuizFeelFlavor
  result: 'none' | 'correct' | 'all'
}

const DEFAULT_CONFIG: QuizFeelConfig = { flavor: 'plain', result: 'none' }
const QuizFeelContext = createContext<QuizFeelConfig>(DEFAULT_CONFIG)

export function QuizFeelProvider({ flavor, result, children }: QuizFeelConfig & { children: ReactNode }) {
  const value = useMemo(() => ({ flavor, result }), [flavor, result])
  return <QuizFeelContext.Provider value={value}>{children}</QuizFeelContext.Provider>
}

export function useQuizFeelConfig(): QuizFeelConfig {
  return useContext(QuizFeelContext)
}
