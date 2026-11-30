import { getPalaceEditorApi } from '@/modules/content/public'
import { getPalaceQuizQuestionsApi } from '@/modules/quiz/domain/quiz-entity/api'
import type {
  FreestyleCard,
  PalaceQuizQuestion,
  PalaceQuizQuestionDraft,
} from '@/shared/api/contracts'
import {
  ATTACK_PACK_QUESTION_TYPE_OPTIONS,
  type AttackPackQuestionType,
} from '@/widgets/quiz-wrong-export/attackPackConfig'
import type { QuizUnitBindingData } from '../quizUnitBindingData'
import { extractUnitKnowledgePoints } from './previewModel'
import {
  extractParsedJsonRoot,
  parseExternalAiRemediationJson,
  type RemediationParseResult,
  type RemediationQuestionItem,
} from './remediationJsonParser'
import type { PalaceLiveSnapshot } from './unitStatusModel'
import type { AutomaticRemediationJob } from './useAutomaticRemediation'

export type SupplementDifficultyMode = 'auto' | 'L1' | 'L2' | 'L3' | 'mixed'
export type SupplementCountMode = 'auto' | 'fixed_total' | 'per_unit'
export type SupplementTypeMode = 'smart_mix' | 'interactive_focus' | 'classic_only' | 'custom'

export interface SupplementQuestionsConfig {
  difficultyMode: SupplementDifficultyMode
  countMode: SupplementCountMode
  fixedTotalCount: number
  perUnitCount: number
  typeMode: SupplementTypeMode
  selectedTypes: AttackPackQuestionType[]
  extraInstruction: string
}

export const SUPPLEMENT_DIFFICULTY_OPTIONS: ReadonlyArray<{
  id: SupplementDifficultyMode
  label: string
}> = [
  { id: 'auto', label: 'AI 判断缺口' },
  { id: 'L1', label: 'L1 基础扫盲' },
  { id: 'L2', label: 'L2 易混辨析' },
  { id: 'L3', label: 'L3 情境拔高' },
  { id: 'mixed', label: '阶梯混搭' },
]

export const SUPPLEMENT_COUNT_OPTIONS: ReadonlyArray<{
  id: SupplementCountMode
  label: string
}> = [
  { id: 'auto', label: 'AI 自定' },
  { id: 'fixed_total', label: '固定总数' },
  { id: 'per_unit', label: '每单元' },
]

export const SUPPLEMENT_TYPE_MODE_OPTIONS: ReadonlyArray<{
  id: SupplementTypeMode
  label: string
}> = [
  { id: 'smart_mix', label: 'AI 智能混搭' },
  { id: 'interactive_focus', label: '偏重多点交互' },
  { id: 'classic_only', label: '仅传统选判' },
  { id: 'custom', label: '自选题型' },
]

export const SUPPLEMENT_QUESTION_TYPE_OPTIONS = ATTACK_PACK_QUESTION_TYPE_OPTIONS

export const DEFAULT_SUPPLEMENT_CONFIG: SupplementQuestionsConfig = {
  difficultyMode: 'auto',
  countMode: 'auto',
  fixedTotalCount: 10,
  perUnitCount: 2,
  typeMode: 'smart_mix',
  selectedTypes: ['single_choice', 'matching', 'statement_set'],
  extraInstruction: '',
}

const STORAGE_KEY = 'memory-anki:palace-supplement-config:v1'

const ALL_TYPES: AttackPackQuestionType[] = [
  'matching',
  'categorization',
  'ordering',
  'statement_set',
  'cloze_choice',
  'single_choice',
  'multiple_choice',
  'true_false',
]

const CLASSIC_TYPES: AttackPackQuestionType[] = [
  'single_choice',
  'multiple_choice',
  'true_false',
]

const PROTOCOL_LINES: Record<AttackPackQuestionType, string> = {
  matching: '`matching`（连线 3~5 组）：`pairs:[["左项","右项"],...]`',
  categorization: '`categorization`（归类 2~3 类 × 4~6 项）：`groups:{"类目":["项1","项2"]}`',
  ordering: '`ordering`（排序 3~5 步，按正解顺序给）：`order:["第1步","第2步",...]`',
  statement_set: '`statement_set`（连判 3~4 条）：`statements:[["陈述句",true],["错句",false,"一句纠偏"]]`',
  cloze_choice: '`cloze_choice`（词卡填空 2~3 空）：`template:"含{{正解1}}与{{正解2}}"`,`distractors:["干扰1","干扰2"]`',
  single_choice: '`single_choice`（单选）：`options:["A","B","C","D"]`,`answer:"B"`',
  multiple_choice: '`multiple_choice`（多选）：`options:["A","B","C","D"]`,`answer:["A","C"]`',
  true_false: '`true_false`（判断）：`answer:true|false`,`false_exp:"错因"`',
}

export function sanitizeSupplementConfig(
  raw: Partial<SupplementQuestionsConfig> | null | undefined,
): SupplementQuestionsConfig {
  const validDiff = new Set<SupplementDifficultyMode>(['auto', 'L1', 'L2', 'L3', 'mixed'])
  const validCount = new Set<SupplementCountMode>(['auto', 'fixed_total', 'per_unit'])
  const validTypeMode = new Set<SupplementTypeMode>(['smart_mix', 'interactive_focus', 'classic_only', 'custom'])
  const validTypes = new Set<AttackPackQuestionType>(ALL_TYPES)

  const difficultyMode = raw?.difficultyMode && validDiff.has(raw.difficultyMode)
    ? raw.difficultyMode
    : DEFAULT_SUPPLEMENT_CONFIG.difficultyMode
  const countMode = raw?.countMode && validCount.has(raw.countMode)
    ? raw.countMode
    : DEFAULT_SUPPLEMENT_CONFIG.countMode
  const fixedTotalCount = Number.isFinite(raw?.fixedTotalCount)
    ? Math.max(1, Math.min(50, Math.round(raw!.fixedTotalCount!)))
    : DEFAULT_SUPPLEMENT_CONFIG.fixedTotalCount
  const perUnitCount = Number.isFinite(raw?.perUnitCount)
    ? Math.max(1, Math.min(10, Math.round(raw!.perUnitCount!)))
    : DEFAULT_SUPPLEMENT_CONFIG.perUnitCount
  const typeMode = raw?.typeMode && validTypeMode.has(raw.typeMode)
    ? raw.typeMode
    : DEFAULT_SUPPLEMENT_CONFIG.typeMode
  const selectedTypes = Array.isArray(raw?.selectedTypes)
    ? raw.selectedTypes.filter((t): t is AttackPackQuestionType => validTypes.has(t))
    : DEFAULT_SUPPLEMENT_CONFIG.selectedTypes
  const extraInstruction = typeof raw?.extraInstruction === 'string'
    ? raw.extraInstruction.slice(0, 300)
    : ''

  return {
    difficultyMode,
    countMode,
    fixedTotalCount,
    perUnitCount,
    typeMode,
    selectedTypes: selectedTypes.length > 0 ? selectedTypes : ['single_choice'],
    extraInstruction,
  }
}

export function readSupplementConfig(): SupplementQuestionsConfig {
  if (typeof window === 'undefined') return { ...DEFAULT_SUPPLEMENT_CONFIG }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return { ...DEFAULT_SUPPLEMENT_CONFIG }
    return sanitizeSupplementConfig(JSON.parse(raw) as Partial<SupplementQuestionsConfig>)
  } catch {
    return { ...DEFAULT_SUPPLEMENT_CONFIG }
  }
}

export function saveSupplementConfig(config: SupplementQuestionsConfig): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(sanitizeSupplementConfig(config)))
  } catch {
    // Ignore storage quota errors.
  }
}

function buildDifficultyDirective(mode: SupplementDifficultyMode): string {
  if (mode === 'L1') {
    return '【难度档位：L1 基础扫盲】聚焦核心人名、著作、时期脉络、分类与基本定义，题干直白清晰、低门槛建锚点，每题 `tier` 填 `"L1"`。'
  }
  if (mode === 'L2') {
    return '【难度档位：L2 易混辨析】聚焦同章相近概念、对立流派、容易张冠李戴的细节边界对比，干扰项取自同章真实概念，每题 `tier` 填 `"L2"`。'
  }
  if (mode === 'L3') {
    return '【难度档位：L3 情境拔高】构造陌生教学情境、文献观点理解或因果反向推理，避免直接背诵定义，贴近考研真题迁移深度，每题 `tier` 填 `"L3"`。'
  }
  if (mode === 'mixed') {
    return '【难度档位：阶梯混搭】按 L1 基础扫盲 → L2 易混辨析 → L3 情境拔高 三个梯度均衡分布，并在每题准确标注 `tier`（`"L1"` / `"L2"` / `"L3"`）。'
  }
  return '【难度档位：AI 自行判断缺口】先分析下方「已有题目」覆盖了哪些考点和难度档位，再优先补齐缺失的知识点与薄弱档位（缺基础补 `L1`，基础已有则补 `L2` 辨析或 `L3` 迁移），每题准确标注 `tier`。'
}

function buildCountDirective(config: SupplementQuestionsConfig, unitCount: number, palaceCount: number, palaceIndex: number): string {
  if (config.countMode === 'fixed_total') {
    const target = palaceCount > 1
      ? Math.floor(config.fixedTotalCount / palaceCount) + (palaceIndex < config.fixedTotalCount % palaceCount ? 1 : 0)
      : config.fixedTotalCount
    return `【题量要求】本宫殿生成恰好 ${target} 道高质量新题，按知识点缺口合理分配。`
  }
  if (config.countMode === 'per_unit') {
    const total = Math.max(1, unitCount) * config.perUnitCount
    return `【题量要求】为下方每个单元各补充 ${config.perUnitCount} 道新题（本宫殿共约 ${total} 道）。`
  }
  return '【题量要求】根据导图体量与现有题库缺口自行决定最合适的题量（通常 4~10 道，多点交互题可一题覆盖整块基础）。'
}

function buildTypeDirective(config: SupplementQuestionsConfig): {
  directive: string
  allowedTypes: AttackPackQuestionType[]
} {
  if (config.typeMode === 'interactive_focus') {
    return {
      directive:
        '【题型偏好】80% 以上优先使用多点富交互题型（`matching`、`categorization`、`ordering`、`statement_set`、`cloze_choice`），一题扫平一片关联考点。',
      allowedTypes: ALL_TYPES,
    }
  }
  if (config.typeMode === 'classic_only') {
    return {
      directive:
        '【题型偏好】仅使用传统选判题型（`single_choice`、`multiple_choice`、`true_false`），贴近考场客观题手感。',
      allowedTypes: CLASSIC_TYPES,
    }
  }
  if (config.typeMode === 'custom') {
    const allowed = config.selectedTypes.length > 0 ? config.selectedTypes : ['single_choice' as const]
    return {
      directive: `【题型偏好】只允许使用以下指定题型：${allowed.map((t) => `\`${t}\``).join('、')}，严禁输出其他题型。`,
      allowedTypes: allowed,
    }
  }
  return {
    directive:
      '【题型偏好】根据考点形态智能混搭题型（多人物/对应关系用 `matching` 或 `categorization`，阶段脉络用 `ordering`，多条细节辨析用 `statement_set`，核心关键词用 `cloze_choice`，情景分析用 `single_choice`/`multiple_choice`）。',
    allowedTypes: ALL_TYPES,
  }
}

export interface SupplementPalaceMaterial {
  palaceId: number
  palaceTitle: string
  units: Array<{ unitId: string; unitTitle: string; outline: string }>
  existingQuestions: PalaceQuizQuestion[]
  fullOutline?: string
}

export function buildSupplementPalacePrompt({
  material,
  config,
  palaceCount = 1,
  palaceIndex = 0,
}: {
  material: SupplementPalaceMaterial
  config: SupplementQuestionsConfig
  palaceCount?: number
  palaceIndex?: number
}): string {
  const safe = sanitizeSupplementConfig(config)
  const { directive: typeDirective, allowedTypes } = buildTypeDirective(safe)
  const protocolTypes = allowedTypes.map((t, i) => `${i + 1}. ${PROTOCOL_LINES[t]}`).join('\n')

  const unitBlocks = material.fullOutline || (material.units.length > 0
    ? material.units.map((u) => `### 单元：${u.unitTitle}\n${u.outline || '（无详细子条目，请围绕本标题核心考点出题）'}`).join('\n\n')
    : `### 宫殿：${material.palaceTitle}\n（暂无拆分单元）`)

  const existingSummary = material.existingQuestions.length > 0
    ? material.existingQuestions
        .map((q, idx) => `${idx + 1}. [${q.question_type}] ${q.stem.replace(/\s+/g, ' ')}`)
        .join('\n')
    : '（当前宫殿暂无题目，属于空白题库，请全面覆盖核心考点）'

  const extraLine = safe.extraInstruction.trim()
    ? `\n【用户补充要求】${safe.extraInstruction.trim()}`
    : ''

  return `你是专业出题教练，正在为记忆宫殿「${material.palaceTitle}」（palace_id=${material.palaceId}）补充正式题库题目。

${buildDifficultyDirective(safe.difficultyMode)}
${buildCountDirective(safe, material.units.length, palaceCount, palaceIndex)}
${typeDirective}${extraLine}

【查漏补缺与事实严谨】
1. 严格依据下方「导图内容」出题，严禁编造导图外的人物、年份或观点。
2. 对照下方「已有题目」，严禁原样重复已考过的题干或完全相同的考察角度；优先补齐尚未出题的知识点和缺失难度档位。
3. 每题 \`exp\` 用 30~80 字讲清核心依据与易混点，\`trap\` 用一句话点明记忆抓手或常见坑。

【紧凑 JSON 输出协议】
只输出单个合法 JSON 对象：\`{"q":[...]}\`（严禁寒暄或多余说明）。
每题共用字段：\`p\` 固定填 \`${material.palaceId}\` / \`u\` 所属单元名 / \`tier\` 填 \`"L1"\` 或 \`"L2"\` 或 \`"L3"\` / \`type\` 题型 / \`stem\` 题干 / \`trap\` 一句提醒 / \`exp\` 解析。
允许题型字段：
${protocolTypes}

【示例】
{"q":[{"p":${material.palaceId},"u":"${material.units[0]?.unitTitle ?? material.palaceTitle}","tier":"L1","type":"single_choice","stem":"题干正文","options":["选项A","选项B","选项C","选项D"],"answer":"B","trap":"一句话记忆抓手","exp":"核心考点解析。"}]}

【导图内容】
${unitBlocks}

【本宫殿已有题目（共 ${material.existingQuestions.length} 道，供避重与查漏参考）】
${existingSummary}`
}

export async function buildSupplementPackJobs({
  selectedPalaces,
  cards,
  bindingData,
  config,
}: {
  selectedPalaces: readonly PalaceLiveSnapshot[]
  cards: readonly FreestyleCard[]
  bindingData: QuizUnitBindingData | null
  config: SupplementQuestionsConfig
}): Promise<{
  jobs: AutomaticRemediationJob[]
  combinedPrompt: string
}> {
  if (selectedPalaces.length === 0) {
    return { jobs: [], combinedPrompt: '' }
  }

  const cardByUnitId = new Map<string, Extract<FreestyleCard, { type: 'mindmap_branch' }>>()
  for (const card of cards) {
    if (card.type === 'mindmap_branch' && card.unit_id) {
      cardByUnitId.set(card.unit_id, card)
    }
  }

  const materials = await Promise.all(
    selectedPalaces.map(async (palace): Promise<SupplementPalaceMaterial> => {
      const [editor, questions] = await Promise.all([
        getPalaceEditorApi(palace.palaceId),
        getPalaceQuizQuestionsApi(palace.palaceId),
      ])
      const editorDoc = editor.editor_doc
      const palaceTitle =
        editor.palace?.title
        || palace.title
      const existingQuestions =
        questions.items ?? []

      const units = palace.units.map((unit) => {
        const card = cardByUnitId.get(unit.unitId)
        const memberUids = bindingData?.members[unit.unitId] ?? card?.node_uids ?? []
        const extracted = extractUnitKnowledgePoints({
          editorDoc,
          unitTitle: unit.title,
          memberNodeUids: memberUids,
          anchorUid: card?.anchor_uid,
        })
        return {
          unitId: unit.unitId,
          unitTitle: unit.title,
          outline: extracted.outline,
        }
      })

      return {
        palaceId: palace.palaceId,
        palaceTitle,
        units,
        existingQuestions,
        fullOutline: extractUnitKnowledgePoints({ editorDoc, unitTitle: palaceTitle, memberNodeUids: [] }).outline,
      }
    }),
  )

  const jobs: AutomaticRemediationJob[] = materials.flatMap((material, palaceIndex) => config.countMode === 'fixed_total' && palaceIndex >= config.fixedTotalCount ? [] : [{
    palaceId: material.palaceId,
    prompt: buildSupplementPalacePrompt({
      material,
      config,
      palaceCount: materials.length,
      palaceIndex,
    }),
  }])

  return {
    jobs,
    combinedPrompt: jobs.map((j) => j.prompt).join('\n\n========\n\n'),
  }
}

export function parseSupplementQuestionsJson(
  rawText: string,
  {
    selectedPalaces,
    cards,
    bindingData,
    fallbackPalaceId,
  }: {
    selectedPalaces: readonly PalaceLiveSnapshot[]
    cards: readonly FreestyleCard[]
    bindingData: QuizUnitBindingData | null
    fallbackPalaceId?: number | null
  },
): RemediationParseResult {
  const root = extractParsedJsonRoot(rawText)
  const record = root && typeof root === 'object' ? root as Record<string, unknown> : null
  const list = Array.isArray(root) ? root : record?.q ?? record?.questions ?? record?.items
  const result: RemediationParseResult = {
    items: [], diagnoses: [], errors: [], rawArrayCount: Array.isArray(list) ? list.length : 0,
    envelopeDetected: !Array.isArray(root) && Array.isArray(list),
  }
  if (!Array.isArray(list)) {
    result.errors.push({ index: 0, message: '请提供包含题目数组的完整 JSON' })
    return result
  }
  const palaceById = new Map(selectedPalaces.map((palace) => [palace.palaceId, palace]))
  const defaultPalace = palaceById.get(fallbackPalaceId ?? 0) ?? selectedPalaces[0]
  list.forEach((entry, index) => {
    if (!entry || typeof entry !== 'object') {
      result.errors.push({ index: index + 1, message: `第 ${index + 1} 项不是合法题目` })
      return
    }
    const item = entry as Record<string, unknown>
    const hint = item.p ?? item.palace_id ?? item.palaceId
    const palace = hint == null ? defaultPalace : palaceById.get(Number(hint))
    if (!palace) {
      result.errors.push({ index: index + 1, message: `第 ${index + 1} 题不属于所选宫殿` })
      return
    }
    // Resolve the palace before the unit. Remapping ids after parsing can attach
    // another palace's card/node to an otherwise correctly labelled question.
    const parsed = parseExternalAiRemediationJson(JSON.stringify([
      { ...item, palace_id: palace.palaceId },
    ]), {
      roundNumber: 1,
      promptStrategy: 'adaptive_tiered',
      cards: cards.filter((card) => 'palace_id' in card && card.palace_id === palace.palaceId),
      bindingData,
      mainQuestions: [],
      fallbackPalaceId: palace.palaceId,
      fallbackUnitId: palace.units[0]?.unitId ?? null,
    })
    result.items.push(...parsed.items)
    result.errors.push(...parsed.errors.map((error) => ({ ...error, index: index + 1 })))
  })
  return result
}
export function toSupplementQuestionDraft(item: RemediationQuestionItem): PalaceQuizQuestionDraft {
  return {
    question_type: item.question_type,
    stem: item.stem,
    options: item.options,
    answer_payload: item.answer_payload,
    analysis: item.analysis,
    source_meta: {
      ...item.source_meta,
      source_kind: 'external_ai_supplement',
      generation_mode: 'palace_supplement',
      remediation_tier: item.remediationMeta.tier || item.source_meta.remediation_tier || null,
      trap_note: item.remediationMeta.trapNote || item.source_meta.trap_note || null,
    },
  }
}
