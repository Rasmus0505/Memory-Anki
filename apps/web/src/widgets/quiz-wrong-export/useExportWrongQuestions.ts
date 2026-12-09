import { useCallback, useRef, useState } from 'react'
import { getPalaceEditorApi } from '@/modules/content/public'
import { getPalaceQuizQuestionsApi, listQuestionNodeBindingsApi, type QuizRuntimeState } from '@/modules/quiz/public'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import { toast } from '@/shared/feedback/toast'
import { buildMindMapOutlineText } from '@/shared/lib/mindMapOutlineText'
import {
  buildWrongQuestionsText,
  buildWrongQuestionsWithPalacesText,
  buildTieredRemediationPackText,
  resolveAttackBindings,
  resolveAttackBindingSourceId,
  type PalaceExportSection,
} from './exportWrongQuestionsText'
import type { AttackPackConfig, LearnerLocation } from './attackPackConfig'
import type { RemediationDiagnosisEntry } from './diagnosisMemory'
import type {
  PriorRoundWrongRecord,
  RemediationPromptStrategy,
  UnitDiagnosisContext,
} from './remediationPrompts'

export type WrongQuestionsExportMode = 'wrong-only' | 'with-palaces' | 'attack-pack'

export interface TieredRemediationExportOptions {
  strategy: RemediationPromptStrategy
  roundNumber: number
  unitDiagnoses?: readonly UnitDiagnosisContext[]
  priorRoundWrongs?: readonly PriorRoundWrongRecord[]
  diagnosisEntries?: readonly RemediationDiagnosisEntry[]
  packConfig?: Partial<AttackPackConfig>
  /** 学科 › 章节 › 宫殿：让 AI 知道在哪门课哪一章命题 */
  learnerLocation?: LearnerLocation
  /** 原题与已经出过的补漏题的题干：告诉 AI 别再出一样的 */
  existingStems?: readonly string[]
  blueprintDirective?: string
  /** 多宫殿分摊后的当前任务总上限覆盖值 */
  totalCapOverride?: number | null
}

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
    remediationOptions?: TieredRemediationExportOptions,
  ) => {
    if (wrongQuestions.length === 0) {
      toast.info('本轮还没有答错的题。')
      return false
    }
    if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
      toast.error('当前环境不支持写入剪贴板。')
      return false
    }

    const requestId = requestRef.current + 1
    requestRef.current = requestId
    setExporting(mode)
    try {
      let text = buildWrongQuestionsText(wrongQuestions)
      let missingPalaces = 0
      if (mode === 'attack-pack') {
        const materialScope = remediationOptions?.packConfig?.materialScope ?? 'wrong_with_mindmap'
        if (materialScope === 'wrong_only') {
          text = buildTieredRemediationPackText({
            strategy: remediationOptions?.strategy ?? 'adaptive_tiered',
            roundNumber: remediationOptions?.roundNumber ?? 1,
            unitDiagnoses: remediationOptions?.unitDiagnoses,
            priorRoundWrongs: remediationOptions?.priorRoundWrongs,
            diagnosisEntries: remediationOptions?.diagnosisEntries,
            questions: wrongQuestions,
            palaces: [],
            bindings: [],
            questionStates: questionStates ?? {},
            fallbackPalaceId,
            packConfig: remediationOptions?.packConfig,
          })
        } else {
          const bindingQueryIds = [...new Set(
            wrongQuestions
              .map((question) => resolveAttackBindingSourceId(question))
              .filter((id): id is number => id != null && id > 0),
          )]
          const responses = await Promise.all(bindingQueryIds.map((id) => listQuestionNodeBindingsApi(id)))
          const bindings = responses.flatMap((response) => response.items)
          const palaceIds = [...new Set(wrongQuestions.flatMap((question) => (
            resolveAttackBindings(question, bindings, fallbackPalaceId).map((binding) => binding.palaceId)
          )))].sort((a, b) => a - b)
          const { palaces } = await loadPalaceSections(
            palaceIds,
            materialScope !== 'wrong_with_full_palace',
          )
          text = buildTieredRemediationPackText({
            strategy: remediationOptions?.strategy ?? 'adaptive_tiered',
            roundNumber: remediationOptions?.roundNumber ?? 1,
            unitDiagnoses: remediationOptions?.unitDiagnoses,
            priorRoundWrongs: remediationOptions?.priorRoundWrongs,
            diagnosisEntries: remediationOptions?.diagnosisEntries,
            questions: wrongQuestions,
            palaces,
            bindings,
            questionStates: questionStates ?? {},
            fallbackPalaceId,
            packConfig: remediationOptions?.packConfig,
          })
        }
      } else if (mode === 'with-palaces') {
        const palaceIds = [...new Set(wrongQuestions.map((question) => question.palace_id)
          .filter((id): id is number => Number.isInteger(id) && id! > 0))]
        const { palaces, missing } = await loadPalaceSections(palaceIds)
        missingPalaces = missing
        text = buildWrongQuestionsWithPalacesText({ wrongQuestions, palaces, questionStates })
      }
      if (requestRef.current !== requestId) return false
      await navigator.clipboard.writeText(text)
      if (requestRef.current !== requestId) return false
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
      return true
    } catch (error) {
      if (requestRef.current !== requestId) return false
      toast.error(error instanceof Error ? error.message : '导出错题失败。')
      return false
    } finally {
      if (requestRef.current === requestId) setExporting(null)
    }
  }, [loadPalaceSections])

  return { exporting, exportWrongQuestions }
}
