import { getPalaceEditorApi } from '@/modules/content/public'
import { getPalaceQuizQuestionsApi, listQuestionNodeBindingsApi, type QuizRuntimeState } from '@/modules/quiz/public'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import { buildMindMapOutlineText } from '@/shared/lib/mindMapOutlineText'
import { buildTieredRemediationPackText, resolveAttackBindings, resolveAttackBindingSourceId } from '@/widgets/quiz-wrong-export/exportWrongQuestionsText'
import type { TieredRemediationExportOptions } from '@/widgets/quiz-wrong-export/useExportWrongQuestions'

export async function buildAttackPackText(
  questions: readonly PalaceQuizQuestion[],
  questionStates: Readonly<Record<number, QuizRuntimeState>>,
  fallbackPalaceId: number | null,
  options: TieredRemediationExportOptions,
): Promise<string> {
  const scope = options.packConfig?.materialScope ?? 'wrong_with_mindmap'
  const bindingQueryIds = scope === 'wrong_only'
    ? []
    : [...new Set(
        questions
          .map((q) => resolveAttackBindingSourceId(q))
          .filter((id): id is number => id != null && id > 0),
      )]
  const bindings = scope === 'wrong_only'
    ? []
    : (await Promise.all(bindingQueryIds.map((id) => listQuestionNodeBindingsApi(id)))).flatMap((r) => r.items)
  const palaceIds = scope === 'wrong_only' ? [] : [...new Set(questions.flatMap((q) =>
    resolveAttackBindings(q, bindings, fallbackPalaceId).map((b) => b.palaceId),
  ))]
  const palaces = await Promise.all(palaceIds.map(async (palaceId) => {
    const [editor, bank] = await Promise.all([
      getPalaceEditorApi(palaceId),
      scope === 'wrong_with_full_palace' ? getPalaceQuizQuestionsApi(palaceId) : Promise.resolve({ items: [] }),
    ])
    const title = editor.palace?.title ?? ''
    return { palaceId, title, editorDoc: editor.editor_doc,
      outline: scope === 'wrong_with_full_palace' ? buildMindMapOutlineText(editor.editor_doc, { title }) : '',
      questions: bank.items ?? [] }
  }))
  return buildTieredRemediationPackText({ ...options, questions, questionStates, fallbackPalaceId, bindings, palaces })
}
