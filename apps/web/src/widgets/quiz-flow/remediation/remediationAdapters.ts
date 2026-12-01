import type { QuizRuntimeState } from '@/modules/quiz/public'
import type { QuizFlowSession } from '@/modules/quiz-flow/public'
import type { FreestyleReviewUnitCard, PalaceQuizQuestion, QuizNodeBindingEdge } from '@/shared/api/contracts'
import type { QuizUnitBindingData } from '@/widgets/freestyle-scope-quiz/quizUnitBindingData'
import { buildAttackPackText } from '@/widgets/freestyle-scope-quiz/remediation/buildAutomaticAttackPack'
import { parseExternalAiRemediationJson } from '@/widgets/freestyle-scope-quiz/remediation/remediationJsonParser'
import { readAttackPackConfig } from '@/widgets/quiz-wrong-export/attackPackConfig'
import type { RemediationPromptStrategy } from '@/widgets/quiz-wrong-export/remediationPrompts'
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

export async function buildJobPrompt(
  job: PlannedJob,
  sources: PalaceQuizQuestion[],
  states: Readonly<Record<number, QuizRuntimeState>>,
  doc: RemediationDoc,
) {
  const config = readAttackPackConfig()
  return buildAttackPackText(sources, states, job.palaceId, {
    strategy: (doc.strategy || config.strategy) as RemediationPromptStrategy,
    roundNumber: job.level,
    packConfig: config,
    unitDiagnoses: job.unitIds.map((unitId) => ({
      unitId,
      unitTitle: '',
      palaceId: job.palaceId,
      rating: 1,
      wrongCount: job.sourceIds.length,
      questionIds: sources.map((q) => q.id),
    })),
  })
}

export interface ImportResult {
  added: RemediationQuestion[]
  rejected: number
  errors: string[]
}

/** 解析 AI 返回的题目，挂到对应的链上；来源不属于本任务的题拒收。 */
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
  },
): ImportResult {
  const { session, doc } = context
  const existing = Object.values(doc.questions).map((item) => item.question)
  let nextId = Math.min(-1, ...existing.map((q) => q.id)) - 1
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
  const added: RemediationQuestion[] = []
  let rejected = 0
  for (const item of parsed.items) {
    const parent = item.remediationMeta.derivedFromQuestionId
    if (allowed.size && parent != null && !allowed.has(parent)) {
      rejected += 1
      continue
    }
    const lineage = lineageOf(doc, parent ?? (allowed.size === 1 ? fallbackRoot : null), fallbackRoot)
    added.push({
      question: item,
      level: context.level,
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
  return { added, rejected, errors: parsed.errors.map((error) => error.message) }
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
