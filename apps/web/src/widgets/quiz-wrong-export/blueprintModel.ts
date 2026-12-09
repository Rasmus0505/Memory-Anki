/**
 * 命题蓝图：正式出题之前，AI 先给出「这次要考哪几个点、怎么问、干扰项从哪来」。
 *
 * AI 出题的通病是跑偏到相邻考点，而学习者要等题出完才发现。蓝图把跑偏拦在出题之前：
 * 一次便宜的前置调用（几百 token），换来学习者可以删掉不想考的点、改掉问法。
 */

/** 一个考点：考什么、怎么问、三个干扰项分别从哪来。 */
export interface BlueprintPoint {
  id: string
  /** 考哪个知识点 */
  point: string
  /** 怎么问（具体情境，不写「出一道选择题」） */
  ask: string
  /** 干扰项来源：导图节点 + 构造手法 */
  traps: string[]
}

export interface Blueprint {
  points: BlueprintPoint[]
}

export interface BlueprintParseResult {
  blueprint: Blueprint
  errors: string[]
}

const MAX_POINTS = 8
const MAX_TRAPS = 4

let lastPointId = 0

function nextPointId(): string {
  lastPointId += 1
  return `bp-${lastPointId}`
}

function cleanText(value: unknown, limit: number): string {
  if (typeof value !== 'string') return ''
  return value.replace(/\s+/g, ' ').trim().slice(0, limit)
}

/** 从模型回复里取出第一个合法 JSON 对象（模型偶尔会带寒暄或代码围栏）。 */
export function extractJsonObject(rawText: string): unknown | null {
  const trimmed = (rawText || '').trim()
  if (!trimmed) return null
  const start = trimmed.indexOf('{')
  const end = trimmed.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try {
    return JSON.parse(trimmed.slice(start, end + 1))
  } catch {
    return null
  }
}

export function parseBlueprint(
  rawText: string,
  options?: { maxPoints?: number | null },
): BlueprintParseResult {
  const root = extractJsonObject(rawText)
  if (!root || typeof root !== 'object') {
    return { blueprint: { points: [] }, errors: ['AI 没有返回可用的命题蓝图，请重试。'] }
  }
  const rawPoints = (root as { points?: unknown }).points
  if (!Array.isArray(rawPoints)) {
    return { blueprint: { points: [] }, errors: ['命题蓝图格式不对，请重试。'] }
  }

  const maxPoints = options?.maxPoints != null && Number.isFinite(options.maxPoints) && options.maxPoints >= 1
    ? Math.min(MAX_POINTS, Math.floor(options.maxPoints))
    : MAX_POINTS

  const points: BlueprintPoint[] = []
  const errors: string[] = []
  for (const [index, item] of rawPoints.entries()) {
    if (points.length >= maxPoints) break
    if (!item || typeof item !== 'object') continue
    const record = item as Record<string, unknown>
    const point = cleanText(record.point, 80)
    const ask = cleanText(record.ask, 120)
    if (!point) {
      errors.push(`第 ${index + 1} 个考点没有写考什么，已丢弃。`)
      continue
    }
    const traps = Array.isArray(record.traps)
      ? record.traps.map((trap) => cleanText(trap, 60)).filter(Boolean).slice(0, MAX_TRAPS)
      : []
    points.push({ id: nextPointId(), point, ask, traps })
  }

  if (!points.length) {
    return { blueprint: { points: [] }, errors: ['AI 没有给出任何考点，请重试。'] }
  }
  return { blueprint: { points }, errors }
}

/** 学习者删掉/改过的考点，写回出题提示词，让 AI 照着这份方案出题。 */
export function renderBlueprintDirective(blueprint: Blueprint): string {
  const points = blueprint.points.filter((item) => item.point.trim())
  if (!points.length) return ''
  const blocks = points.map((item, index) => {
    const traps = item.traps.length
      ? `\n  干扰项：${item.traps.map((trap) => `「${trap}」`).join('、')}`
      : ''
    return `${index + 1}. 考点：${item.point}${item.ask ? `\n  怎么问：${item.ask}` : ''}${traps}`
  })
  return [
    '【本次命题蓝图（学习者已确认，请严格照此出题）】',
    ...blocks,
    '',
    '要求：每个考点出 1 道题；考点之间不要互相重复；不要出蓝图之外的考点。',
    '学习者删掉的考点不要再出。',
  ].join('\n')
}

/** 生成蓝图的提示词：只出方案，不出题。 */
export function buildBlueprintPrompt(args: {
  subject: string
  chapter: string
  palaceTitle: string
  outline: string
  wrongStem: string
  options: readonly { id?: string; text?: string }[]
  selectedText: string
  correctText: string
  wrongHistory?: readonly string[]
  /** 精确考点数量（对应「每题指定」等明确题量） */
  exactPoints?: number | null
  /** 考点数量上限（对应单次总上限） */
  maxPoints?: number | null
}): string {
  const options = args.options
    .map((option) => `${option.id ?? ''}. ${String(option.text ?? '').trim()}`)
    .join('\n')
  const history = (args.wrongHistory ?? []).filter(Boolean)
  const historyBlock = history.length
    ? ['【这些知识点上他以前还错在哪】', ...history.map((item) => `  - ${item}`), ''].join('\n')
    : ''
  const exact = args.exactPoints != null && args.exactPoints >= 1 ? Math.min(MAX_POINTS, Math.floor(args.exactPoints)) : null
  const max = args.maxPoints != null && args.maxPoints >= 1 ? Math.min(MAX_POINTS, Math.floor(args.maxPoints)) : null
  const countPhrase = exact != null
    ? `恰好 ${exact} 个真正不同的考点（严禁超过 ${exact} 个，`
    : max != null
      ? `${max === 1 ? '1' : `1~${max}`} 个真正不同的考点（严禁超过 ${max} 个，`
      : '2~4 个真正不同的考点（'

  return `## 他刚做错的题

题干：${args.wrongStem}
选项：
${options}
他的误选：${args.selectedText}
正确答案：${args.correctText}

${historyBlock}## 导图内容（考点与干扰项的唯一来源）

${args.outline}

## 学习位置

学科：${args.subject} ｜ 章节：${args.chapter} ｜ 宫殿：${args.palaceTitle}

## 输出

请仿照本学科历年考研真题的设问方式规划 ${countPhrase}严禁「某研究者评价/专题索引归档」类套壳，严禁 2×2 机械组合凑选项）。
只输出 JSON：
{"points":[{"point":"考哪个精准概念边界","ask":"怎么仿照真题设问（具体角度或情境）","traps":["干扰项1：取自哪个兄弟节点+真话错位法","干扰项2...","干扰项3..."]}]}`
}
