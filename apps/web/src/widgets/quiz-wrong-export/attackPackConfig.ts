import type { RemediationPromptStrategy } from './remediationPrompts'

export type AttackPackMaterialScope =
  | 'wrong_with_mindmap'
  | 'wrong_only'
  | 'wrong_with_full_palace'

export type AttackPackSourceCountMode = 'all' | 'count' | 'percent'

export type AttackPackCountMode =
  | 'auto'
  | 'per_question_1'
  | 'per_question_2'
  | 'fixed_total'

export type AttackPackTypeMode =
  | 'smart_mix'
  | 'interactive_focus'
  | 'custom'

export type AttackPackQuestionType =
  | 'single_choice'
  | 'multiple_choice'
  | 'true_false'
  | 'matching'
  | 'categorization'
  | 'ordering'
  | 'statement_set'
  | 'cloze_choice'

export interface AttackPackConfig {
  materialScope: AttackPackMaterialScope
  includeAnswerInfo: boolean
  sourceCountMode: AttackPackSourceCountMode
  sourceCount: number
  sourcePercent: number
  countMode: AttackPackCountMode
  fixedTotalCount: number
  typeMode: AttackPackTypeMode
  selectedTypes: AttackPackQuestionType[]
  strategy: RemediationPromptStrategy
  customTemplate: string | null
  extraInstruction: string
}

export const ATTACK_PACK_QUESTION_TYPE_OPTIONS: ReadonlyArray<{
  id: AttackPackQuestionType
  label: string
}> = [
  { id: 'single_choice', label: '单选' },
  { id: 'multiple_choice', label: '多选' },
  { id: 'true_false', label: '判断' },
  { id: 'matching', label: '连线匹配' },
  { id: 'categorization', label: '分桶归类' },
  { id: 'ordering', label: '脉络排序' },
  { id: 'statement_set', label: '连判组' },
  { id: 'cloze_choice', label: '词卡填空' },
]

export const PROMPT_TEMPLATE_VARIABLES = [
  '{{策略指令}}',
  '{{题量要求}}',
  '{{题型要求}}',
  '{{轮次}}',
  '{{诊断处方}}',
  '{{历史错因链}}',
  '{{附加要求}}',
  '{{JSON协议}}',
] as const

export const DEFAULT_ATTACK_PACK_TEMPLATE = `你是中国教育学考研（333/311）命题专家。请基于下方知识素材与错题诊断记录，生成高质量攻坚题。

{{策略指令}}
{{题量要求}}
{{题型要求}}

{{诊断处方}}

{{历史错因链}}

{{附加要求}}

【命题与格式要求】
1. 禁抠字送分：结合导图兄弟节点/相近人物/对立流派设高混淆干扰项，选项均衡，禁“以上都对/绝对”等秒猜词。
2. 直击错因：针对误选边界设问；\`trap\` 一句话点破易混点；\`exp\` 简明写出考点与关键排除要点（每题约 40~80 字，不写套话）。
3. 事实严谨：严格依据下方导图与原题解析，不捏造页码或真题年份。
4. 紧凑输出：只输出单个合法 JSON 数组（建议紧凑排版、不输出寒暄）；\`src\` 填原题 \`original_question_id\`，无需输出宫殿/节点 ID 或轮次号。

{{JSON协议}}`

export const DEFAULT_ATTACK_PACK_CONFIG: AttackPackConfig = {
  materialScope: 'wrong_with_mindmap',
  includeAnswerInfo: true,
  sourceCountMode: 'all',
  sourceCount: 10,
  sourcePercent: 20,
  countMode: 'auto',
  fixedTotalCount: 6,
  typeMode: 'smart_mix',
  selectedTypes: ['matching', 'statement_set', 'single_choice'],
  strategy: 'adaptive_tiered',
  customTemplate: null,
  extraInstruction: '',
}

const STORAGE_KEY = 'memory_anki.attack_pack_config.v1'
const VALID_TYPES = new Set<AttackPackQuestionType>(
  ATTACK_PACK_QUESTION_TYPE_OPTIONS.map((item) => item.id),
)

export function sanitizeAttackPackConfig(
  raw: Partial<AttackPackConfig> | null | undefined,
): AttackPackConfig {
  const input = raw ?? {}
  const materialScope: AttackPackMaterialScope =
    input.materialScope === 'wrong_only' || input.materialScope === 'wrong_with_full_palace'
      ? input.materialScope
      : 'wrong_with_mindmap'
  const sourceCountMode: AttackPackSourceCountMode =
    input.sourceCountMode === 'count' || input.sourceCountMode === 'percent'
      ? input.sourceCountMode
      : 'all'
  const normalizeSourceNumber = (value: unknown, fallback: number, max: number) => {
    const parsed = typeof value === 'number' || typeof value === 'string' ? Number(value) : NaN
    return Number.isFinite(parsed)
      ? Math.max(1, Math.min(max, Math.round(parsed)))
      : fallback
  }
  const sourceCount = normalizeSourceNumber(
    input.sourceCount, DEFAULT_ATTACK_PACK_CONFIG.sourceCount, Number.MAX_SAFE_INTEGER,
  )
  const sourcePercent = normalizeSourceNumber(
    input.sourcePercent, DEFAULT_ATTACK_PACK_CONFIG.sourcePercent, 100,
  )
  const countMode: AttackPackCountMode =
    input.countMode === 'per_question_1'
    || input.countMode === 'per_question_2'
    || input.countMode === 'fixed_total'
      ? input.countMode
      : 'auto'
  const fixedTotalCount = Math.max(
    1,
    Math.min(30, Math.round(Number(input.fixedTotalCount) || DEFAULT_ATTACK_PACK_CONFIG.fixedTotalCount)),
  )
  const typeMode: AttackPackTypeMode =
    input.typeMode === 'interactive_focus' || input.typeMode === 'custom'
      ? input.typeMode
      : 'smart_mix'
  const filteredTypes = Array.isArray(input.selectedTypes)
    ? Array.from(new Set(input.selectedTypes.filter((t): t is AttackPackQuestionType => VALID_TYPES.has(t))))
    : []
  const selectedTypes =
    filteredTypes.length > 0 ? filteredTypes : [...DEFAULT_ATTACK_PACK_CONFIG.selectedTypes]
  const strategy: RemediationPromptStrategy =
    input.strategy === 'sibling_trap'
    || input.strategy === 'exam_transfer'
    || input.strategy === 'anchor_breakdown'
    || input.strategy === 'raw_only'
      ? input.strategy
      : 'adaptive_tiered'
  const customTemplate =
    typeof input.customTemplate === 'string' && input.customTemplate.trim().length > 0
      ? input.customTemplate
      : null

  return {
    materialScope,
    includeAnswerInfo: input.includeAnswerInfo !== false,
    sourceCountMode,
    sourceCount,
    sourcePercent,
    countMode,
    fixedTotalCount,
    typeMode,
    selectedTypes,
    strategy,
    customTemplate,
    extraInstruction: typeof input.extraInstruction === 'string' ? input.extraInstruction : '',
  }
}

export function readAttackPackConfig(): AttackPackConfig {
  if (typeof window === 'undefined') return { ...DEFAULT_ATTACK_PACK_CONFIG }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return { ...DEFAULT_ATTACK_PACK_CONFIG }
    return sanitizeAttackPackConfig(JSON.parse(raw) as Partial<AttackPackConfig>)
  } catch {
    return { ...DEFAULT_ATTACK_PACK_CONFIG }
  }
}

export function saveAttackPackConfig(config: AttackPackConfig): AttackPackConfig {
  const sanitized = sanitizeAttackPackConfig(config)
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(sanitized))
    } catch {
      // Ignore storage quota errors
    }
  }
  return sanitized
}
