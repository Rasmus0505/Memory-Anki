import { useCallback, useMemo, useState } from 'react'
import { exportMindMapToFile } from '@/modules/content/public'
import { usePalaceQuizNodeBindings } from '@/modules/quiz/public'
import type { MindMapEditorState } from '@/shared/api/contracts'
import { toast } from '@/shared/feedback/toast'
import { permanentMarkToggleLabel } from '@/shared/lib/mindmap-split-marks/splitMarks'

type ReviewMoreAction = {
  label: string
  onClick: () => void
  disabled?: boolean
  separatorBefore?: boolean
  opensOverlay?: boolean
}

/** Toolbar actions for the review map. */
export function buildReviewToolbarExtensions({
  moreActions,
  isEditMode,
  permanentMarkMode,
  markedCount,
  savingEdit,
  onTogglePermanentMarkMode,
}: {
  moreActions: ReviewMoreAction[]
  isEditMode: boolean
  permanentMarkMode: boolean
  markedCount: number
  savingEdit: boolean
  onTogglePermanentMarkMode: () => void
}) {
  return {
    moreActions,
    permanentMarkAction: isEditMode
      ? {
          label: permanentMarkToggleLabel(permanentMarkMode, markedCount),
          active: permanentMarkMode,
          disabled: !permanentMarkMode && savingEdit,
          onClick: onTogglePermanentMarkMode,
        }
      : null,
    quizAction: null,
  }
}

export function useFreestyleUnitReviewNodeQuiz({ palaceId, editorDoc }: {
  palaceId: number
  editorDoc: MindMapEditorState['editor_doc']
}) {
  const quizNodeBindings = usePalaceQuizNodeBindings({ palaceId, editorDoc, enabled: Boolean(palaceId) })
  const [nodeQuizOpen, setNodeQuizOpen] = useState(false)
  const [nodeQuizNodeUid, setNodeQuizNodeUid] = useState<string | null>(null)
  const [nodeQuizQuestionIds, setNodeQuizQuestionIds] = useState<number[]>([])

  const refreshBindings = quizNodeBindings.refresh
  const handleQuestionDeleted = useCallback((questionId: number) => {
    setNodeQuizQuestionIds((ids) => ids.filter((id) => id !== questionId))
    void refreshBindings()
  }, [refreshBindings])

  const handleOpenNodeQuiz = useCallback(
    (nodeUid: string, kind?: 'objective' | 'subjective') => {
      const ids = quizNodeBindings.getOpenQuestionIds(nodeUid, kind)
      if (!ids.length) {
        toast.message(kind === 'subjective' ? '该卡片没有关联主观题。' : kind === 'objective' ? '该卡片没有关联客观题。' : '该卡片没有关联题目。')
        return
      }
      setNodeQuizNodeUid(nodeUid)
      setNodeQuizQuestionIds(ids)
      setNodeQuizOpen(true)
    },
    [quizNodeBindings],
  )

  return {
    quizNodeBindings,
    nodeQuizOpen,
    setNodeQuizOpen,
    nodeQuizNodeUid,
    nodeQuizQuestionIds,
    handleOpenNodeQuiz,
    handleQuestionDeleted,
  }
}

export function useFreestyleUnitReviewMoreActions({
  palaceTitle,
  editorState,
  isEditMode,
  handleToggleMode,
  setReviewUnitsPanelOpen,
  onTextToMindMap,
  onCopyMindMap,
}: {
  palaceTitle: string
  editorState: MindMapEditorState
  isEditMode: boolean
  handleToggleMode: () => void
  setReviewUnitsPanelOpen: (open: boolean) => void
  onTextToMindMap: () => void
  onCopyMindMap: () => void
}) {
  return useMemo(() => {
    const actions: ReviewMoreAction[] = [
      { label: isEditMode ? '返回学习' : '进入编辑', onClick: handleToggleMode },
      { label: '复习进度', onClick: () => setReviewUnitsPanelOpen(true), separatorBefore: true },
    ]
    actions.push({ label: '复制导图', onClick: onCopyMindMap, opensOverlay: true, separatorBefore: true })
    actions.push({
      label: '文字转脑图',
      onClick: () => { void onTextToMindMap() },
      opensOverlay: true,
    })
    actions.push({
      label: '导出脑图',
      onClick: () => {
        try {
          exportMindMapToFile(editorState, palaceTitle)
          toast.success('脑图已导出')
        } catch (error) {
          toast.error(error instanceof Error ? error.message : '导出脑图失败。')
        }
      },
      disabled: !editorState?.editor_doc,
    })
    return actions
  }, [
    palaceTitle,
    editorState,
    handleToggleMode,
    isEditMode,
    onTextToMindMap,
    onCopyMindMap,
    setReviewUnitsPanelOpen,
  ])
}
