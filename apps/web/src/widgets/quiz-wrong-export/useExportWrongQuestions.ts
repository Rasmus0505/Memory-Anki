import { useCallback, useRef, useState } from 'react'
import { getPalaceEditorApi } from '@/modules/content/public'
import { getPalaceQuizQuestionsApi, listQuestionNodeBindingsApi, type QuizRuntimeState } from '@/modules/quiz/public'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import { toast } from '@/shared/feedback/toast'
import { buildMindMapOutlineText } from '@/shared/lib/mindMapOutlineText'
import {
  buildWrongQuestionsText,
  buildWrongQuestionsWithPalacesText,
  buildWrongQuestionsAttackText,
  resolveAttackBindings,
  type PalaceExportSection,
} from './exportWrongQuestionsText'

export type WrongQuestionsExportMode = 'wrong-only' | 'with-palaces' | 'attack-pack'

/**
 * Copy this round's wrong questions. 「完整宫殿」 additionally reads each
 * involved palace's mind map and complete question bank, because the wrong
 * question alone loses the context that explains it.
 */
export function useExportWrongQuestions() {
  const [exporting, setExporting] = useState<WrongQuestionsExportMode | null>(null)
  const requestRef = useRef(0)

  const loadPalaceSections = useCallback(async (
    palaceIds: readonly number[],
    attackPack = false,
  ) => {
    const loaded = await Promise.all(palaceIds.map(async (palaceId): Promise<(PalaceExportSection & { editorDoc: unknown }) | null> => {
      try {
        const [editor, questions] = await Promise.all([
          getPalaceEditorApi(palaceId),
          attackPack ? Promise.resolve({ items: [] }) : getPalaceQuizQuestionsApi(palaceId),
        ])
        const title = editor.palace?.title ?? ''
        return {
          palaceId,
          title,
          outline: attackPack ? '' : buildMindMapOutlineText(editor.editor_doc, { title }),
          editorDoc: editor.editor_doc,
          questions: questions.items ?? [],
        }
      } catch (error) {
        if (attackPack) throw error
        return null
      }
    }))
    const palaces = loaded.filter((section) => section != null)
    return { palaces, missing: palaceIds.length - palaces.length }
  }, [])

  const exportWrongQuestions = useCallback(async (
    wrongQuestions: readonly PalaceQuizQuestion[],
    mode: WrongQuestionsExportMode,
    questionStates?: Readonly<Record<number, QuizRuntimeState>>,
    fallbackPalaceId?: number | null,
  ) => {
    if (wrongQuestions.length === 0) {
      toast.info('本轮还没有答错的题。')
      return
    }
    if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
      toast.error('当前环境不支持写入剪贴板。')
      return
    }

    const requestId = requestRef.current + 1
    requestRef.current = requestId
    setExporting(mode)
    try {
      let text = buildWrongQuestionsText(wrongQuestions)
      let missingPalaces = 0
      if (mode === 'attack-pack') {
        const responses = await Promise.all(wrongQuestions.map((question) => listQuestionNodeBindingsApi(question.id)))
        const bindings = responses.flatMap((response) => response.items)
        const palaceIds = [...new Set(wrongQuestions.flatMap((question) => (
          resolveAttackBindings(question, bindings, fallbackPalaceId).map((binding) => binding.palaceId)
        )))].sort((a, b) => a - b)
        const { palaces } = await loadPalaceSections(palaceIds, true)
        text = buildWrongQuestionsAttackText({ questions: wrongQuestions, palaces, bindings, questionStates: questionStates ?? {}, fallbackPalaceId })
      } else if (mode === 'with-palaces') {
        const palaceIds = [...new Set(wrongQuestions.map((question) => question.palace_id)
          .filter((id): id is number => Number.isInteger(id) && id! > 0))]
        const { palaces, missing } = await loadPalaceSections(palaceIds)
        missingPalaces = missing
        text = buildWrongQuestionsWithPalacesText({ wrongQuestions, palaces, questionStates })
      }
      if (requestRef.current !== requestId) return
      await navigator.clipboard.writeText(text)
      if (requestRef.current !== requestId) return
      if (missingPalaces > 0) {
        toast.warning(
          `已复制 ${wrongQuestions.length} 道错题；有 ${missingPalaces} 个宫殿的资料没取到。`,
        )
      } else if (mode === 'attack-pack') {
        toast.success(`已复制 ${wrongQuestions.length} 道题的错题攻坚包。`)
      } else if (mode === 'with-palaces') {
        toast.success(`已复制 ${wrongQuestions.length} 道错题，以及涉及宫殿的脑图与全部题目。`)
      } else {
        toast.success(`已复制 ${wrongQuestions.length} 道错题，含题干、答案与解析。`)
      }
    } catch (error) {
      if (requestRef.current !== requestId) return
      toast.error(error instanceof Error ? error.message : '导出错题失败。')
    } finally {
      if (requestRef.current === requestId) setExporting(null)
    }
  }, [loadPalaceSections])

  return { exporting, exportWrongQuestions }
}
