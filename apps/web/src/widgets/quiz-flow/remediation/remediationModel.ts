import type { QuizRuntimeState } from '@/modules/quiz/public'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'

/**
 * 补漏航线（纯计算，可测试）。
 *
 * 主线每道错题是一条链：R1 由原题生成；在 R_k 里做错的题，再生成 R_{k+1}；最多 R5。
 * 每条链任何时刻只处在一个状态，界面据此告诉你「现在在干什么、下一步是什么」。
 */
export const MAX_LEVEL = 5

export type RemediationMode = 'ai' | 'manual'
export type RemediationTrigger = 'background' | 'inline' | 'after_main'
export type RemediationPlacement = 'insert' | 'block'
export type RemediationContinuation = 'confirm' | 'auto'
export type ChainDisposition = 'open' | 'let_go' | 'deferred' | 'mastered'

export interface RemediationQuestion {
  question: PalaceQuizQuestion
  level: number
  rootId: number
  parentId: number
  unitId: string
  palaceId: number
  jobId: string | null
  createdAt: string
  /** 分批补漏时属于第几批（全部一起时没有） */
  batchNumber?: number
}

export interface RemediationDoc {
  schema: 2
  mode: RemediationMode
  trigger: RemediationTrigger
  placement: RemediationPlacement
  continuation: RemediationContinuation
  strategy: string
  questions: Record<string, RemediationQuestion>
  states: Record<string, QuizRuntimeState>
  chains: Record<string, { disposition: ChainDisposition; at: string }>
  /** 插入主线：补漏题 → 在哪道主线题之后出现 */
  insertions: Record<string, number>
  passed_unit_ids: string[]
  /** 分批补漏：全部一起 / 每批 N 道 / 每批 X%（按第一次的错题总数算） */
  batch_mode: 'all' | 'count' | 'percent'
  batch_value: number
  /** 当前这一批的错题（冻结，做完才换下一批） */
  batch_roots: number[]
  batch_number: number
  /** 上一轮没补完、带到这一轮继续的错题 */
  carried_roots: MainWrong[]
  /** 切到新版之前就错的题：不自动花 AI 额度，等你点「出 R1 题」 */
  preexisting_roots: number[]
  /** 手动攻坚包：复制过哪一批（只是记录，复制本身不改变任何进度） */
  manual_pack: { batch_number: number; root_ids: number[]; copied_at: string } | null
  /** 「一键 AI 出补漏题」创建的任务：不管「新题放哪」怎么设，出好的题都固定放在补漏页 */
  block_jobs?: string[]
  /** 「重来」后等你自己导入的错题：AI 不会自动给它们出题，直到你点「让 AI 出」或导入了新题 */
  held_roots?: number[]
  /** 自动出题时你点了取消的「级别:错题」：不再为它们自动弹窗，想出时点「让 AI 出」 */
  auto_declined?: string[]
  /** 1 = 补漏设置已和全局补漏偏好对齐过（旧记录第一次打开时按偏好改一次方式） */
  settings_v?: number
  /** 预习：AI 按知识点出的基础题（不属于任何错题链） */
  preview: { questions: Record<string, PreviewQuestion>; states: Record<string, QuizRuntimeState> }
}

export interface PreviewQuestion {
  question: PalaceQuizQuestion
  unitId: string
  palaceId: number
  jobId: string | null
}

export function emptyRemediationDoc(): RemediationDoc {
  return {
    schema: 2,
    mode: 'ai',
    trigger: 'background',
    placement: 'insert',
    continuation: 'confirm',
    strategy: 'adaptive',
    questions: {},
    states: {},
    chains: {},
    insertions: {},
    passed_unit_ids: [],
    batch_mode: 'all',
    batch_value: 30,
    batch_roots: [],
    batch_number: 1,
    carried_roots: [],
    preexisting_roots: [],
    manual_pack: null,
    preview: { questions: {}, states: {} },
  }
}

/**
 * 改补漏方式。从「外部 AI」切到「AI 自动出题」：之前手动模式下没出题的错题也交给 AI
 * （清掉「切换前就错」的登记与攻坚包记录，自动出题会接上）。
 */
export function withSettings(doc: RemediationDoc, patch: Partial<RemediationDoc>): RemediationDoc {
  const switchingToAi = patch.mode === 'ai' && doc.mode !== 'ai'
  return { ...doc, ...patch, ...(switchingToAi ? { preexisting_roots: [], manual_pack: null } : {}) }
}

export interface JobLike {
  job_id: string
  status: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled'
  level: number
  source_question_ids: number[]
  imported_at: string | null
}

export type ChainStatus =
  | 'needs_generation'
  | 'generating'
  | 'answering'
  | 'needs_next'
  | 'cleared'
  | 'maxed'
  | 'failed'
  | ChainDisposition

export interface ChainLevel {
  level: number
  ids: number[]
  answered: number
  wrongIds: number[]
}

export interface ChainView {
  rootId: number
  unitId: string
  palaceId: number
  levels: ChainLevel[]
  status: ChainStatus
  /** 现在要做的题（answering）或下一级要用的来源题（needs_next） */
  pendingIds: number[]
  nextSourceIds: number[]
  nextLevel: number
}

export interface MainWrong {
  id: number
  unitId: string
  palaceId: number
}

function resolvedWrong(state: QuizRuntimeState | undefined) {
  return state?.resolved === true && state.correct === false
}

function activeJobFor(jobs: readonly JobLike[], level: number, sourceIds: readonly number[], failed = false) {
  const wanted = new Set(sourceIds)
  return jobs.find((job) => job.level === level
    && (failed ? job.status === 'failed' : job.status === 'queued' || job.status === 'running' || (job.status === 'succeeded' && !job.imported_at))
    && job.source_question_ids.some((id) => wanted.has(id)))
}

export function buildChains(doc: RemediationDoc, mainWrong: readonly MainWrong[], jobs: readonly JobLike[]): ChainView[] {
  const byRoot = new Map<number, RemediationQuestion[]>()
  for (const item of Object.values(doc.questions)) {
    const list = byRoot.get(item.rootId) ?? []
    list.push(item)
    byRoot.set(item.rootId, list)
  }
  return mainWrong.map((root) => {
    const items = byRoot.get(root.id) ?? []
    const levels: ChainLevel[] = []
    for (let level = 1; level <= MAX_LEVEL; level += 1) {
      const ids = items.filter((item) => item.level === level).map((item) => item.question.id)
      if (!ids.length) continue
      const answered = ids.filter((id) => doc.states[id]?.resolved).length
      levels.push({ level, ids, answered, wrongIds: ids.filter((id) => resolvedWrong(doc.states[id])) })
    }
    const base = { rootId: root.id, unitId: root.unitId, palaceId: root.palaceId, levels, pendingIds: [] as number[], nextSourceIds: [] as number[], nextLevel: 1 }
    const disposition = doc.chains[root.id]?.disposition ?? 'open'
    if (disposition !== 'open') return { ...base, status: disposition }
    const last = levels.at(-1)
    if (!last) {
      const status: ChainStatus = activeJobFor(jobs, 1, [root.id]) ? 'generating' : activeJobFor(jobs, 1, [root.id], true) ? 'failed' : 'needs_generation'
      return { ...base, status, nextSourceIds: [root.id], nextLevel: 1 }
    }
    const pending = last.ids.filter((id) => !doc.states[id]?.resolved)
    if (pending.length) return { ...base, status: 'answering', pendingIds: pending, nextLevel: last.level + 1 }
    if (!last.wrongIds.length) return { ...base, status: 'cleared', nextLevel: last.level + 1 }
    const nextLevel = last.level + 1
    if (nextLevel > MAX_LEVEL) return { ...base, status: 'maxed', nextSourceIds: last.wrongIds, nextLevel }
    const status: ChainStatus = activeJobFor(jobs, nextLevel, last.wrongIds) ? 'generating'
      : activeJobFor(jobs, nextLevel, last.wrongIds, true) ? 'failed' : 'needs_next'
    return { ...base, status, nextSourceIds: last.wrongIds, nextLevel }
  })
}

export interface PlannedJob {
  level: number
  palaceId: number
  unitIds: string[]
  sourceIds: number[]
  rootIds: number[]
}

/** 需要出题的链按「宫殿 + 级别」合成任务：同一宫殿同一级只发一次请求。 */
export function planJobs(chains: readonly ChainView[], statuses: readonly ChainStatus[] = ['needs_generation', 'needs_next']): PlannedJob[] {
  const groups = new Map<string, PlannedJob>()
  for (const chain of chains) {
    if (!statuses.includes(chain.status)) continue
    const key = `${chain.palaceId}:${chain.nextLevel}`
    const job = groups.get(key) ?? { level: chain.nextLevel, palaceId: chain.palaceId, unitIds: [], sourceIds: [], rootIds: [] }
    if (!job.unitIds.includes(chain.unitId)) job.unitIds.push(chain.unitId)
    job.sourceIds.push(...chain.nextSourceIds)
    job.rootIds.push(chain.rootId)
    groups.set(key, job)
  }
  return [...groups.values()]
}

/** 一道新补漏题挂在哪条链上：父题是主线题就是根；父题是补漏题就继承它的根。 */
export function lineageOf(doc: RemediationDoc, parentId: number | null, fallbackRootId: number) {
  if (parentId == null) return { rootId: fallbackRootId, parentId: fallbackRootId, level: 1 }
  const parent = doc.questions[parentId]
  if (parent) return { rootId: parent.rootId, parentId, level: parent.level + 1 }
  return { rootId: parentId, parentId, level: 1 }
}

/**
 * 插入主线：把新题排在你接下来要做的主线题之后，每隔 1–3 题插一道，按题号稳定分布，
 * 不打乱主线顺序，也不插在已经做过的题后面。
 */
export function planInsertions(newIds: readonly number[], upcomingMainIds: readonly number[], seed: number): Record<string, number> {
  const result: Record<string, number> = {}
  if (!upcomingMainIds.length) return result
  let cursor = 0
  newIds.forEach((id, index) => {
    const step = 1 + Math.abs((id * 31 + seed * 17 + index * 7) % 3)
    cursor = Math.min(cursor + step - 1, upcomingMainIds.length - 1)
    result[id] = upcomingMainIds[cursor]
    cursor += 1
  })
  return result
}

export function interludesAfter(doc: RemediationDoc, mainId: number): number[] {
  // 「集中在补漏页」时真题里不插播（已记下的位置留着，切回「穿插」还能接上）。
  if (doc.placement !== 'insert') return []
  return Object.entries(doc.insertions)
    .filter(([id, anchor]) => anchor === mainId && !doc.states[id]?.resolved && doc.questions[id])
    .map(([id]) => Number(id))
}

/** 还要做的补漏题：没作答、所在链没被放下/掌握/跳过。 */
function openRemediationIds(doc: RemediationDoc, eligible?: (item: RemediationQuestion) => boolean): number[] {
  return Object.values(doc.questions)
    .filter((item) => !doc.states[item.question.id]?.resolved && (!eligible || eligible(item)))
    .filter((item) => (doc.chains[item.rootId]?.disposition ?? 'open') === 'open')
    .sort((a, b) => a.level - b.level || (a.createdAt ?? '').localeCompare(b.createdAt ?? '') || b.question.id - a.question.id)
    .map((item) => item.question.id)
}

/**
 * 「新题放哪」改了立即作用到已经出好的题：
 * - 切到「穿插进真题」：还没做的补漏题里，没有位置、或挂在已经做过/跳过的真题后面（再也轮不到）的，
 *   重新穿插进接下来的真题；位置还有效的不动。
 * - 切到「集中在补漏页」：还没做的补漏题从真题里收回（做过的保留记录）。
 * 返回新的插播表和挪动的题数。
 */
export function rearrangeInsertions(
  doc: RemediationDoc,
  placement: RemediationPlacement,
  upcomingMainIds: readonly number[],
  currentMainId: number | null,
  seed: number,
  /** 只挪这些题（例如当前做题范围里的链）；不传 = 全部 */
  eligible?: (item: RemediationQuestion) => boolean,
): { insertions: Record<string, number>; moved: number; unplaced: number } {
  const open = openRemediationIds(doc, placement === 'insert' ? eligible : undefined)
  const openSet = new Set(open.map(String))
  if (placement === 'block') {
    const insertions = Object.fromEntries(Object.entries(doc.insertions).filter(([id]) => !openSet.has(id)))
    return { insertions, moved: Object.keys(doc.insertions).length - Object.keys(insertions).length, unplaced: 0 }
  }
  const reachable = new Set<number>(upcomingMainIds)
  if (currentMainId != null) reachable.add(currentMainId)
  const stale = open.filter((id) => {
    const anchor = doc.insertions[id]
    return anchor == null || !reachable.has(anchor)
  })
  const planned = planInsertions(stale, upcomingMainIds, seed)
  const insertions = { ...doc.insertions }
  for (const id of stale) delete insertions[id]
  Object.assign(insertions, planned)
  const moved = Object.keys(planned).length
  return { insertions, moved, unplaced: stale.length - moved }
}

export function unitsFullyCleared(chains: readonly ChainView[]): string[] {
  const byUnit = new Map<string, ChainView[]>()
  for (const chain of chains) byUnit.set(chain.unitId, [...(byUnit.get(chain.unitId) ?? []), chain])
  return [...byUnit.entries()]
    .filter(([, list]) => list.length > 0 && list.every((chain) => chain.status === 'cleared' || chain.status === 'mastered'))
    .map(([unitId]) => unitId)
}

export function chainSummary(chains: readonly ChainView[]) {
  const count = (status: ChainStatus) => chains.filter((chain) => chain.status === status).length
  return {
    total: chains.length,
    cleared: count('cleared') + count('mastered'),
    answering: count('answering'),
    pendingQuestions: chains.reduce((sum, chain) => sum + (chain.status === 'answering' ? chain.pendingIds.length : 0), 0),
    generating: count('generating'),
    needsGeneration: count('needs_generation'),
    needsNext: count('needs_next'),
    failed: count('failed'),
    maxed: count('maxed'),
    parked: count('let_go') + count('deferred'),
  }
}

const SETTLED: ChainStatus[] = ['cleared', 'mastered', 'let_go', 'maxed']

export function isChainOpen(chain: ChainView) {
  return !SETTLED.includes(chain.status)
}

/** 本轮所有错题的根：本轮主线错题 + 上一轮带过来的（去重）。 */
export function allRoots(doc: RemediationDoc, mainWrong: readonly MainWrong[]): MainWrong[] {
  const seen = new Set(mainWrong.map((root) => root.id))
  return [...mainWrong, ...doc.carried_roots.filter((root) => !seen.has(root.id))]
}

export function batchSize(doc: RemediationDoc, totalRoots: number) {
  if (doc.batch_mode === 'count') return Math.max(1, Math.floor(doc.batch_value) || 1)
  if (doc.batch_mode === 'percent') return Math.max(1, Math.ceil((totalRoots * Math.max(1, doc.batch_value)) / 100))
  return Number.POSITIVE_INFINITY
}

export interface BatchView {
  /** 这一批的链 */
  chains: ChainView[]
  number: number
  total: number
  remainingAfter: number
  done: boolean
  /** 需要换到下一批（当前批全部处理完、后面还有） */
  canAdvance: boolean
  nextRoots: number[]
  /** 换批时下一批的编号（还没开始过第一批时就是当前编号） */
  nextNumber: number
}

/**
 * 当前这一批：已冻结的那批里还有没处理完的，就继续这批；否则从剩下的错题里按顺序取下一批
 * （「先跳过」的放到最后）。全部一起时，这一批就是所有没处理完的错题。
 *
 * 进度是累积的：改分批大小、在「全部一起」和分批之间来回切、在复制导入和 AI 出题之间来回切，
 * 都不会把已经补过的错题重新排进「第 1 批」——正在做的这批先做完，之后才按新设置分批，编号接着往下数。
 */
export function currentBatch(doc: RemediationDoc, chains: readonly ChainView[]): BatchView {
  const size = batchSize(doc, chains.length)
  const open = chains.filter(isChainOpen)
  const ordered = [...open.filter((c) => c.status !== 'deferred'), ...open.filter((c) => c.status === 'deferred')]
  const frozen = new Set(doc.batch_roots)
  const inBatch = chains.filter((chain) => frozen.has(chain.rootId))
  const number = Math.max(1, doc.batch_number || 1)
  if (!Number.isFinite(size)) {
    return { chains: ordered, number: 1, total: 1, remainingAfter: 0, done: !ordered.length, canAdvance: false, nextRoots: [], nextNumber: number }
  }
  const batchOpen = inBatch.filter(isChainOpen).filter((c) => c.status !== 'deferred')
  if (batchOpen.length) {
    const remaining = ordered.filter((c) => !frozen.has(c.rootId)).length
    return { chains: inBatch, number, total: number + Math.ceil(remaining / size), remainingAfter: remaining, done: false, canAdvance: false, nextRoots: [], nextNumber: number + 1 }
  }
  const pool = ordered.filter((c) => !frozen.has(c.rootId) || c.status === 'deferred')
  const nextRoots = pool.slice(0, size).map((c) => c.rootId)
  // 当前这批一道都不在了（第一次进来、或者那批的错题都移出了范围）：下一批就用当前编号。
  const nextNumber = inBatch.length ? number + 1 : number
  return {
    chains: inBatch,
    number,
    total: Math.max(number, nextNumber - 1 + Math.ceil(pool.length / size)),
    remainingAfter: Math.max(0, pool.length - nextRoots.length),
    done: true,
    canAdvance: nextRoots.length > 0,
    nextRoots,
    nextNumber,
  }
}

/** 结算本轮时：没处理完的错题（连同已出的补漏题与作答）带到下一轮。 */
export function carryOver(doc: RemediationDoc, chains: readonly ChainView[], roots: readonly MainWrong[]): RemediationDoc {
  // 没有要带走的错题也照样带上设置：新一轮沿用这一轮的补漏方式，不会变回默认。
  const open = chains.filter(isChainOpen)
  const keep = new Set(open.map((c) => c.rootId))
  const questions = Object.fromEntries(Object.entries(doc.questions).filter(([, item]) => keep.has(item.rootId)))
  const states = Object.fromEntries(Object.entries(doc.states).filter(([id]) => questions[id]))
  return {
    ...emptyRemediationDoc(),
    mode: doc.mode,
    trigger: doc.trigger,
    placement: doc.placement,
    continuation: doc.continuation,
    strategy: doc.strategy,
    batch_mode: doc.batch_mode,
    batch_value: doc.batch_value,
    questions,
    states,
    chains: Object.fromEntries(Object.entries(doc.chains).filter(([id]) => keep.has(Number(id)) && doc.chains[id].disposition === 'deferred')),
    carried_roots: roots.filter((root) => keep.has(root.id)),
    settings_v: 1,
  }
}

/** 「重来」能作用到的链：已经有补漏题的（去掉的是它最新的一级）。 */
export function redoableChains(chains: readonly ChainView[]) {
  return chains.filter((chain) => chain.levels.length > 0)
}

export interface LevelRemoval {
  /** 去掉后的文档 */
  doc: RemediationDoc
  /** 被去掉的题（连同作答、插播位置），撤销时原样放回 */
  removed: { questions: Record<string, RemediationQuestion>; states: Record<string, QuizRuntimeState>; insertions: Record<string, number> }
  /** 去掉的题里已经做过几道 */
  answered: number
  /** 每条链去掉的是哪一级 */
  levels: Record<number, number>
  /** 去掉的题干（重出时告诉 AI 别再出一样的） */
  stems: string[]
}

/**
 * 「重来」：把这些错题最新一级的补漏题整组去掉（含作答），链退回「待出这一级」。
 * hold = true 时登记为「等你导入」，AI 不会自动重出。
 */
export function removeLatestLevel(doc: RemediationDoc, chains: readonly ChainView[], rootIds: readonly number[], hold: boolean): LevelRemoval {
  const wanted = new Set(rootIds)
  const levels: Record<number, number> = {}
  const ids = new Set<string>()
  for (const chain of chains) {
    const last = chain.levels.at(-1)
    if (!wanted.has(chain.rootId) || !last) continue
    levels[chain.rootId] = last.level
    last.ids.forEach((id) => ids.add(String(id)))
  }
  const pick = <T>(record: Record<string, T>, keep: boolean) => Object.fromEntries(Object.entries(record).filter(([id]) => ids.has(id) === !keep)) as Record<string, T>
  const removed = { questions: pick(doc.questions, false), states: pick(doc.states, false), insertions: pick(doc.insertions, false) }
  const touched = Object.keys(levels).map(Number)
  const held = new Set(doc.held_roots ?? [])
  touched.forEach((id) => (hold ? held.add(id) : held.delete(id)))
  return {
    doc: {
      ...doc,
      questions: pick(doc.questions, true),
      states: pick(doc.states, true),
      insertions: pick(doc.insertions, true),
      held_roots: [...held],
    },
    removed,
    answered: Object.values(removed.states).filter((state) => state?.resolved).length,
    levels,
    stems: Object.values(removed.questions).map((item) => item.question.stem).filter((stem): stem is string => Boolean(stem)),
  }
}

/** 撤销「重来」：去掉的题、作答和插播位置原样放回，「等你导入」的登记取消。 */
export function restoreRemoval(doc: RemediationDoc, removal: Pick<LevelRemoval, 'removed' | 'levels'>): RemediationDoc {
  const roots = new Set(Object.keys(removal.levels).map(Number))
  return {
    ...doc,
    questions: { ...doc.questions, ...removal.removed.questions },
    states: { ...doc.states, ...removal.removed.states },
    insertions: { ...doc.insertions, ...removal.removed.insertions },
    held_roots: (doc.held_roots ?? []).filter((id) => !roots.has(id)),
  }
}

/** 不再「等你导入」（让 AI 出了、或者导入了新题）。 */
export function releaseHeld(doc: RemediationDoc, rootIds: readonly number[]): RemediationDoc {
  if (!doc.held_roots?.length) return doc
  const release = new Set(rootIds)
  return { ...doc, held_roots: doc.held_roots.filter((id) => !release.has(id)) }
}

const NEEDS: ChainStatus[] = ['needs_generation', 'needs_next', 'failed']

export interface ImportPlan {
  /** 要导入到的链（「替换」时按去掉最新一级之后算） */
  chains: ChainView[]
  /** 这些链里已经有补漏题、可以选「替换」的 */
  replaceable: ChainView[]
  /** 出题来源（导入时只认这些来源的题） */
  sourceIds: number[]
  /** 出题提示词用的任务（按宫殿 + 级别合并） */
  jobs: PlannedJob[]
}

/**
 * 导入 / 复制提示词作用到哪些错题、哪一级：
 * - 还没有题（待出题、待出下一级、出题失败）→ 出下一级；
 * - 已经有题的 → 针对它最新的一级（「追加」往这一级里加题，「替换」先去掉这一级再放新题）。
 */
export function planImport(doc: RemediationDoc, chains: readonly ChainView[], roots: readonly MainWrong[], jobs: readonly JobLike[], rootIds: readonly number[]): ImportPlan {
  const wanted = new Set(rootIds)
  const targets = chains.filter((chain) => wanted.has(chain.rootId))
  const replaceable = targets.filter((chain) => !NEEDS.includes(chain.status) && chain.levels.length > 0)
  const base = replaceable.length ? removeLatestLevel(doc, chains, replaceable.map((c) => c.rootId), false).doc : doc
  // 按「去掉最新一级之后」重新算一遍（不看「先跳过 / 不补了」，导入是你主动要补）。
  const planned = buildChains({ ...base, chains: {} }, roots.filter((r) => wanted.has(r.id)), jobs)
    .filter((chain) => chain.nextLevel <= MAX_LEVEL && chain.nextSourceIds.length > 0 && chain.status !== 'answering')
    .map((chain) => ({ ...chain, status: 'needs_next' as ChainStatus }))
  return {
    chains: planned,
    replaceable,
    sourceIds: [...new Set(planned.flatMap((chain) => chain.nextSourceIds))],
    jobs: planJobs(planned, ['needs_next']),
  }
}
