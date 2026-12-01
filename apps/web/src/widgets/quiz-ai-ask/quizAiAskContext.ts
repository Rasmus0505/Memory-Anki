import { getPalaceEditorApi } from '@/modules/content/public'
import { buildQuizQuestionCopyBlock, type QuizRuntimeState } from '@/modules/quiz/public'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import { buildMindMapOutlineText } from '@/shared/lib/mindMapOutlineText'
import { formatQuizAnswerInfo } from '@/widgets/quiz-wrong-export/quizAnswerCopyText'
import type { QuizAiAttachmentPayload } from './quizAiAskApi'

/** The question the learner is looking at when they tap 「AI 问」. */
export interface QuizAiAskTarget {
  question: PalaceQuizQuestion
  state?: QuizRuntimeState
  palaceId: number | null
  palaceTitle?: string
  /**
   * The question's id in the question bank. AI 补漏 / 预习 questions only live
   * in this round (negative or temporary ids): history still keeps them, but
   * 「追加到解析」 is not offered because there is no bank row to write to.
   */
  bankQuestionId: number | null
}

export function bankQuestionIdOf(question: PalaceQuizQuestion | null | undefined): number | null {
  return question && Number.isInteger(question.id) && question.id > 0 ? question.id : null
}

/**
 * 题目+选项 block sent to the AI: stem, options, correct answer, 解析 and the
 * learner's own answer, in the same plain-text shape as 「复制题目」.
 */
export function buildQuestionAttachment(target: QuizAiAskTarget): QuizAiAttachmentPayload {
  const lines: string[] = []
  if (target.palaceTitle) lines.push(`所属宫殿：${target.palaceTitle}`)
  lines.push(buildQuizQuestionCopyBlock(target.question, 0))
  lines.push(formatQuizAnswerInfo(target.question, target.state).replace(/^ {3}/gm, ''))
  return { kind: 'question', label: '题目+选项', text: lines.join('\n') }
}

const OUTLINE_TTL_MS = 5 * 60_000
const outlineCache = new Map<number, { at: number; title: string; text: string }>()

/** 宫殿导图 as an indented outline; cached for a few minutes per palace. */
export async function loadMindMapAttachment(palaceId: number): Promise<QuizAiAttachmentPayload> {
  const cached = outlineCache.get(palaceId)
  if (cached && Date.now() - cached.at < OUTLINE_TTL_MS) {
    return { kind: 'mindmap', label: `宫殿导图：${cached.title}`, text: cached.text }
  }
  const response = await getPalaceEditorApi(palaceId)
  const title = response.palace?.title ?? ''
  const text = buildMindMapOutlineText(response.editor_doc, { title })
  if (!text.trim()) throw new Error('这个宫殿还没有导图内容，可以先关掉「附带导图」再问。')
  outlineCache.set(palaceId, { at: Date.now(), title, text })
  return { kind: 'mindmap', label: `宫殿导图：${title || `宫殿 ${palaceId}`}`, text }
}

export interface QuizAiQuickPrompt {
  label: string
  text: string
}

/** One-tap questions above the input; phone users rarely want to type. */
export function quickPromptsFor(target: QuizAiAskTarget | null, withMindmap: boolean): QuizAiQuickPrompt[] {
  const state = target?.state
  const wrong = state?.resolved === true && state.correct === false
  const type = target?.question.question_type
  const prompts: QuizAiQuickPrompt[] = []
  if (wrong) prompts.push({ label: '我错在哪', text: '我这道题答错了，帮我分析错在哪一步、为什么会这样想，以及下次怎么避免。' })
  prompts.push({ label: '讲透这题', text: '用通俗的话讲清楚这道题考的是什么，以及正确答案为什么对。' })
  if (type === 'multiple_choice') prompts.push({ label: '其他选项错在哪', text: '逐个说明其他选项错在哪里，和正确选项怎么区分。' })
  prompts.push({ label: '记忆口诀', text: '帮我编一个好记的口诀或联想，让我记住这道题的关键点。' })
  prompts.push({ label: '举个例子', text: '举一个具体的例子或生活中的场景帮我理解。' })
  if (withMindmap) prompts.push({ label: '对应导图哪里', text: '这道题对应我导图里的哪些节点？帮我把它挂回导图的知识结构里。' })
  prompts.push({ label: '出道变式题', text: '出一道考同一知识点的变式题（附答案和解析），帮我检验是否真的懂了。' })
  return prompts
}
