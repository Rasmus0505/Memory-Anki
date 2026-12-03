import {
  getClientPreferenceCacheStatus,
  saveClientPreference,
} from '@/shared/preferences/clientPreferences'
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

/** 题目难度（补漏）。 */
export type AttackPackDifficulty = 'foundation' | 'exam' | 'challenge'
/** 解析详略（补漏和预习共用）。 */
export type AttackPackExplanationDepth = 'brief' | 'standard' | 'deep'
/** 预习每个单元出多少题。 */
export type PreviewCountMode = 'auto' | 'light' | 'dense'
/** 预习用什么题型。 */
export type PreviewTypeMode = 'scan' | 'mixed' | 'choice'

/** 一套保存下来的出题组合（只存可组装的模块，不存素材范围之外的东西）。 */
export interface AttackPackPreset {
  id: string
  name: string
  config: Partial<AttackPackConfig>
}

/** 出题时 AI 需要知道的学习位置：哪门课、哪一章、哪个宫殿。 */
export interface LearnerLocation {
  subject?: string
  chapter?: string
  palace?: string
}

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
  difficulty: AttackPackDifficulty
  explanationDepth: AttackPackExplanationDepth
  /** 考试目标（如「333 教育综合」），写进命题人身份，留空则只用学科名。 */
  examTarget: string
  previewCountMode: PreviewCountMode
  previewTypeMode: PreviewTypeMode
  previewExtraInstruction: string
  presets: AttackPackPreset[]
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
  '{{学科身份}}',
  '{{学习位置}}',
  '{{策略指令}}',
  '{{难度要求}}',
  '{{解析要求}}',
  '{{题量要求}}',
  '{{题型要求}}',
  '{{轮次}}',
  '{{诊断处方}}',
  '{{错因病历}}',
  '{{历史错因链}}',
  '{{附加要求}}',
  '{{JSON协议}}',
] as const

export const DEFAULT_ATTACK_PACK_TEMPLATE = `你是{{学科身份}}。请基于下方知识素材、前序错因病历与错题记录，生成迭代更新后的错因总结与高质量攻坚题。

{{学习位置}}

{{策略指令}}
{{难度要求}}
{{题量要求}}
{{题型要求}}

{{诊断处方}}

{{错因病历}}

{{历史错因链}}

{{附加要求}}

【命题与格式硬约束】
1. 严格双段输出：只输出单个合法 JSON 对象 \`{"d":[...],"q":[...]}\`（\`d\` 为本轮更新后的压缩错因病历，\`q\` 为新题数组），严禁任何寒暄、解释或额外文本；建议紧凑排版防截断。
2. 滚动压缩病历 \`d\`：通读前序错因病历与各轮真实误选，把不再出错的旧坑移入 \`fixed\`，把仍顽固的盲区精炼写入 \`stuck\`（每单元最多 2 条、每条 ≤25 字），\`root\` 严格取 \`blank|confuse|causal|transfer\`，\`next\` 写下轮破局切口（≤25 字）；严禁照抄旧流水账。
3. 严禁跨轮重复：结合导图兄弟节点/相近人物/对立流派设高混淆干扰项，选项均衡，禁“以上都对/绝对”秒猜词；\`matching\` 禁左右字面同词送分，\`categorization\` 每桶 ≥2 项，\`statement_set\` 至少 1 正 1 误且错句附纠偏，\`cloze_choice\` 干扰词须取自同导图同级概念。
4. 严格溯源与解析：\`src\` 填原题 \`original_question_id\`，不得自造或遗漏选中原题；\`trap\` 一句话点破易混边界；\`exp\` {{解析要求}}；严禁捏造页码或真题年份。
5. 事实与答案：知识点必须与导图一致，导图没有的不要编造；每题只有一个无争议的正确答案，答案在选项中的位置要分散。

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
  difficulty: 'exam',
  explanationDepth: 'standard',
  examTarget: '',
  previewCountMode: 'auto',
  previewTypeMode: 'scan',
  previewExtraInstruction: '',
  presets: [],
}

/** 组合里可以保存/套用的模块（学科与考试目标、预习偏好属于「我」，不随组合切换）。 */
export const ATTACK_PACK_PRESET_KEYS = [
  'strategy',
  'difficulty',
  'countMode',
  'fixedTotalCount',
  'typeMode',
  'selectedTypes',
  'explanationDepth',
  'materialScope',
  'extraInstruction',
] as const satisfies ReadonlyArray<keyof AttackPackConfig>

/** 内置的几套常用组合：一键套用，再按需微调。 */
export const BUILTIN_ATTACK_PACK_PRESETS: readonly AttackPackPreset[] = [
  {
    id: 'builtin:sprint',
    name: '考前冲刺',
    config: { strategy: 'adaptive_tiered', difficulty: 'exam', countMode: 'auto', typeMode: 'smart_mix', explanationDepth: 'standard', materialScope: 'wrong_with_mindmap', extraInstruction: '' },
  },
  {
    id: 'builtin:foundation',
    name: '基础扫盲',
    config: { strategy: 'anchor_breakdown', difficulty: 'foundation', countMode: 'per_question_2', typeMode: 'interactive_focus', explanationDepth: 'deep', materialScope: 'wrong_with_mindmap', extraInstruction: '' },
  },
  {
    id: 'builtin:confusion',
    name: '易混辨析',
    config: { strategy: 'sibling_trap', difficulty: 'exam', countMode: 'per_question_1', typeMode: 'smart_mix', explanationDepth: 'standard', materialScope: 'wrong_with_mindmap', extraInstruction: '' },
  },
  {
    id: 'builtin:real_exam',
    name: '真题仿真',
    config: { strategy: 'exam_transfer', difficulty: 'challenge', countMode: 'per_question_1', typeMode: 'custom', selectedTypes: ['single_choice', 'multiple_choice'], explanationDepth: 'standard', materialScope: 'wrong_with_mindmap', extraInstruction: '' },
  },
  {
    id: 'builtin:quick',
    name: '快速过一遍',
    config: { strategy: 'adaptive_tiered', difficulty: 'exam', countMode: 'per_question_1', typeMode: 'custom', selectedTypes: ['statement_set', 'true_false', 'single_choice'], explanationDepth: 'brief', materialScope: 'wrong_with_mindmap', extraInstruction: '' },
  },
]

export const MAX_SAVED_PRESETS = 8

function sameModuleValue(a: unknown, b: unknown) {
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((item) => b.includes(item))
  return a === b
}

/** 当前配置正好是哪个组合（内置或自己存的）；都对不上就是「自定义」。 */
export function matchAttackPackPreset(config: AttackPackConfig): AttackPackPreset | null {
  const mine = pickPresetModules(config)
  for (const preset of [...config.presets, ...BUILTIN_ATTACK_PACK_PRESETS]) {
    const theirs = pickPresetModules(applyAttackPackPreset(config, preset))
    if (ATTACK_PACK_PRESET_KEYS.every((key) => sameModuleValue(mine[key], theirs[key]))) return preset
  }
  return null
}

export function applyAttackPackPreset(config: AttackPackConfig, preset: AttackPackPreset): AttackPackConfig {
  return sanitizeAttackPackConfig({ ...config, ...preset.config, presets: config.presets })
}

export function pickPresetModules(config: AttackPackConfig): Partial<AttackPackConfig> {
  const picked: Partial<AttackPackConfig> = {}
  for (const key of ATTACK_PACK_PRESET_KEYS) {
    ;(picked as Record<string, unknown>)[key] = Array.isArray(config[key]) ? [...(config[key] as unknown[])] : config[key]
  }
  if (config.countMode !== 'fixed_total') delete picked.fixedTotalCount
  if (config.typeMode !== 'custom') delete picked.selectedTypes
  return picked
}

export const ATTACK_PACK_CONFIG_STORAGE_KEY = 'memory_anki.attack_pack_config.v1'
const STORAGE_KEY = ATTACK_PACK_CONFIG_STORAGE_KEY
const VALID_TYPES = new Set<AttackPackQuestionType>(
  ATTACK_PACK_QUESTION_TYPE_OPTIONS.map((item) => item.id),
)

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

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
    difficulty: input.difficulty === 'foundation' || input.difficulty === 'challenge' ? input.difficulty : 'exam',
    explanationDepth: input.explanationDepth === 'brief' || input.explanationDepth === 'deep' ? input.explanationDepth : 'standard',
    examTarget: typeof input.examTarget === 'string' ? input.examTarget.slice(0, 40) : '',
    previewCountMode: input.previewCountMode === 'light' || input.previewCountMode === 'dense' ? input.previewCountMode : 'auto',
    previewTypeMode: input.previewTypeMode === 'mixed' || input.previewTypeMode === 'choice' ? input.previewTypeMode : 'scan',
    previewExtraInstruction: typeof input.previewExtraInstruction === 'string' ? input.previewExtraInstruction : '',
    presets: Array.isArray(input.presets)
      ? input.presets
          .filter((preset): preset is AttackPackPreset => isRecord(preset) && typeof preset.id === 'string' && typeof preset.name === 'string' && isRecord(preset.config))
          .slice(0, MAX_SAVED_PRESETS)
          .map((preset) => ({ id: preset.id, name: preset.name.slice(0, 20), config: { ...preset.config } }))
      : [],
  }
}

export function readAttackPackConfig(): AttackPackConfig {
  const cached = getClientPreferenceCacheStatus('attack_pack_config', isRecord)
  if (cached.value) {
    return sanitizeAttackPackConfig(cached.value as Partial<AttackPackConfig>)
  }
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
  void saveClientPreference('attack_pack_config', sanitized as unknown as Record<string, unknown>)
  return sanitized
}
