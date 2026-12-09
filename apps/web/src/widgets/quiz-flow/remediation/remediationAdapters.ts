import type { QuizRuntimeState } from '@/modules/quiz/public'
import type { QuizFlowSession } from '@/modules/quiz-flow/public'
import type { FreestyleReviewUnitCard, PalaceQuizQuestion, QuizNodeBindingEdge } from '@/shared/api/contracts'
import type { QuizUnitBindingData } from '@/widgets/quiz-flow/shared-stage/quizUnitBindingData'
import { buildAttackPackText } from '@/widgets/quiz-flow/shared-stage/remediation/buildAutomaticAttackPack'
import { parseExternalAiRemediationJson, stripOptionLetter } from '@/widgets/quiz-flow/shared-stage/remediation/remediationJsonParser'
import { readAttackPackConfig, type LearnerLocation } from '@/widgets/quiz-wrong-export/attackPackConfig'
import {
  enforceRemediationCountLimit,
  resolveRemediationCountBudget,
  sanitizeRemediationCountLimit,
  toRemediationCountLimit,
  type RemediationCountLimit,
} from '@/widgets/quiz-wrong-export/remediationCountLimit'
import { REMEDIATION_PROMPT_STRATEGIES, type RemediationPromptStrategy } from '@/widgets/quiz-wrong-export/remediationPrompts'
import type { LegacyRemediationPayload } from './remediationApi'
import { lineageOf, type MainWrong, type PlannedJob, type RemediationDoc, type RemediationQuestion } from './remediationModel'

/**
 * 新会话数据 ↔ 旧的出题提示词与解析器（两者已在旧版跑通，只换数据来源）。
 */
export function unitCards(session: QuizFlowSession): FreestyleReviewUnitCard[] {
  const titles = new Map<number, string>()
  session.map.subjects.forEach((s) => s.chapters.forEach((c) => c.palaces.forEach((p) => titles.set(p.palace_id, p.title))))
  return session.map.units.map((unit) => ({
    id: `review_unit:${unit.unit_id}`,
    type: 'mindmap_branch',
    content_type: 'mindmap_branch',
    unit_id: unit.unit_id,
    unit_revision: 0,
    palace_id: unit.palace_id,
    palace_title: titles.get(unit.palace_id) ?? '',
    anchor_uid: unit.anchor_uid,
    context_path: [{ uid: unit.anchor_uid, text: unit.title }],
    node_uids: unit.node_uids,
    node_count: unit.node_uids.length,
  }))
}

export function bindingData(session: QuizFlowSession): QuizUnitBindingData {
  const bindings: QuizNodeBindingEdge[] = []
  for (const [qid, nodes] of Object.entries(session.map.question_nodes)) {
    const palaceId = session.question_palace_ids[qid]
    for (const node of nodes) {
      bindings.push({ question_id: Number(qid), node_uid: node, palace_id: palaceId, target_palace_id: palaceId } as QuizNodeBindingEdge)
    }
  }
  const roots: Record<number, string> = {}
  for (const [pid, uid] of Object.entries(session.map.roots)) roots[Number(pid)] = uid
  const members: Record<string, string[]> = {}
  for (const unit of session.map.units) members[unit.unit_id] = unit.node_uids
  return { bindings, roots, members }
}

/** 主线错题 → 链的根：属于哪个单元（没有单元的整宫题按宫殿）。 */
export function mainWrongList(session: QuizFlowSession, states: Readonly<Record<string, QuizRuntimeState>>): MainWrong[] {
  const unitOf = new Map<number, string>()
  for (const unit of session.map.units) for (const id of unit.question_ids) if (!unitOf.has(id)) unitOf.set(id, unit.unit_id)
  return session.progress.question_ids
    .filter((id) => states[id]?.resolved && states[id]?.correct === false)
    .map((id) => {
      const palaceId = session.question_palace_ids[String(id)] ?? 0
      return { id, palaceId, unitId: unitOf.get(id) ?? `palace:${palaceId}` }
    })
}

/** 宫殿在哪门课、哪一章：写进出题提示词，让 AI 按这门课这一章的考法命题。 */
export function learnerLocationOf(session: QuizFlowSession | null | undefined, palaceId: number | null | undefined): LearnerLocation | undefined {
  if (!session || palaceId == null) return undefined
  for (const subject of session.map.subjects) {
    for (const chapter of subject.chapters) {
      const palace = chapter.palaces.find((p) => p.palace_id === palaceId)
      if (palace) return { subject: subject.name, chapter: chapter.name, palace: palace.title }
    }
  }
  return undefined
}

const PROMPT_STRATEGIES = new Set<string>(REMEDIATION_PROMPT_STRATEGIES.map((s) => s.id))

export async function buildJobPrompt(
  job: PlannedJob,
  sources: PalaceQuizQuestion[],
  states: Readonly<Record<number, QuizRuntimeState>>,
  doc: RemediationDoc,
  /** 「重来」时上一组被退回的题干：让 AI 换个角度，别再出一样的 */
  avoidStems: readonly string[] = [],
  session?: QuizFlowSession | null,
  /** 多宫殿分摊后的本任务总上限覆盖值 */
  totalCapOverride?: number | null,
) {
  const config = readAttackPackConfig()
  const unitTitles = new Map((session?.map.units ?? []).map((unit) => [unit.unit_id, unit.title]))
  // 这些错题已经有的题（原题 + 各级补漏题）：写进提示词，AI 不再出一样的。
  const roots = new Set(job.rootIds)
  const existingStems = [
    ...sources.map((q) => q.stem ?? ''),
    ...Object.values(doc.questions).filter((item) => roots.has(item.rootId)).map((item) => item.question.stem ?? ''),
    ...avoidStems,
  ]
  const text = await buildAttackPackText(sources, states, job.palaceId, {
    existingStems,
    // 会话里旧的默认值 'adaptive' 不是有效策略：用「出题方案」里选的
    strategy: (PROMPT_STRATEGIES.has(doc.strategy) ? doc.strategy : config.strategy) as RemediationPromptStrategy,
    roundNumber: job.level,
    packConfig: config,
    totalCapOverride,
    learnerLocation: learnerLocationOf(session, job.palaceId),
    unitDiagnoses: job.unitIds.map((unitId) => ({
      unitId,
      unitTitle: unitTitles.get(unitId) ?? '',
      palaceId: job.palaceId,
      rating: 1,
      wrongCount: job.sourceIds.length,
      questionIds: sources.map((q) => q.id),
    })),
  })
  if (!avoidStems.length) return text
  const list = avoidStems.slice(0, 30).map((stem, index) => `${index + 1}. ${stem.replace(/\s+/g, ' ').slice(0, 120)}`).join('\n')
  return `${text}\n\n【补充要求】上一组补漏题被退回了（质量不满意）。请换角度重新出，不要和下面这些题重复或只改几个字：\n${list}`
}

export interface ImportResult {
  added: RemediationQuestion[]
  rejected: number
  /** 和已有的题（原题、已经出过的补漏题、这次里的前一道）一模一样，没放进来 */
  duplicates: number
  /** AI 超出数量限制多出的题，已按限制自动截断 */
  trimmed: number
  errors: string[]
}

const CONTENT_KEYS = new Set(['text', 'left', 'right', 'name', 'template'])

function normalizeText(value: string) {
  return value.replace(/<[^>]+>/g, '').replace(/[\s\p{P}\p{S}]+/gu, '').toLowerCase()
}

/**
 * 一道题的「内容指纹」：题干 + 选项 / 陈述 / 配对 / 归类项的文字（不看顺序和编号）。
 * 只看题干会误伤「判断下列表述：」这种通用题干，所以把作答内容也算进来。
 */
export function questionSignature(question: Pick<PalaceQuizQuestion, 'stem' | 'options' | 'answer_payload'>): string {
  const texts: string[] = []
  const walk = (value: unknown, key = '') => {
    if (typeof value === 'string') {
      if (CONTENT_KEYS.has(key)) texts.push(normalizeText(value))
      return
    }
    if (Array.isArray(value)) value.forEach((item) => walk(item, key))
    else if (value && typeof value === 'object') Object.entries(value).forEach(([k, v]) => walk(v, k))
  }
  walk(question.options ?? [])
  walk(question.answer_payload ?? {})
  return `${normalizeText(question.stem ?? '')}|${texts.filter(Boolean).sort().join('|')}`
}

/** 解析 AI 返回的题目，挂到对应的链上；来源不属于本任务的题拒收；超出数量限制的题自动截断。 */
export function importGenerated(
  raw: string,
  context: {
    session: QuizFlowSession
    doc: RemediationDoc
    level: number
    jobId: string | null
    sourceIds: readonly number[]
    palaceId: number | null
    mainQuestions: readonly PalaceQuizQuestion[]
    /** 这些编号已被占用（例如「替换」时刚去掉、撤销要放回的题），新题不能用 */
    reservedIds?: readonly number[]
    /** 严格执行的数量限制；不传时默认按当前「出题方案」配置兜底 */
    countLimit?: RemediationCountLimit | null
  },
): ImportResult {
  const { session, doc } = context
  const existing = Object.values(doc.questions).map((item) => item.question)
  let nextId = Math.min(-1, ...existing.map((q) => q.id), ...(context.reservedIds ?? [])) - 1
  const parsed = parseExternalAiRemediationJson(raw, {
    roundNumber: context.level,
    promptStrategy: (doc.strategy || 'adaptive') as RemediationPromptStrategy,
    cards: unitCards(session),
    bindingData: bindingData(session),
    mainQuestions: [...context.mainQuestions, ...existing],
    fallbackPalaceId: context.palaceId,
    nextTempId: () => nextId--,
  })
  const allowed = new Set(context.sourceIds)
  const fallbackRoot = context.sourceIds[0] ?? 0
  const candidates: RemediationQuestion[] = []
  let rejected = 0
  let duplicates = 0
  // 已经有的题：原题、这一轮所有补漏题。AI 照抄原题、同一个任务被导入两次、一次回复里重复出题，都在这里挡掉。
  const seen = new Set([...context.mainQuestions, ...existing].map(questionSignature))
  for (const item of parsed.items) {
    const parent = item.remediationMeta.derivedFromQuestionId
    if (allowed.size && parent != null && !allowed.has(parent)) {
      rejected += 1
      continue
    }
    const signature = questionSignature(item)
    if (seen.has(signature)) {
      duplicates += 1
      continue
    }
    seen.add(signature)
    const lineage = lineageOf(doc, parent ?? (allowed.size === 1 ? fallbackRoot : null), fallbackRoot)
    candidates.push({
      question: item,
      // 能认出来源就按来源算第几级（一次导入可能同时补 R1 和 R2 的题），认不出才用这次的级别。
      level: parent != null ? lineage.level : context.level,
      rootId: lineage.rootId,
      parentId: lineage.parentId,
      unitId: item.remediationMeta.unitId || '',
      // 宫殿归属优先看 AI 标的，其次看这条链的根题在哪座宫殿（手动攻坚包可能跨多座宫殿）。
      palaceId: item.remediationMeta.palaceId
        || session.question_palace_ids[String(lineage.rootId)]
        || doc.questions[lineage.rootId]?.palaceId
        || doc.carried_roots.find((root) => root.id === lineage.rootId)?.palaceId
        || context.palaceId || 0,
      jobId: context.jobId,
      createdAt: new Date().toISOString(),
    })
  }
  const effectiveLimit = context.countLimit !== undefined
    ? sanitizeRemediationCountLimit(context.countLimit)
    : sanitizeRemediationCountLimit(
      toRemediationCountLimit(
        resolveRemediationCountBudget(readAttackPackConfig(), { sourceCount: context.sourceIds.length }),
      ),
    )
  const { kept: added, trimmed } = enforceRemediationCountLimit(
    candidates,
    (item) => item.parentId || item.rootId,
    effectiveLimit,
    context.sourceIds,
  )
  return { added, rejected, duplicates, trimmed, errors: parsed.errors.map((error) => error.message) }
}


/** 旧版补漏记录（R 级题与作答）→ 新的补漏航线文档，作答一道不丢。 */
export function fromLegacyPayload(legacy: LegacyRemediationPayload): Pick<RemediationDoc, 'questions' | 'states'> {
  const questions: RemediationDoc['questions'] = {}
  const states: RemediationDoc['states'] = {}
  const items = (legacy.rounds ?? []).flatMap((round) => (round.items ?? []).map((item) => ({ item, round })))
  const byId = new Map(items.map(({ item }) => [item.id, item]))
  const rootOf = (id: number, depth = 0): number => {
    const parent = byId.get(id)
    if (!parent || depth > 8) return id
    const meta = parent.remediationMeta ?? {}
    const up = Number(meta.rootSourceId ?? meta.derivedFromQuestionId ?? 0)
    return up > 0 ? up : up < 0 ? rootOf(up, depth + 1) : id
  }
  for (const { item, round } of items) {
    const meta = item.remediationMeta ?? {}
    const parentId = Number(meta.derivedFromQuestionId ?? 0)
    if (!parentId) continue
    questions[item.id] = {
      question: item as unknown as PalaceQuizQuestion,
      level: Number(meta.round ?? round.roundNumber ?? 1) || 1,
      rootId: parentId > 0 ? parentId : rootOf(parentId),
      parentId,
      unitId: String(meta.unitId ?? ''),
      palaceId: Number(meta.palaceId ?? item.palace_id ?? 0) || 0,
      jobId: null,
      createdAt: String(item.created_at ?? ''),
    }
    const state = round.states?.[String(item.id)]
    if (state && typeof state === 'object') states[item.id] = state as QuizRuntimeState
  }
  return { questions, states }
}


/** 读进补漏记录时顺手修掉早先导入留下的问题：选项里自带字母（「A.设备更新…」）、同一道题导入了两遍。 */
export function withCleanOptionLetters(doc: RemediationDoc): RemediationDoc {
  const clean = <T extends { question: PalaceQuizQuestion }>(record: Record<string, T>) => {
    let changed = false
    const next: Record<string, T> = {}
    for (const [id, item] of Object.entries(record)) {
      const options = item.question.options ?? []
      const fixed = options.map((option) => ({ ...option, text: stripOptionLetter(option.text, option.id) }))
      if (fixed.some((option, index) => option.text !== options[index].text)) {
        changed = true
        next[id] = { ...item, question: { ...item.question, options: fixed } }
      } else {
        next[id] = item
      }
    }
    return changed ? next : record
  }
  const questions = dropDuplicateQuestions(clean(doc.questions), doc.states)
  const previewQuestions = dropDuplicateQuestions(clean(doc.preview?.questions ?? {}), doc.preview?.states ?? {})
  if (questions === doc.questions && previewQuestions === (doc.preview?.questions ?? {})) return doc
  return { ...doc, questions, preview: { ...doc.preview, questions: previewQuestions } }
}

/**
 * 早先同一个出题任务会被两台设备各导入一次，每道题出现两遍。读进来时去掉一模一样、还没人做过的那一份
 * （做过的那份连同作答保留；两份都做过就都留着，不动作答记录）。
 */
function dropDuplicateQuestions<T extends { question: PalaceQuizQuestion; rootId?: number }>(
  record: Record<string, T>,
  states: Readonly<Record<string, { resolved?: boolean } | undefined>>,
): Record<string, T> {
  const groups = new Map<string, string[]>()
  for (const [id, item] of Object.entries(record)) {
    const key = `${item.rootId ?? ''}|${questionSignature(item.question)}`
    groups.set(key, [...(groups.get(key) ?? []), id])
  }
  const drop = new Set<string>()
  for (const ids of groups.values()) {
    if (ids.length < 2) continue
    const answered = ids.filter((id) => states[id]?.resolved)
    const keep = answered.length ? answered : [ids.sort((a, b) => Number(b) - Number(a))[0]]
    ids.filter((id) => !keep.includes(id) && !states[id]).forEach((id) => drop.add(id))
  }
  if (!drop.size) return record
  return Object.fromEntries(Object.entries(record).filter(([id]) => !drop.has(id)))
}
