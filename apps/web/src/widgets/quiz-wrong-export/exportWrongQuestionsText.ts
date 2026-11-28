import { buildQuizQuestionCopyBlock, type QuizRuntimeState } from '@/modules/quiz/public'
import { formatQuizAnswerInfo } from './quizAnswerCopyText'
import type { PalaceQuizQuestion, QuizNodeBindingEdge } from '@/shared/api/contracts'
import { buildMindMapOutlineText } from '@/shared/lib/mindMapOutlineText'
import { stripMindMapHtml } from '@/shared/lib/mindmapRichText'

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

export const WRONG_QUESTIONS_ATTACK_PROMPT = `你是一位拥有 15 年命题经验的中国教育学考研（333 教育综合 / 311 教育学专业基础）核心命题专家。
下方提供了我当前正在复习的一座「完整知识思维导图」以及我刚刚做错的「错题与错选记录」。

请你针对我的每一道错题，生成 1~2 道高质量的【攻坚变式选择题】（以单选为主，必要时可出多选），帮我彻底打穿薄弱点。

【严苛命题铁律】
1. 严禁出低智送分题：禁止直接照抄导图原文抠字填空（如“XXX 的定义是什么”）。
2. 锚定整图制造高混淆干扰项：必须通读下方完整思维导图，刻意抽取同一导图中的【兄弟节点、相近人物、易混流派或对立观点】作为错误干扰项，精准复现考研真题的挖坑方式。
3. 强制考研真题题型变形：优先采用【教育教学情境案例应用题】、【古文/原著经典引文理解题】、【因果/历史背景反向推理题】或【双概念对比辨析题】。
4. 精准狙击我的错因：重点看我“刚才选错的选项”，专门针对我混淆的两个知识点进行区分命题，并在解析里用一句话点破“为什么选错的那个不是正确答案”。
5. 严格遵守输出格式：只输出一个合法的 JSON 数组（可用 \`\`\`json 包裹），不要输出任何额外寒暄文字。\`target_node_id\` 和 \`derived_from_question_id\` 必须原样抄自下方错题数据，绝不可篡改或编造。

【目标 JSON 数组格式】
[
  {
    "target_node_id": "原错题绑定的 node_id（原样抄写）",
    "derived_from_question_id": "原错题的 original_question_id（原样抄写）",
    "question_type": "single_choice",
    "stem": "题干正文（清晰完整，不带冗余出处前缀）",
    "options": [
      { "key": "A", "text": "选项 A 内容" },
      { "key": "B", "text": "选项 B 内容" },
      { "key": "C", "text": "选项 C 内容" },
      { "key": "D", "text": "选项 D 内容" }
    ],
    "answer": ["B"],
    "explanation": "【考点定位】... 【错因拆解】... 【干扰项排除】..."
  }
]`

export interface AttackPalaceSection {
  palaceId: number
  title: string
  editorDoc: unknown
}

export function resolveAttackBindings(question: PalaceQuizQuestion, bindings: readonly QuizNodeBindingEdge[], fallbackPalaceId?: number | null) {
  const matched = bindings.filter((binding) => binding.question_id === question.id)
  if (!matched.length) throw new Error(`题目 ${question.id} 缺少真实节点绑定，未复制。`)
  return matched.map((binding) => {
    const palaceId = binding.target_palace_id ?? binding.palace_id ?? question.palace_id ?? fallbackPalaceId
    if (!Number.isInteger(palaceId) || palaceId! <= 0) throw new Error(`题目 ${question.id} 无法确定绑定宫殿，未复制。`)
    if (typeof binding.node_uid !== 'string' || !binding.node_uid.trim()) throw new Error(`题目 ${question.id} 的绑定缺少真实节点 ID，未复制。`)
    return { palaceId: palaceId as number, nodeId: binding.node_uid }
  }).sort((a, b) => a.palaceId - b.palaceId || (a.nodeId < b.nodeId ? -1 : a.nodeId > b.nodeId ? 1 : 0))
}

export function buildWrongQuestionsAttackText({ questions, palaces, bindings, questionStates, fallbackPalaceId }: {
  questions: readonly PalaceQuizQuestion[]
  palaces: readonly AttackPalaceSection[]
  bindings: readonly QuizNodeBindingEdge[]
  questionStates: Readonly<Record<number, QuizRuntimeState>>
  fallbackPalaceId?: number | null
}) {
  const nodes = new Map<number, Map<string, string>>()
  const outlines = palaces.map((palace) => {
    const outline = buildMindMapOutlineText(palace.editorDoc, { title: palace.title, includeNodeIds: true })
    const nodeNames = new Map<string, string>()
    const doc = typeof palace.editorDoc === 'string' ? JSON.parse(palace.editorDoc) : palace.editorDoc
    const walk = (node: { data?: Record<string, unknown>; children?: unknown }) => {
      const id = (node.data?.uid || node.data?.memoryAnkiId) as string
      if (nodeNames.has(id)) throw new Error(`宫殿 ${palace.palaceId} 存在重复节点 ID：${id}，未复制。`)
      nodeNames.set(id, stripMindMapHtml(node.data?.text).replace(/\s*\n\s*/g, ' ').trim())
      if (Array.isArray(node.children)) node.children.forEach((child) => { if (child && typeof child === 'object') walk(child) })
    }
    walk(doc.root)
    nodes.set(palace.palaceId, nodeNames)
    return `宫殿：${palace.title || palace.palaceId}（palace_id: ${palace.palaceId}）\n${outline}`
  })
  const details = questions.map((question, index) => {
    const boundNodes = resolveAttackBindings(question, bindings, fallbackPalaceId).map(({ palaceId, nodeId }) => {
      const nodeNames = nodes.get(palaceId)
      if (!nodeNames?.has(nodeId)) throw new Error(`题目 ${question.id} 的绑定节点 ${nodeId} 不在宫殿 ${palaceId} 的完整导图中，未复制。`)
      return { palace_id: palaceId, node_id: nodeId, node_name: nodeNames.get(nodeId)! }
    })
    const target = boundNodes[0]
    return [
      `original_question_id: ${question.id}`,
      `target_node_id: ${target.node_id}`,
      `target_node_name: ${JSON.stringify(target.node_name)}`,
      `全部绑定节点: ${JSON.stringify(boundNodes)}`,
      buildQuizQuestionCopyBlock(question, index),
      formatQuizAnswerInfo(question, questionStates[question.id]),
    ].join('\n')
  })
  return [WRONG_QUESTIONS_ATTACK_PROMPT, '【完整知识思维导图】', ...outlines, '【错题与当次作答记录】', ...details].join('\n\n')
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
