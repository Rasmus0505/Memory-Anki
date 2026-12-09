import type { AttackPackConfig } from './attackPackConfig'

export const MAX_PER_QUESTION_COUNT = 5
export const MAX_TOTAL_REMEDIATION_COUNT = 30
export const DEFAULT_MAX_TOTAL_COUNT = 6

export interface RemediationCountLimit {
  /** 每道错题最多生成几道新题；null 表示由 AI 决定。 */
  per_source: number | null
  /** 本次任务最多生成几道新题；null 表示不设总上限。 */
  total: number | null
}

export interface ResolvedCountBudget {
  /** 每道错题的目标/上限题数；auto / fixed_total 时为 null */
  perSourceMax: number | null
  /** 单次任务的总上限（已结合错题数与上限计算）；auto 且未设上限时为 null */
  totalMax: number | null
  /** 仅来自「单次上限」或「固定总数」的显式总上限（未乘错题数） */
  explicitTotalCap: number | null
  /** 是否是「固定总数」模式 */
  isFixedTotal: boolean
  /** 总上限是否小于「错题数 × 每题数」（即会压缩单题题量） */
  cappedByTotal: boolean
  /** 总上限是否小于错题数本身（无法每道错题至少出 1 题） */
  fewerThanSources: boolean
}

export function clampPerQuestionCount(value: unknown, fallback = 1): number {
  const parsed = typeof value === 'number' || typeof value === 'string' ? Number(value) : NaN
  if (!Number.isFinite(parsed)) return fallback
  return Math.max(1, Math.min(MAX_PER_QUESTION_COUNT, Math.round(parsed)))
}

export function clampTotalCount(value: unknown, fallback = DEFAULT_MAX_TOTAL_COUNT): number {
  const parsed = typeof value === 'number' || typeof value === 'string' ? Number(value) : NaN
  if (!Number.isFinite(parsed)) return fallback
  return Math.max(1, Math.min(MAX_TOTAL_REMEDIATION_COUNT, Math.round(parsed)))
}

/** 从配置中提取「每道错题指定出几道」；AI 自定 / 固定总数时返回 null。 */
export function configuredPerQuestionCount(
  config: Pick<AttackPackConfig, 'countMode' | 'perQuestionCount'>,
): number | null {
  if (config.countMode === 'per_question_1') return 1
  if (config.countMode === 'per_question_2') return 2
  if (config.countMode === 'per_question') return clampPerQuestionCount(config.perQuestionCount, 2)
  return null
}

/** 把用户输入的「每题 N 道」映射回兼容旧预设的 countMode + perQuestionCount。 */
export function patchPerQuestionCount(count: number): Pick<AttackPackConfig, 'countMode' | 'perQuestionCount'> {
  const safe = clampPerQuestionCount(count, 1)
  if (safe === 1) return { countMode: 'per_question_1', perQuestionCount: 1 }
  if (safe === 2) return { countMode: 'per_question_2', perQuestionCount: 2 }
  return { countMode: 'per_question', perQuestionCount: safe }
}

/** 从配置中提取显式单次总上限（不乘错题数）。 */
export function configuredTotalCap(
  config: Pick<AttackPackConfig, 'countMode' | 'fixedTotalCount' | 'maxTotalCount'>,
): number | null {
  const cap = config.maxTotalCount != null ? clampTotalCount(config.maxTotalCount) : null
  if (config.countMode === 'fixed_total') {
    const fixed = clampTotalCount(config.fixedTotalCount)
    return cap != null ? Math.min(fixed, cap) : fixed
  }
  return cap
}

/**
 * 解析一次出题任务的精确题量预算：
 * - 平时单题即出（sourceCount = 1）：按每题指定数量走，且不超过总上限；
 * - 攒一批一起出（sourceCount > 1）：每题不超过 perSourceMax，且整批不超过总上限。
 */
export function resolveRemediationCountBudget(
  config: Pick<AttackPackConfig, 'countMode' | 'perQuestionCount' | 'fixedTotalCount' | 'maxTotalCount'>,
  options?: {
    sourceCount?: number
    /** 多宫殿拆分后分给当前任务的精确总上限（优先级高于 config 里的全局总上限） */
    totalCapOverride?: number | null
  },
): ResolvedCountBudget {
  const sourceCount = options?.sourceCount != null && options.sourceCount > 0
    ? Math.floor(options.sourceCount)
    : 0
  const isFixedTotal = config.countMode === 'fixed_total'
  const perSourceMax = configuredPerQuestionCount(config)
  const explicitTotalCap = options?.totalCapOverride !== undefined
    ? (options.totalCapOverride != null ? clampTotalCount(options.totalCapOverride) : null)
    : configuredTotalCap(config)

  let totalMax: number | null = explicitTotalCap
  if (perSourceMax != null && sourceCount > 0) {
    const naturalTotal = sourceCount * perSourceMax
    totalMax = explicitTotalCap != null ? Math.min(naturalTotal, explicitTotalCap) : naturalTotal
  }

  const cappedByTotal = Boolean(
    explicitTotalCap != null
    && perSourceMax != null
    && sourceCount > 0
    && sourceCount * perSourceMax > explicitTotalCap,
  )
  const fewerThanSources = Boolean(
    totalMax != null
    && sourceCount > 0
    && totalMax < sourceCount,
  )

  return {
    perSourceMax,
    totalMax,
    explicitTotalCap,
    isFixedTotal,
    cappedByTotal,
    fewerThanSources,
  }
}

export function toRemediationCountLimit(budget: ResolvedCountBudget): RemediationCountLimit {
  return {
    per_source: budget.perSourceMax,
    total: budget.totalMax,
  }
}

export function sanitizeRemediationCountLimit(raw: unknown): RemediationCountLimit | null {
  if (!raw || typeof raw !== 'object') return null
  const record = raw as Record<string, unknown>
  const perRaw = record.per_source
  const totalRaw = record.total
  const per_source = perRaw != null && Number.isFinite(Number(perRaw)) && Number(perRaw) >= 1
    ? clampPerQuestionCount(perRaw)
    : null
  const total = totalRaw != null && Number.isFinite(Number(totalRaw)) && Number(totalRaw) >= 1
    ? clampTotalCount(totalRaw)
    : null
  if (per_source == null && total == null) return null
  return { per_source, total }
}

/**
 * 一次触发拆成多个宫殿任务时，把单次总上限按各任务的错题数比例精确分摊（最大余数法）：
 * - 所有任务的上限之和严格等于 min(totalCap, 各任务自然需求之和)；
 * - 若总上限少于任务数，优先给错题最多的前 totalCap 个任务各 1 道，其余返回 0（本次不发）。
 */
export function allocateTotalCapAcrossJobs(
  jobSourceCounts: readonly number[],
  totalCap: number,
  perSourceMax: number | null = null,
): number[] {
  const n = jobSourceCounts.length
  if (n === 0) return []
  const safeCap = Math.max(0, Math.floor(totalCap))
  if (safeCap === 0) return jobSourceCounts.map(() => 0)

  const weights = jobSourceCounts.map((count) => Math.max(1, Math.floor(count) || 1))
  const caps = weights.map((weight) => (perSourceMax != null ? weight * perSourceMax : Number.POSITIVE_INFINITY))
  const totalDemand = caps.reduce((sum, cap) => (Number.isFinite(cap) ? sum + cap : Number.POSITIVE_INFINITY), 0)
  const target = Number.isFinite(totalDemand) ? Math.min(safeCap, totalDemand) : safeCap

  const quotas = new Array<number>(n).fill(0)

  // 总上限比任务数还少：优先分给错题数最多的任务，每任务 1 道。
  if (target < n) {
    const order = weights
      .map((weight, index) => ({ weight, index }))
      .sort((a, b) => b.weight - a.weight || a.index - b.index)
    for (let i = 0; i < target; i += 1) {
      quotas[order[i].index] = 1
    }
    return quotas
  }

  // 按错题数直接比例分摊，同时保证每个有需求的任务至少 1 道（不超过自身需求）。
  const weightSum = weights.reduce((sum, weight) => sum + weight, 0)
  const exacts = weights.map((weight) => (target * weight) / weightSum)
  for (let i = 0; i < n; i += 1) {
    quotas[i] = Math.min(caps[i], Math.max(1, Math.floor(exacts[i])))
  }

  let currentSum = quotas.reduce((sum, q) => sum + q, 0)

  // 若因保底 1 道导致总和超过 target，从盈余最多的任务每次回收 1 道（保留至少 1 道）。
  while (currentSum > target) {
    const donors = quotas
      .map((quota, index) => ({ quota, index, over: quota - exacts[index] }))
      .filter((entry) => entry.quota > 1)
      .sort((a, b) => b.over - a.over || a.index - b.index)
    if (!donors.length) break
    quotas[donors[0].index] -= 1
    currentSum -= 1
  }

  // 若还有剩余名额，按最大余数（相对理想比例的缺口）逐一补齐。
  while (currentSum < target) {
    const eligible = quotas
      .map((quota, index) => ({
        index,
        weight: weights[index],
        deficit: exacts[index] - quota,
      }))
      .filter(({ index }) => quotas[index] < caps[index])
      .sort((a, b) => b.deficit - a.deficit || b.weight - a.weight || a.index - b.index)
    if (!eligible.length) break
    quotas[eligible[0].index] += 1
    currentSum += 1
  }

  return quotas
}

/**
 * 导入时按数量限制严格截断：
 * 1. 先按 `per_source` 限制每道来源错题的新题数（保留每题靠前的题）；
 * 2. 再按 `total` 限制总题数——采用跨来源轮询（round-robin），确保先让每道错题至少分到 1 道，
 *    再分第 2 道，避免前面某一道错题吃光所有名额导致后面的错题 0 题；
 * 3. 保留原有相对顺序返回。
 */
export function enforceRemediationCountLimit<T>(
  items: readonly T[],
  sourceKeyOf: (item: T) => number | string,
  limit: RemediationCountLimit | null | undefined,
  preferredSourceOrder?: readonly (number | string)[],
): { kept: T[]; trimmed: number } {
  if (!limit || (limit.per_source == null && limit.total == null) || items.length === 0) {
    return { kept: [...items], trimmed: 0 }
  }

  const perSource = limit.per_source != null ? Math.max(1, Math.floor(limit.per_source)) : null
  const total = limit.total != null ? Math.max(1, Math.floor(limit.total)) : null

  // 第 1 步：先控每道来源题的上限，同时记录原始下标。
  const perSourceCounts = new Map<string, number>()
  const afterPerSource: Array<{ item: T; index: number; sourceKey: string }> = []
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index]
    const sourceKey = String(sourceKeyOf(item))
    const count = perSourceCounts.get(sourceKey) ?? 0
    if (perSource != null && count >= perSource) continue
    perSourceCounts.set(sourceKey, count + 1)
    afterPerSource.push({ item, index, sourceKey })
  }

  if (total == null || afterPerSource.length <= total) {
    const kept = afterPerSource.map((entry) => entry.item)
    return { kept, trimmed: items.length - kept.length }
  }

  // 第 2 步：总上限生效，按来源分组轮询（round-robin）公平挑选。
  const buckets = new Map<string, Array<{ item: T; index: number }>>()
  for (const entry of afterPerSource) {
    const list = buckets.get(entry.sourceKey) ?? []
    list.push({ item: entry.item, index: entry.index })
    buckets.set(entry.sourceKey, list)
  }

  const orderedKeys: string[] = []
  if (preferredSourceOrder?.length) {
    for (const rawKey of preferredSourceOrder) {
      const key = String(rawKey)
      if (buckets.has(key) && !orderedKeys.includes(key)) orderedKeys.push(key)
    }
  }
  for (const key of buckets.keys()) {
    if (!orderedKeys.includes(key)) orderedKeys.push(key)
  }

  const picked: Array<{ item: T; index: number }> = []
  let round = 0
  while (picked.length < total) {
    let progressed = false
    for (const key of orderedKeys) {
      if (picked.length >= total) break
      const bucket = buckets.get(key)
      if (bucket && round < bucket.length) {
        picked.push(bucket[round])
        progressed = true
      }
    }
    if (!progressed) break
    round += 1
  }

  picked.sort((a, b) => a.index - b.index)
  const kept = picked.map((entry) => entry.item)
  return { kept, trimmed: items.length - kept.length }
}

/** 面向用户的简短摘要文字（如「AI 自定」「每题 2 道」「每题 2 道 · 最多 6 道」）。 */
export function formatCountLimitSummary(
  config: Pick<AttackPackConfig, 'countMode' | 'perQuestionCount' | 'fixedTotalCount' | 'maxTotalCount'>,
): string {
  const per = configuredPerQuestionCount(config)
  const cap = config.maxTotalCount != null ? clampTotalCount(config.maxTotalCount) : null
  if (config.countMode === 'fixed_total') {
    return `固定 ${configuredTotalCap(config) ?? config.fixedTotalCount} 道`
  }
  const head = per != null ? `每题 ${per} 道` : 'AI 自定'
  return cap != null ? `${head} · 最多 ${cap} 道` : head
}
