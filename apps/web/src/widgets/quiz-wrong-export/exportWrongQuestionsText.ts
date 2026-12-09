import { buildQuizQuestionCopyBlock, type QuizRuntimeState } from '@/modules/quiz/public'
import { formatQuizAnswerInfo } from './quizAnswerCopyText'
import type { AttackPackConfig, LearnerLocation } from './attackPackConfig'
import type { RemediationDiagnosisEntry } from './diagnosisMemory'
import {
  buildRemediationPromptHeader,
  type ExamExemplar,
  type PriorRoundWrongRecord,
  type RemediationPromptStrategy,
  type UnitDiagnosisContext,
  type WrongAttemptRecord,
} from './remediationPrompts'
import type { PalaceQuizQuestion, QuizNodeBindingEdge } from '@/shared/api/contracts'
import { buildMindMapOutlineText } from '@/shared/lib/mindMapOutlineText'
import { stripMindMapHtml } from '@/shared/lib/mindmapRichText'

/** AI 生成的题不作为真题范本；手动录入、视觉/PDF导入与人工校对真题均可作为范本。 */
function isNonAiExemplarSource(sourceKind: string): boolean {
  if (!sourceKind) return true
  if (sourceKind.startsWith('ai_') || sourceKind.includes('remediation')) return false
  return true
}

function answerLabel(question: PalaceQuizQuestion): string {
  const payload = question.answer_payload as Record<string, unknown> | null | undefined
  const multi = payload?.correct_option_ids ?? payload?.correctOptionIds
  if (Array.isArray(multi) && multi.length > 0) return multi.join('、')
  const single = payload?.correct_option_id ?? payload?.correctOptionId
  if (Array.isArray(single)) return single.join('、')
  if (typeof single === 'string') return single
  const reference = payload?.reference_answer
  return typeof reference === 'string' ? reference.slice(0, 120) : ''
}

function extractCjkBigrams(text: string): Set<string> {
  const clean = text.replace(/[^\u4e00-\u9fffA-Za-z0-9]/g, '')
  const set = new Set<string>()
  for (let i = 0; i < clean.length - 1; i += 1) {
    set.add(clean.slice(i, i + 2))
  }
  return set
}

/**
 * 从这些宫殿里挑几道真题当范本：优先挑与本次错题知识点相近、有逐项排错解析、
 * 带真题/权威题库标记的标准 4 选项真题，排除当前错题本身与 AI 生成题。
 */
export function pickExamExemplars(
  palaces: readonly AttackPalaceSection[],
  limit = 4,
  options?: { excludeIds?: ReadonlySet<number>; referenceText?: string },
): ExamExemplar[] {
  const seen = new Set<string>()
  const excludeIds = options?.excludeIds
  const refBigrams = options?.referenceText ? extractCjkBigrams(options.referenceText) : null
  const scored: Array<{ score: number; exemplar: ExamExemplar }> = []
  for (const palace of palaces) {
    for (const question of palace.questions ?? []) {
      if (excludeIds?.has(question.id)) continue
      const kind = String(question.source_meta?.source_kind || '').trim()
      if (!isNonAiExemplarSource(kind)) continue
      if (question.question_type !== 'multiple_choice') continue
      const stem = question.stem.trim()
      if (!stem || seen.has(stem)) continue
      seen.add(stem)
      const analysis = (question.analysis || '').trim()
      const opts = question.options ?? []
      if (opts.length < 3) continue
      let relevance = 0
      if (refBigrams && refBigrams.size > 0) {
        const qBigrams = extractCjkBigrams(`${stem} ${opts.map((o) => o.text).join(' ')}`)
        let overlap = 0
        qBigrams.forEach((bg) => { if (refBigrams.has(bg)) overlap += 1 })
        relevance = Math.min(4, Math.floor(overlap / 3))
      }
      const realExamTag = /(真题|311|333|1000题|拆真题|肖秀荣|腿姐)/.test(stem) ? 2 : 0
      scored.push({
        score: relevance + realExamTag + (analysis.length > 80 ? 2 : analysis.length > 20 ? 1 : 0) + (opts.length === 4 ? 1 : 0),
        exemplar: {
          stem,
          options: opts.map((option) => ({ id: option.id, text: option.text })),
          answer: answerLabel(question),
          analysis,
        },
      })
    }
  }
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((item) => item.exemplar)
}

/**
 * 导出错题 puts this round's wrong questions on the clipboard, optionally with
 * the full palace behind them. The shape mirrors 复制题目 — numbered stem,
 * options, answer, 解析 — so both copy actions read the same way when pasted
 * into notes or an AI chat.
 */
export interface PalaceExportSection {
  palaceId: number
  title: string
  /** Plain-text mind map outline; empty when the palace has no document. */
  outline: string
  /** Every question in the palace bank, not only the round's wrong ones. */
  questions: readonly PalaceQuizQuestion[]
}

export interface AttackPalaceSection {
  palaceId: number
  title: string
  editorDoc: unknown
  questions?: readonly PalaceQuizQuestion[]
}

type RemediationMetaHint = {
  rootSourceId?: number | null
  derivedFromQuestionId?: number | null
  targetNodeId?: string | null
  palaceId?: number | null
}

function getRemediationMetaHint(question: PalaceQuizQuestion): RemediationMetaHint | undefined {
  return (question as PalaceQuizQuestion & { remediationMeta?: RemediationMetaHint }).remediationMeta
}

export function resolveAttackBindingSourceId(question: PalaceQuizQuestion): number | null {
  if (question.id > 0) return question.id
  const meta = getRemediationMetaHint(question)
  if (meta?.rootSourceId && meta.rootSourceId > 0) return meta.rootSourceId
  if (meta?.derivedFromQuestionId && meta.derivedFromQuestionId > 0) return meta.derivedFromQuestionId
  const sourceDerived = question.source_meta?.derived_from_question_id
  if (typeof sourceDerived === 'number' && sourceDerived > 0) return sourceDerived
  return null
}

export function resolveAttackBindings(question: PalaceQuizQuestion, bindings: readonly QuizNodeBindingEdge[], fallbackPalaceId?: number | null) {
  const sourceId = resolveAttackBindingSourceId(question)
  const matched = bindings.filter(
    (binding) => binding.question_id === question.id || (sourceId != null && binding.question_id === sourceId),
  )
  if (!matched.length) {
    if (question.id < 0) {
      const meta = getRemediationMetaHint(question)
      const palaceId = meta?.palaceId ?? question.palace_id ?? fallbackPalaceId
      if (Number.isInteger(palaceId) && palaceId! > 0) {
        return [{ palaceId: palaceId as number, nodeId: (meta?.targetNodeId || 'root').trim() || 'root' }]
      }
    }
    throw new Error(`题目 ${question.id} 缺少真实节点绑定，未复制。`)
  }
  return matched.map((binding) => {
    const palaceId = binding.target_palace_id ?? binding.palace_id ?? question.palace_id ?? fallbackPalaceId
    if (!Number.isInteger(palaceId) || palaceId! <= 0) throw new Error(`题目 ${question.id} 无法确定绑定宫殿，未复制。`)
    if (typeof binding.node_uid !== 'string' || !binding.node_uid.trim()) throw new Error(`题目 ${question.id} 的绑定缺少真实节点 ID，未复制。`)
    return { palaceId: palaceId as number, nodeId: binding.node_uid }
  }).sort((a, b) => a.palaceId - b.palaceId || (a.nodeId < b.nodeId ? -1 : a.nodeId > b.nodeId ? 1 : 0))
}

export function buildTieredRemediationPackText({
  strategy,
  roundNumber,
  unitDiagnoses = [],
  priorRoundWrongs = [],
  diagnosisEntries = [],
  questions,
  palaces,
  bindings,
  questionStates,
  fallbackPalaceId,
  packConfig,
  learnerLocation,
  existingStems = [],
  wrongHistory = {},
  blueprintDirective = '',
  totalCapOverride,
}: {
  strategy: RemediationPromptStrategy
  roundNumber: number
  unitDiagnoses?: readonly UnitDiagnosisContext[]
  priorRoundWrongs?: readonly PriorRoundWrongRecord[]
  diagnosisEntries?: readonly RemediationDiagnosisEntry[]
  questions: readonly PalaceQuizQuestion[]
  palaces: readonly AttackPalaceSection[]
  bindings: readonly QuizNodeBindingEdge[]
  questionStates: Readonly<Record<number, QuizRuntimeState>>
  fallbackPalaceId?: number | null
  packConfig?: Partial<AttackPackConfig>
  learnerLocation?: LearnerLocation
  existingStems?: readonly string[]
  /** 每道题最近几次做错的记录（来自 /quiz-remediation/wrong-history） */
  wrongHistory?: Readonly<Record<string, readonly WrongAttemptRecord[]>>
  /** 学习者确认过的命题蓝图（renderBlueprintDirective 的结果） */
  blueprintDirective?: string
  /** 多宫殿分摊后的当前任务总上限覆盖值 */
  totalCapOverride?: number | null
}) {
  const materialScope = packConfig?.materialScope ?? 'wrong_with_mindmap'
  const includeAnswerInfo = packConfig?.includeAnswerInfo ?? true
  const includeMindmap = materialScope !== 'wrong_only'
  const nodes = new Map<number, Map<string, string>>()
  const outlines = includeMindmap
    ? palaces.map((palace) => {
        const outline = buildMindMapOutlineText(palace.editorDoc, { title: palace.title, includeNodeIds: false })
        const nodeNames = new Map<string, string>()
        const doc = typeof palace.editorDoc === 'string' ? JSON.parse(palace.editorDoc) : palace.editorDoc
        if (!doc?.root) throw new Error(`宫殿 ${palace.palaceId} 缺少完整导图，未复制。`)
        const walk = (node: { data?: Record<string, unknown>; children?: unknown }) => {
          const id = (node.data?.uid || node.data?.memoryAnkiId) as string
          if (!id) throw new Error(`宫殿 ${palace.palaceId} 的导图节点缺少 ID，未复制。`)
          if (nodeNames.has(id)) throw new Error(`宫殿 ${palace.palaceId} 存在重复节点 ID：${id}，未复制。`)
          nodeNames.set(id, stripMindMapHtml(node.data?.text).replace(/\s*\n\s*/g, ' ').trim())
          if (Array.isArray(node.children)) node.children.forEach((child) => { if (child && typeof child === 'object') walk(child) })
        }
        walk(doc.root)
        nodes.set(palace.palaceId, nodeNames)
        return `宫殿：${palace.title || palace.palaceId}\n${outline}`
      })
    : []

  const details = questions.map((question, index) => {
    let boundNodes: Array<{ palace_id: number; node_id: string; node_name: string }>
    if (includeMindmap) {
      boundNodes = resolveAttackBindings(question, bindings, fallbackPalaceId).map(({ palaceId, nodeId }) => {
        const nodeNames = nodes.get(palaceId)
        if (!nodeNames?.has(nodeId)) {
          if (question.id < 0) {
            return { palace_id: palaceId, node_id: nodeId, node_name: '导图节点' }
          }
          throw new Error(`题目 ${question.id} 的绑定节点 ${nodeId} 不在宫殿 ${palaceId} 的完整导图中，未复制。`)
        }
        return { palace_id: palaceId, node_id: nodeId, node_name: nodeNames.get(nodeId) || '导图节点' }
      })
    } else {
      const matched = bindings.filter((b) => b.question_id === question.id && b.node_uid)
      if (matched.length > 0) {
        boundNodes = matched.map((b) => ({
          palace_id: b.palace_id ?? question.palace_id ?? fallbackPalaceId ?? 0,
          node_id: b.node_uid,
          node_name: '导图节点',
        }))
      } else {
        boundNodes = [{
          palace_id: question.palace_id ?? fallbackPalaceId ?? 0,
          node_id: 'root',
          node_name: '导图节点',
        }]
      }
    }
    return [
      `original_question_id: ${question.id}`,
      `知识点：${[...new Set(boundNodes.map((node) => node.node_name))].join("；")}`,
      buildQuizQuestionCopyBlock(question, index),
      ...(includeAnswerInfo ? [formatQuizAnswerInfo(question, questionStates[question.id])] : []),
    ].join('\n')
  })

  const fullBankSections = materialScope === 'wrong_with_full_palace'
    ? palaces
        .filter((palace) => (palace.questions?.length ?? 0) > 0)
        .map((palace) => {
          const bank = (palace.questions ?? [])
            .map((q, idx) => buildQuizQuestionCopyBlock(q, idx))
            .join('\n\n')
          return `宫殿：${palace.title || palace.palaceId}（共 ${palace.questions?.length ?? 0} 题）\n\n${bank}`
        })
    : []

  const promptHeader = buildRemediationPromptHeader({
    strategy,
    roundNumber,
    unitDiagnoses,
    priorRoundWrongs,
    diagnosisEntries,
    packConfig,
    learnerLocation,
    existingStems,
    examExemplars: pickExamExemplars(palaces, 4, {
      excludeIds: new Set(questions.map((question) => question.id)),
      referenceText: questions.map((question) => question.stem).join(' '),
    }),
    wrongHistory,
    wrongQuestionIds: questions.map((question) => question.id).filter((id) => id > 0),
    blueprintDirective,
    sourceCount: questions.length,
    totalCapOverride,
  })
  return [
    ...(promptHeader ? [promptHeader] : []),
    ...(outlines.length > 0 ? ['【完整知识思维导图】', ...outlines] : []),
    ...(fullBankSections.length > 0 ? ['【涉及宫殿已有题库（请勿重复原题）】', ...fullBankSections] : []),
    '【错题与当次作答记录】',
    ...details,
  ].join('\n\n')
}

const SECTION_SEPARATOR = '\n\n────────\n\n'

function palaceTitle(section: PalaceExportSection) {
  return section.title.trim() || `宫殿 ${section.palaceId}`
}

function markWrongBlock(question: PalaceQuizQuestion, index: number, wrongIds: ReadonlySet<number>) {
  const block = buildQuizQuestionCopyBlock(question, index)
  if (!wrongIds.has(question.id)) return block
  const [firstLine, ...rest] = block.split('\n')
  return [`${firstLine}（本轮答错）`, ...rest].join('\n')
}

export function buildWrongQuestionsText(wrongQuestions: readonly PalaceQuizQuestion[]) {
  return [
    `本轮错题（${wrongQuestions.length} 道）`,
    ...wrongQuestions.map((question, index) => buildQuizQuestionCopyBlock(question, index)),
  ].join('\n\n')
}

export function buildWrongQuestionsWithPalacesText({
  wrongQuestions,
  palaces,
  questionStates,
}: {
  wrongQuestions: readonly PalaceQuizQuestion[]
  palaces: readonly PalaceExportSection[]
  questionStates?: Readonly<Record<number, QuizRuntimeState>>
}) {
  const wrongIds = new Set(wrongQuestions.map((question) => question.id))
  const sections = [questionStates
    ? [`本轮错题（${wrongQuestions.length} 道）`, ...wrongQuestions.map((question, index) => (
      `${buildQuizQuestionCopyBlock(question, index)}\n${formatQuizAnswerInfo(question, questionStates[question.id])}`
    ))].join('\n\n')
    : buildWrongQuestionsText(wrongQuestions)]

  for (const palace of palaces) {
    const lines = [`宫殿：${palaceTitle(palace)}`]
    const outline = palace.outline.trim()
    if (outline) lines.push('', '脑图', outline)
    if (palace.questions.length > 0) {
      lines.push('', `全部题目（${palace.questions.length} 道）`)
      for (const [index, question] of palace.questions.entries()) {
        const block = markWrongBlock(question, index, wrongIds)
        lines.push('', questionStates && questionStates[question.id]
          ? `${block}\n${formatQuizAnswerInfo(question, questionStates[question.id])}`
          : block)
      }
    }
    sections.push(lines.join('\n'))
  }

  return sections.join(SECTION_SEPARATOR)
}
