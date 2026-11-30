import { getPalaceEditorApi } from '@/modules/content/public'
import { REVIEW_CONDENSED_SOURCE_KIND } from '@/modules/quiz/public'
import type {
  FreestyleCard,
  PalaceQuizQuestion,
  PalaceQuizQuestionDraft,
} from '@/shared/api/contracts'
import {
  DIAGNOSIS_ROOT_CAUSE_LABELS,
  type RemediationDiagnosisEntry,
} from '@/widgets/quiz-wrong-export/diagnosisMemory'
import type { QuizUnitBindingData } from '../quizUnitBindingData'
import { extractUnitKnowledgePoints } from '../remediation/previewModel'
import {
  extractParsedJsonRoot,
  parseExternalAiRemediationJson,
  type RemediationParseResult,
  type RemediationQuestionItem,
} from '../remediation/remediationJsonParser'
import type { UnitLiveSnapshot } from '../remediation/unitStatusModel'

export type CondensedReviewStyle = 'skeleton_trap' | 'exam_transfer' | 'exam_sim'

export const CONDENSED_STYLE_OPTIONS: ReadonlyArray<{
  id: CondensedReviewStyle
  label: string
}> = [
  { id: 'skeleton_trap', label: '骨架体检' },
  { id: 'exam_transfer', label: '情境迁移' },
  { id: 'exam_sim', label: '真题仿真' },
]

export const CONDENSED_POINT_BUDGET_PRESETS = [16, 24, 36] as const
export const DEFAULT_CONDENSED_POINT_BUDGET = 24

const STYLE_STORAGE_KEY = 'memory-anki:condensed-review-config:v1'

export interface CondensedReviewConfig {
  style: CondensedReviewStyle
  maxPointsPerPack: number
}

export const DEFAULT_CONDENSED_CONFIG: CondensedReviewConfig = {
  style: 'skeleton_trap',
  maxPointsPerPack: DEFAULT_CONDENSED_POINT_BUDGET,
}

export interface CondensedUnitMaterial {
  unitId: string
  unitTitle: string
  palaceId: number
  palaceTitle: string
  outline: string
  pointCount: number
  wrongTraps: string[]
}

export interface CondensedReviewBatch {
  batchIndex: number
  label: string
  units: CondensedUnitMaterial[]
  totalPoints: number
  prompt: string
}

export function sanitizeCondensedConfig(
  raw: Partial<CondensedReviewConfig> | null | undefined,
): CondensedReviewConfig {
  const validStyles = new Set<CondensedReviewStyle>(['skeleton_trap', 'exam_transfer', 'exam_sim'])
  const style = raw?.style && validStyles.has(raw.style)
    ? raw.style
    : DEFAULT_CONDENSED_CONFIG.style
  const rawBudget = Number(raw?.maxPointsPerPack)
  const maxPointsPerPack = Number.isFinite(rawBudget)
    ? Math.max(8, Math.min(60, Math.round(rawBudget)))
    : DEFAULT_CONDENSED_CONFIG.maxPointsPerPack
  return { style, maxPointsPerPack }
}

export function readCondensedConfig(): CondensedReviewConfig {
  if (typeof window === 'undefined') return { ...DEFAULT_CONDENSED_CONFIG }
  try {
    const raw = window.localStorage.getItem(STYLE_STORAGE_KEY)
    if (!raw) return { ...DEFAULT_CONDENSED_CONFIG }
    return sanitizeCondensedConfig(JSON.parse(raw) as Partial<CondensedReviewConfig>)
  } catch {
    return { ...DEFAULT_CONDENSED_CONFIG }
  }
}

export function saveCondensedConfig(config: CondensedReviewConfig): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(STYLE_STORAGE_KEY, JSON.stringify(sanitizeCondensedConfig(config)))
  } catch {
    // Ignore storage quota failures.
  }
}

function buildStyleDirective(style: CondensedReviewStyle): string {
  if (style === 'exam_transfer') {
    return `【出题重心：情境迁移防眼熟】
为每个单元出 1~2 道高信息量迁移题，严禁直接背定义；构造陌生教学情境、文献观点或反向因果推理，优先用 \`single_choice\` / \`multiple_choice\` / \`statement_set\`，把下方历史易混点埋成强干扰项。`
  }
  if (style === 'exam_sim') {
    return `【出题重心：真题仿真换皮】
为每个单元出 1~2 道考研客观题（仅用 \`single_choice\` / \`multiple_choice\` / \`true_false\`），从同单元兄弟概念提取强干扰项，换全新题干表述防止“看选项眼熟”。`
  }
  return `【出题重心：骨架体检 + 历史易混埋坑】
80% 以上优先用多点聚合题（\`matching\` / \`categorization\` / \`ordering\` / \`statement_set\` / \`cloze_choice\`），每个单元用 1~2 题扫平核心人名、著作、阶段脉络或分类骨架，并把下方历史错因/易混点埋成陷阱。`
}

function buildProtocolBlock(style: CondensedReviewStyle): string {
  const lines = style === 'exam_sim'
    ? [
        '1. `single_choice`（单选）：`options:["A","B","C","D"]`,`answer:"B"`',
        '2. `multiple_choice`（多选）：`options:["A","B","C","D"]`,`answer:["A","C"]`',
        '3. `true_false`（判断）：`answer:true|false`,`false_exp:"错因"`',
      ]
    : [
        '1. `matching`（连线 3~5 组）：`pairs:[["左项","右项"],...]`',
        '2. `categorization`（归类 2~3 类 × 4~6 项）：`groups:{"类目":["项1","项2"]}`',
        '3. `ordering`（排序 3~5 步，按正解顺序给）：`order:["第1步","第2步",...]`',
        '4. `statement_set`（连判 3~4 条）：`statements:[["陈述句",true],["错句",false,"一句纠偏"]]`',
        '5. `cloze_choice`（词卡填空 2~3 空）：`template:"含{{正解1}}与{{正解2}}"`,`distractors:["干扰1","干扰2"]`',
        '6. `single_choice`（单选）：`options:["A","B","C","D"]`,`answer:"B"`',
        '7. `multiple_choice`（多选）：`options:["A","B","C","D"]`,`answer:["A","C"]`',
        '8. `true_false`（判断）：`answer:true|false`,`false_exp:"错因"`',
      ]
  return `【紧凑 JSON 输出协议】
只输出单个合法 JSON 对象：\`{"q":[...]}\`（严禁寒暄或多余说明）。
每题必填字段：\`p\` 宫殿 ID（严格照抄下方数字） / \`u\` 单元名（严格照抄） / \`cov\` 覆盖的知识点名数组 / \`tier\` 填 \`"L2"\` 或 \`"L3"\` / \`type\` 题型 / \`stem\` 题干 / \`trap\` 一句话防坑提醒 / \`exp\` 30~70字解析。
允许题型：
${lines.join('\n')}`
}

export function buildCondensedPackPrompt({
  units,
  style,
  batchIndex,
  totalBatches,
}: {
  units: readonly CondensedUnitMaterial[]
  style: CondensedReviewStyle
  batchIndex: number
  totalBatches: number
}): string {
  const sample = units[0]
  const sampleJson = style === 'exam_sim'
    ? `{"q":[{"p":${sample?.palaceId ?? 1},"u":"${sample?.unitTitle ?? '单元名'}","cov":["核心点1"],"tier":"L2","type":"single_choice","stem":"全新情境题干","options":["选项A","选项B","选项C","选项D"],"answer":"B","trap":"区分易混边界","exp":"核心考点与干扰项辨析。"}]}`
    : `{"q":[{"p":${sample?.palaceId ?? 1},"u":"${sample?.unitTitle ?? '单元名'}","cov":["核心点1","核心点2"],"tier":"L2","type":"matching","stem":"将核心概念与主张对应连线：","pairs":[["概念甲","主张一"],["概念乙","主张二"],["概念丙","主张三"]],"trap":"不要把甲乙主张张冠李戴","exp":"三者核心对应脉络与区分点。"}]}`

  const unitBlocks = units.map((unit) => {
    const trapBlock = unit.wrongTraps.length > 0
      ? `历史易混与错因（务必埋坑检验）：\n${unit.wrongTraps.map((t) => `- ${t}`).join('\n')}\n`
      : ''
    return [
      `### 宫殿「${unit.palaceTitle}」(p=${unit.palaceId}) · 单元：${unit.unitTitle}`,
      trapBlock.trimEnd(),
      `导图骨架：\n${unit.outline || '（围绕该单元标题核心考点出题）'}`,
    ].filter(Boolean).join('\n')
  }).join('\n\n')

  const batchTag = totalBatches > 1 ? `（第 ${batchIndex + 1}/${totalBatches} 包）` : ''
  return `你是考研复习体检出题教练，请为以下到期复习单元生成高密度「浓缩复习卷」${batchTag}。目标：用最少题量精准检验是否真的记住，而不是靠旧题眼熟蒙混过关。

${buildStyleDirective(style)}

【硬性要求】
1. 每单元严格控制在 1~2 题，禁止灌水凑题数；严格依据导图内容，不编造导图外事实。
2. 每题必须准确填写 \`p\`（宫殿 ID）和 \`u\`（单元名），方便系统自动归入对应单元的浓缩复习池。

${buildProtocolBlock(style)}

【示例】
${sampleJson}

【待出题单元素材】
${unitBlocks}`
}

export function packUnitsIntoCondensedBatches(
  materials: readonly CondensedUnitMaterial[],
  config: CondensedReviewConfig,
): CondensedReviewBatch[] {
  if (materials.length === 0) return []
  const safe = sanitizeCondensedConfig(config)
  const grouped: CondensedUnitMaterial[][] = []
  let currentGroup: CondensedUnitMaterial[] = []
  let currentPoints = 0

  for (const unit of materials) {
    const weight = Math.max(4, unit.pointCount)
    if (currentGroup.length > 0 && currentPoints + weight > safe.maxPointsPerPack) {
      grouped.push(currentGroup)
      currentGroup = [unit]
      currentPoints = weight
    } else {
      currentGroup.push(unit)
      currentPoints += weight
    }
  }
  if (currentGroup.length > 0) {
    grouped.push(currentGroup)
  }

  return grouped.map((units, idx) => ({
    batchIndex: idx,
    label: `第 ${idx + 1} 包`,
    units,
    totalPoints: units.reduce((sum, item) => sum + Math.max(1, item.pointCount), 0),
    prompt: buildCondensedPackPrompt({
      units,
      style: safe.style,
      batchIndex: idx,
      totalBatches: grouped.length,
    }),
  }))
}

export async function loadCondensedUnitMaterials({
  selectedUnits,
  cards,
  bindingData,
  questions,
  diagnosisEntries = [],
}: {
  selectedUnits: readonly UnitLiveSnapshot[]
  cards: readonly FreestyleCard[]
  bindingData: QuizUnitBindingData | null
  questions: readonly PalaceQuizQuestion[]
  diagnosisEntries?: readonly RemediationDiagnosisEntry[]
}): Promise<CondensedUnitMaterial[]> {
  if (selectedUnits.length === 0) return []

  const cardByUnitId = new Map<string, Extract<FreestyleCard, { type: 'mindmap_branch' }>>()
  for (const card of cards) {
    if (card.type === 'mindmap_branch' && card.unit_id) {
      cardByUnitId.set(card.unit_id, card)
    }
  }

  const questionById = new Map<number, PalaceQuizQuestion>()
  for (const q of questions) questionById.set(q.id, q)

  const palaceIds = [...new Set(selectedUnits.map((u) => u.palaceId))]
  const editorByPalace = new Map<number, { title: string; editorDoc: unknown }>()
  await Promise.all(
    palaceIds.map(async (palaceId) => {
      try {
        const editor = await getPalaceEditorApi(palaceId)
        editorByPalace.set(palaceId, {
          title: editor.palace?.title ?? '',
          editorDoc: editor.editor_doc,
        })
      } catch {
        editorByPalace.set(palaceId, { title: '', editorDoc: null })
      }
    }),
  )

  return selectedUnits.map((unit) => {
    const editor = editorByPalace.get(unit.palaceId)
    const card = cardByUnitId.get(unit.unitId)
    const memberUids = bindingData?.members[unit.unitId] ?? card?.node_uids ?? []
    const extracted = extractUnitKnowledgePoints({
      editorDoc: editor?.editorDoc ?? null,
      unitTitle: unit.title,
      memberNodeUids: memberUids,
      anchorUid: card?.anchor_uid,
    })

    const traps: string[] = []
    for (const entry of diagnosisEntries) {
      if (entry.unitId === unit.unitId || (entry.palaceId === unit.palaceId && entry.unitTitle === unit.title)) {
        const causeLabel = DIAGNOSIS_ROOT_CAUSE_LABELS[entry.rootCause] ?? entry.rootCause
        const detail = [entry.stuckPoints.join('、'), entry.nextAngle].filter(Boolean).join(' / ')
        const line = [causeLabel, detail].filter(Boolean).join('：')
        if (line && !traps.includes(line)) traps.push(line)
      }
    }
    for (const qid of unit.questionIds) {
      const q = questionById.get(qid)
      if (!q || (q.incorrect_count <= 0 && q.probe_signal?.last_is_correct !== false)) continue
      const snippet = q.stem.replace(/\s+/g, ' ').trim().slice(0, 60)
      if (snippet && traps.length < 5) {
        traps.push(`曾错题：${snippet}`)
      }
    }

    return {
      unitId: unit.unitId,
      unitTitle: unit.title,
      palaceId: unit.palaceId,
      palaceTitle: editor?.title || unit.palaceTitle,
      outline: extracted.outline,
      pointCount: Math.max(4, extracted.points.length),
      wrongTraps: traps.slice(0, 5),
    }
  })
}

export function parseCondensedReviewJson(
  rawText: string,
  {
    batchUnits,
    cards,
    bindingData,
  }: {
    batchUnits: readonly CondensedUnitMaterial[]
    cards: readonly FreestyleCard[]
    bindingData: QuizUnitBindingData | null
  },
): RemediationParseResult {
  const rawPalaceByIndex = new Map<number, number>()
  const root = extractParsedJsonRoot(rawText)
  const rawList = Array.isArray(root)
    ? root
    : root && typeof root === 'object'
      ? ((root as Record<string, unknown>).q ?? (root as Record<string, unknown>).questions ?? [])
      : []
  if (Array.isArray(rawList)) {
    rawList.forEach((entry, idx) => {
      if (!entry || typeof entry !== 'object') return
      const rec = entry as Record<string, unknown>
      const rawP = Number(rec.p ?? rec.palace_id ?? 0)
      if (Number.isFinite(rawP) && rawP > 0) {
        rawPalaceByIndex.set(idx, Math.trunc(rawP))
      }
    })
  }

  const allowedPalaceIds = new Set(batchUnits.map((u) => u.palaceId))
  const parsed = parseExternalAiRemediationJson(rawText, {
    roundNumber: 1,
    promptStrategy: 'adaptive_tiered',
    cards,
    knownUnits: batchUnits.map((u) => ({
      unitId: u.unitId,
      palaceId: u.palaceId,
      title: u.unitTitle,
      palaceTitle: u.palaceTitle,
    })),
    allowedUnitIds: batchUnits.map((u) => u.unitId),
    bindingData,
    mainQuestions: [],
    fallbackPalaceId: batchUnits[0]?.palaceId ?? null,
    fallbackUnitId: batchUnits[0]?.unitId ?? null,
  })

  const items = parsed.items.map((item, idx) => {
    const rawP = rawPalaceByIndex.get(idx)
    const palaceId =
      rawP && allowedPalaceIds.has(rawP)
        ? rawP
        : item.remediationMeta.palaceId && allowedPalaceIds.has(item.remediationMeta.palaceId)
          ? item.remediationMeta.palaceId
          : (batchUnits[0]?.palaceId ?? item.palace_id ?? 0)
    return {
      ...item,
      palace_id: palaceId > 0 ? palaceId : item.palace_id,
      remediationMeta: {
        ...item.remediationMeta,
        palaceId: palaceId > 0 ? palaceId : item.remediationMeta.palaceId,
      },
    }
  })

  return { ...parsed, items }
}

export function toCondensedReviewDraft(
  item: RemediationQuestionItem,
  {
    style,
    packId,
    unitTitleById,
    cards,
    bindingData,
  }: {
    style: CondensedReviewStyle
    packId: string
    unitTitleById: ReadonlyMap<string, string>
    cards: readonly FreestyleCard[]
    bindingData: QuizUnitBindingData | null
  },
): PalaceQuizQuestionDraft & { node_uids?: string[] } {
  const unitId = item.remediationMeta.unitId
  const card = cards.find(
    (c): c is Extract<FreestyleCard, { type: 'mindmap_branch' }> =>
      c.type === 'mindmap_branch' && c.unit_id === unitId,
  )
  const memberUids = bindingData?.members[unitId] ?? card?.node_uids ?? []
  const targetUid = item.remediationMeta.targetNodeId || card?.anchor_uid || memberUids[0]
  const nodeUids = targetUid ? [targetUid] : undefined

  return {
    question_type: item.question_type,
    stem: item.stem,
    options: item.options,
    answer_payload: item.answer_payload,
    analysis: item.analysis,
    ...(nodeUids ? { node_uids: nodeUids } : {}),
    source_meta: {
      source_kind: REVIEW_CONDENSED_SOURCE_KIND,
      page_numbers: null,
      image_names: null,
      extra_prompt: '',
      ai_call_log_id: null,
      generated_at: new Date().toISOString(),
      generation_mode: 'condensed_review',
      remediation_tier: item.remediationMeta.tier || 'L2_discriminate',
      trap_note: item.remediationMeta.trapNote || null,
      condensed_style: style,
      condensed_unit_id: unitId || null,
      condensed_unit_title: unitTitleById.get(unitId) ?? null,
      condensed_pack_id: packId,
      covered_nodes: item.remediationMeta.coveredNodes?.length
        ? item.remediationMeta.coveredNodes
        : null,
    },
  }
}
