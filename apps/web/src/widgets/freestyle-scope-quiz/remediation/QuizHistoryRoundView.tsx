import { useCallback, useEffect, useRef, useState } from 'react'
import { getFreestyleRoundApi } from '@/modules/practice/ui/freestyle/api'
import { getPalaceQuizQuestionsByIdsApi } from '@/modules/quiz/domain/quiz-entity/api'
import type { FreestyleCard, FreestyleFeedConfig } from '@/shared/api/contracts'
import { loadQuizUnitBindingData } from '../quizUnitBindingData'
import { overlayFromRound, statesFromOverlay } from '../overlayQuizHydrate'
import { updateArchiveSnapshot, type QuizRoundArchiveRecord, type QuizRoundSnapshot } from './quizRoundArchiveStore'

/** Data only: history uses the ordinary quiz layout, never a second practice UI. */
export function useQuizHistorySnapshot(record?: QuizRoundArchiveRecord) {
  const [snapshot, setSnapshot] = useState<QuizRoundSnapshot | null>(null)
  const snapshotRef = useRef<QuizRoundSnapshot | null>(null)
  const [loading, setLoading] = useState(false)
  const [warning, setWarning] = useState('')
  useEffect(() => {
    let cancelled = false
    snapshotRef.current = null
    setSnapshot(null)
    setWarning('')
    setLoading(Boolean(record))
    if (!record) return
    const apply = (next: QuizRoundSnapshot) => {
      if (cancelled) return
      const restored = { ...next, currentIndex: Math.max(0, Math.min(next.currentIndex || 0, next.questions.length - 1)) }
      snapshotRef.current = restored
      setSnapshot(restored)
      setLoading(false)
      setWarning(next.incomplete
        ? '历史资料不完整，部分题目无法恢复。'
        : next.restoredFromServer ? '已恢复原轮次进度；题目正文来自当前题库。' : '')
    }
    async function restore() {
      // Never reuse an earlier wrong-only fallback as a complete historical round.
      const saved = record!.snapshot
      if (saved && !saved.incomplete) {
        apply(saved)
        if (saved.bindingData !== undefined && saved.ratingCards !== undefined) return
      }
      try {
        const round = await getFreestyleRoundApi(record!.roundId)
        if (cancelled) return
        const overlay = overlayFromRound(round)
        if (!overlay?.question_ids.length) throw new Error('没有完整历史题目')
        const response = await getPalaceQuizQuestionsByIdsApi(overlay.question_ids)
        if (cancelled) return
        const byId = new Map(response.items.map((q) => [q.id, q]))
        const questions = overlay.question_ids.map((id) => byId.get(id)).filter((q) => q !== undefined)
        if (!questions.length) throw new Error('历史题目已不可读取')
        const palaceIds = [...new Set(questions.flatMap((q) => q.palace_id == null ? [] : [q.palace_id]))]
        const bindingData = await loadQuizUnitBindingData(palaceIds).catch(() => null)
        if (cancelled) return
        const ratingCards: FreestyleCard[] = (round.plan.original_cards ?? []).flatMap((card) => {
          if (card.kind !== 'mindmap_branch' || card.palace_id == null || !bindingData?.members[card.unit_id]) return []
          const nodes = bindingData.members[card.unit_id]
          return [{ id: card.card_id, type: 'mindmap_branch' as const, content_type: 'mindmap_branch' as const,
            palace_id: card.palace_id, palace_title: card.palace_title, unit_id: card.unit_id,
            unit_revision: card.unit_revision, anchor_uid: nodes[0] ?? '', node_uids: nodes,
            node_count: nodes.length, context_path: [{ uid: nodes[0] ?? '', text: card.label }] }]
        })
        const currentId = overlay.question_ids[overlay.current_index]
        const next: QuizRoundSnapshot = {
          questions, questionStates: statesFromOverlay(overlay),
          currentIndex: Math.max(0, questions.findIndex((q) => q.id === currentId)),
          config: round.config as FreestyleFeedConfig, overlay, bindingData, ratingCards,
          incomplete: questions.length !== overlay.question_ids.length || questions.length < record!.mainTotal,
          restoredFromServer: true,
        }
        // Enrich older local snapshots with ledger metadata without replacing their saved answers.
        const restored = saved && !saved.incomplete
          ? { ...next, ...saved, overlay: saved.overlay ?? overlay, bindingData, ratingCards }
          : next
        apply(restored)
        updateArchiveSnapshot(record!.id, restored)
      } catch {
        if (cancelled) return
        if (saved && !saved.incomplete) return
        if (record!.snapshot) apply({ ...record!.snapshot, incomplete: true })
        else {
          setLoading(false)
          setWarning('无法恢复完整历史进度，请稍后重新选择此记录。不会用错题列表替代完整练习。')
        }
      }
    }
    void restore()
    return () => { cancelled = true }
  }, [record])

  const saveSnapshot = useCallback((next: QuizRoundSnapshot | ((previous: QuizRoundSnapshot) => QuizRoundSnapshot)) => {
    if (!record || !snapshotRef.current) return
    const value = typeof next === 'function' ? next(snapshotRef.current) : next
    snapshotRef.current = value
    setSnapshot(value)
    updateArchiveSnapshot(record.id, value)
  }, [record])
  return { snapshot, loading, warning, saveSnapshot }
}
