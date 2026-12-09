import type { QuizNodeBindingEdge } from '@/shared/api/contracts'

export interface QuizUnitBindingData {
  bindings: QuizNodeBindingEdge[]
  roots: Record<number, string>
  members: Record<string, string[]>
}
