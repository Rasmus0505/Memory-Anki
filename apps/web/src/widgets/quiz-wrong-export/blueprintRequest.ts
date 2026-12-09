import { getPalaceEditorApi } from '@/modules/content/public'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import { buildMindMapOutlineText } from '@/shared/lib/mindMapOutlineText'
import type { BlueprintRequest } from './useBlueprint'

function optionText(question: PalaceQuizQuestion, optionId: unknown): string {
  if (typeof optionId !== 'string' || !optionId) return ''
  const option = (question.options ?? []).find((item) => item.id === optionId)
  return String(option?.text ?? '').trim()
}

function correctOptionId(question: PalaceQuizQuestion): string {
  const payload = question.answer_payload as Record<string, unknown> | null | undefined
  const id = payload?.correct_option_id ?? payload?.correctOptionId
  if (Array.isArray(id)) return String(id[0] ?? '')
  return typeof id === 'string' ? id : ''
}

/**
 * 把「这道错题 + 它的导图」整理成蓝图请求。
 *
 * 导图必须完整：考点的干扰项要靠 AI 从导图的相邻节点里取，只给一截大纲它就只能瞎编。
 */
export async function buildBlueprintRequest(args: {
  question: PalaceQuizQuestion
  palaceId: number
  palaceTitle: string
  subject: string
  chapter: string
  selectedOptionId?: string | null
  wrongHistory?: readonly string[]
  exactPoints?: number | null
  maxPoints?: number | null
}): Promise<BlueprintRequest> {
  const { question, palaceId } = args
  const editor = await getPalaceEditorApi(palaceId)
  const outline = buildMindMapOutlineText(editor.editor_doc, { title: args.palaceTitle })

  return {
    subject: args.subject,
    chapter: args.chapter,
    palaceTitle: args.palaceTitle,
    outline,
    wrongStem: question.stem,
    options: question.options ?? [],
    selectedText: optionText(question, args.selectedOptionId) || String(args.selectedOptionId ?? ''),
    correctText: optionText(question, correctOptionId(question)),
    wrongHistory: args.wrongHistory,
    exactPoints: args.exactPoints,
    maxPoints: args.maxPoints,
  }
}
