import {
  DEFAULT_ATTACK_PACK_CONFIG,
  DEFAULT_ATTACK_PACK_TEMPLATE,
  sanitizeAttackPackConfig,
  type AttackPackConfig,
  type AttackPackCountMode,
  type AttackPackDifficulty,
  type AttackPackExplanationDepth,
  type LearnerLocation,
  type AttackPackQuestionType,
  type AttackPackTypeMode,
} from './attackPackConfig'
import {
  formatDiagnosisMemoryPromptBlock,
  type RemediationDiagnosisEntry,
} from './diagnosisMemory'

export type RemediationPromptStrategy =
  | 'adaptive_tiered'
  | 'sibling_trap'
  | 'exam_transfer'
  | 'anchor_breakdown'
  | 'raw_only'

export interface RemediationStrategyMeta {
  id: RemediationPromptStrategy
  label: string
}

export const REMEDIATION_PROMPT_STRATEGIES: readonly RemediationStrategyMeta[] = [
  { id: 'adaptive_tiered', label: '自适应分级' },
  { id: 'sibling_trap', label: '兄弟排坑' },
  { id: 'exam_transfer', label: '情境迁移' },
  { id: 'anchor_breakdown', label: '降维拆解' },
  { id: 'raw_only', label: '仅题与导图' },
]

export interface UnitDiagnosisContext {
  unitId: string
  unitTitle: string
  palaceId: number
  rating: 1 | 2
  wrongCount: number
  questionIds: readonly number[]
}

export interface PriorRoundWrongRecord {
  roundNumber: number
  unitTitle: string
  targetNodeId: string
  derivedFromQuestionId: number | null
  rootSourceId?: number | null
  stem: string
  selectedAnswer: string
  correctAnswer: string
  trapNote?: string | null
}

const PROTOCOL_LINES: Record<AttackPackQuestionType, string> = {
  matching:
    '`matching`（连线 3~5 组）：`pairs:[["左项","右项"],...]`',
  categorization:
    '`categorization`（归类 2~3 类 × 4~6 项）：`groups:{"类目":["项1","项2"]}`',
  ordering:
    '`ordering`（排序 3~5 步，按正解顺序给）：`order:["第1步","第2步",...]`',
  statement_set:
    '`statement_set`（连判 3~4 条）：`statements:[["陈述句",true],["错句",false,"一句纠偏"]]`',
  cloze_choice:
    '`cloze_choice`（词卡填空 2~3 空）：`template:"含{{正解1}}与{{正解2}}"`,`distractors:["干扰1","干扰2"]`',
  single_choice:
    '`single_choice`（单选，恰好 1 个答案）：`options:["选项一","选项二","选项三","选项四"]`（文字里不写字母）,`answer:"B"`',
  multiple_choice:
    '`multiple_choice`（多选，2~4 个答案，题干末尾写「（多选）」）：`options:["选项一","选项二","选项三","选项四"]`,`answer:["A","C"]`',
  true_false:
    '`true_false`（判断）：`answer:true|false`,`false_exp:"错因(答错时)"`',
}

const EXAMPLE_BY_TYPE: Record<AttackPackQuestionType, string> = {
  matching:
    '{"src":1042,"tier":"L1","type":"matching","stem":"将教育家与代表作连线：","pairs":[["赫尔巴特","《普通教育学》"],["杜威","《民主主义与教育》"]],"trap":"区分传统与现代教育学派代表作","exp":"考点：教育学创立代表。赫尔巴特对应传统三中心，杜威对应现代三中心。"}',
  single_choice:
    '{"src":1042,"tier":"L2","type":"single_choice","stem":"题干正文","options":["选项A","选项B","选项C","选项D"],"answer":"B","trap":"一句话点破混淆点","exp":"考点：... B正确；A/C/D分别混淆了..."}',
  multiple_choice:
    '{"src":1042,"tier":"L2","type":"multiple_choice","stem":"题干正文（多选）","options":["选项A","选项B","选项C","选项D"],"answer":["A","C"],"trap":"一句话点破混淆点","exp":"考点：... A、C符合；B/D属于..."}',
  true_false:
    '{"src":1042,"tier":"L1","type":"true_false","stem":"陈述正文","answer":false,"false_exp":"错在何处","trap":"一句话点破混淆点","exp":"考点：... 正确表述应为..."}',
  categorization:
    '{"src":1042,"tier":"L1","type":"categorization","stem":"将主张归入对应流派：","groups":{"流派一":["条目1","条目2"],"流派二":["条目3","条目4"]},"trap":"一句话点破混淆点","exp":"考点：两派核心分歧在于..."}',
  ordering:
    '{"src":1042,"tier":"L1","type":"ordering","stem":"按时间先后排序：","order":["第一阶段","第二阶段","第三阶段"],"trap":"一句话点破混淆点","exp":"考点：演进脉络为..."}',
  statement_set:
    '{"src":1042,"tier":"L2","type":"statement_set","stem":"快速判断以下陈述正误：","statements":[["陈述一",true],["陈述二",false,"一句纠偏"]],"trap":"一句话点破混淆点","exp":"考点：聚焦高频易错边界..."}',
  cloze_choice:
    '{"src":1042,"tier":"L1","type":"cloze_choice","stem":"点选词卡完成填空：","template":"核心原则包括{{关键词一}}与{{关键词二}}。","distractors":["干扰词一","干扰词二"],"trap":"一句话点破混淆点","exp":"考点：核心原则关键词辨析..."}',
}

/** 情境要贴合学科本身，不能一律写成「某校某教师」。 */
const SITUATION_HINT = '情境取材要贴合本学科的考法（政治用社会生活、时政与历史事件，教育学用教育教学实例，心理学用实验与行为现象，史学类用史料原文），不要把所有学科都套成学校课堂'

/**
 * 命题质量硬约束：不管用哪套模板都会带上（自定义模板没有 {{命题质量}} 位时自动补在 JSON 协议前）。
 * 来自对真实补漏题的复盘：题目跑偏到相邻考点、题干泄露答案、归类项混搭维度、单选给多个答案、
 * 选项自带字母、和原题或上一级补漏题重复、解析缺失。
 */
export const QUALITY_RULES = `【命题质量硬约束（逐条遵守）】
1. 对准漏洞：先读懂「我的误选」与「正确答案」，判断错在哪个具体知识点或哪组概念的边界上；每道新题都要直接检验这一点（换一个角度、换一种材料），不要跑到同章别的考点上。导图里的相邻节点只用来做干扰项。
2. 不照抄、不重复：不要照搬或只改几个字重出原题，不要与【已有题目】里的任何一题考同一个点、用同一种问法；同一次输出里的新题，考点或设问角度两两不同。
3. 不泄题：题干不能透露答案；排序题题干不能写出排序结果（如「按中央→省→县排序」）；连线题左右两侧不能靠相同字词就能配上；归类题每一类的条目要同一维度（都写主张、或都写人物、或都写特征），不要把名称和特征混在一起让人凭类型猜。
4. 单选与多选：单选恰好 1 个正确答案；多选题干末尾标注「（多选）」，答案 2~4 个，用数组；不要出「以上都对 / 以上都不对」。
5. 选项文字本身不要写 A / B / C / D 字母，系统会自动编号；各选项长短、句式相近，正确答案的位置要分散。
6. 判断与连判：错误陈述必须错在一个明确、可指出的地方，并在纠偏里写出正确说法；不要靠「一定 / 绝对 / 只」这类词送分。
7. 事实准确：人物、年代、著作、观点必须与导图和原题一致；导图没有的、拿不准的宁可不出。
8. 交卷前自检：逐题确认「答案唯一且正确、对准了误选的那个点、没有泄题、没和已有题重复、解析写了」，不合格的题直接删掉，宁少勿滥。`

/** 已有的题：原题和之前出过的补漏题。告诉 AI 别再出一样的。 */
export function existingQuestionsBlock(stems: readonly string[]): string {
  const list = [...new Set(stems.map((stem) => stem.replace(/\s+/g, ' ').trim()).filter(Boolean))].slice(0, 40)
  if (!list.length) return ''
  return `【已有题目（新题不要与这些重复，也不要只换几个字）】\n${list.map((stem, index) => `${index + 1}. ${stem.slice(0, 120)}`).join('\n')}`
}

function strategyDirective(strategy: RemediationPromptStrategy, roundNumber: number): string {
  const roundNote = roundNumber >= 2
    ? `\n【第 ${roundNumber} 轮深挖要求】下方附带了前序轮次依然答错的历史错题链。请严禁重复前序轮次的提问角度，改为从前置前提、反例边界或逆向因果重新设问，彻底打穿顽固盲区。`
    : ''

  if (strategy === 'sibling_trap') {
    return `【命题策略：兄弟概念排坑专攻】
请针对每道错题，聚焦【双概念对比辨析】（remediation_tier 填 "L2_discriminate"）。
强制从完整导图的同级兄弟节点、相近人物或对立流派中提取高混淆干扰项，专门考察“甲与乙的根本分歧/适用边界”。${roundNote}`
  }

  if (strategy === 'exam_transfer') {
    return `【命题策略：陌生情境与考研仿真迁移】
请针对每道错题，聚焦【陌生情境应用 / 原著引文理解 / 因果反向推理】（remediation_tier 填 "L3_transfer"）。
不要直接问概念定义，要构造具体材料让做题者迁移判断：${SITUATION_HINT}${roundNote}`
  }

  if (strategy === 'anchor_breakdown') {
    return `【命题策略：基础锚点全景覆盖】
请针对每个错题所在的知识点簇，优先用结构化多点题型把这一整块基础点全部扫平，避免单选每次只测 1 个点（remediation_tier 填 "L1_anchor"）。${roundNote}`
  }

  return `【命题策略：自适应分级攻坚（第 ${roundNumber} 轮）】
请严格依据下方每个错题单元的诊断档位分配深度：
- 若单元诊断为【忘记（重度松动）】：先覆盖整块基础锚点（\`L1_anchor\`），再补 \`L2_discriminate\`（同图兄弟概念排坑辨析）。
- 若单元诊断为【困难（轻度混淆）】：跳过基础定义，直接出 \`L2_discriminate\` 或 \`L3_transfer\`（陌生情境应用 / 反向推理；${SITUATION_HINT}）。${roundNote}`
}

const DIFFICULTY_DIRECTIVES: Record<AttackPackDifficulty, string> = {
  foundation: '【难度要求】基础巩固：题干直白，考“是什么、谁提出、属于哪一类”，干扰项取自同章概念但区分明显，先把基础打牢。',
  exam: '【难度要求】考研真题难度：贴近近年考研选择题的设问方式，干扰项来自同级概念与常见误解，需要真正理解才能排除。',
  challenge: '【难度要求】拔高：多用陌生情境、观点辨析、因果反推与多概念综合，干扰项高度似是而非，但正确答案必须无争议。',
}

const EXPLANATION_DIRECTIVES: Record<AttackPackExplanationDepth, string> = {
  brief: '20~40 字，一句点明考点和正确依据',
  standard: '40~80 字，直指考点并说明主要干扰项为何错',
  deep: '80~150 字：考点 + 正确依据 + 每个干扰项错在哪 + 一个记忆抓手（口诀/对比/画面）',
}

export function explanationDirective(depth: AttackPackExplanationDepth): string {
  return EXPLANATION_DIRECTIVES[depth] ?? EXPLANATION_DIRECTIVES.standard
}

/** 命题人身份：按宫殿所在学科切换，而不是写死某一门课。 */
export function examinerIdentity(
  location: LearnerLocation | undefined,
  examTarget: string,
  role = '命题专家',
): string {
  const subject = location?.subject?.trim()
  const target = examTarget.trim()
  if (subject && target) return `${subject}考研（${target}）${role}`
  if (subject) return `${subject}考研${role}`
  if (target) return `考研（${target}）${role}`
  return `考研${role}`
}

/** 告诉 AI 用户正学到哪：学科 › 章节 › 宫殿。 */
export function learnerLocationBlock(location: LearnerLocation | undefined): string {
  if (!location) return ''
  const parts = [
    location.subject?.trim() ? `学科：${location.subject.trim()}` : '',
    location.chapter?.trim() ? `章节：${location.chapter.trim()}` : '',
    location.palace?.trim() ? `宫殿：${location.palace.trim()}` : '',
  ].filter(Boolean)
  if (!parts.length) return ''
  return `【学习位置】${parts.join(' ｜ ')}\n命题要贴合这门课这一章在考研中的考查方式与重点，不要扯到无关章节。`
}

function buildCountDirective(countMode: AttackPackCountMode, fixedTotalCount: number): string {
  if (countMode === 'per_question_1') {
    return '【题量要求】请严格针对下方每一道错题，各生成 1 道针对性新题。'
  }
  if (countMode === 'per_question_2') {
    return '【题量要求】请针对下方每一道错题，各生成 2 道递进式新题。'
  }
  if (countMode === 'fixed_total') {
    return `【题量要求】请总共生成恰好 ${fixedTotalCount} 道新题，按错题薄弱程度均匀分配考点。`
  }
  return '【题量要求】由你根据错题复杂度与薄弱档位自行决定题量（通常每道错题 1~2 道，多点交互题可一题覆盖整块基础）。'
}

function buildTypeDirective(
  typeMode: AttackPackTypeMode,
  selectedTypes: readonly AttackPackQuestionType[],
): { directive: string; allowedTypes: AttackPackQuestionType[] } {
  const allTypes: AttackPackQuestionType[] = [
    'matching',
    'categorization',
    'ordering',
    'statement_set',
    'cloze_choice',
    'single_choice',
    'multiple_choice',
    'true_false',
  ]
  if (typeMode === 'interactive_focus') {
    return {
      directive:
        '【题型要求】优先使用多点富交互题型（`matching`、`categorization`、`ordering`、`statement_set`、`cloze_choice`），一题扫平一片关联知识点，尽量少出普通单选。',
      allowedTypes: allTypes,
    }
  }
  if (typeMode === 'custom') {
    const safeTypes = selectedTypes.length > 0 ? [...selectedTypes] : ['single_choice' as const]
    return {
      directive: `【题型要求】本次只允许使用以下指定题型：${safeTypes.map((t) => `\`${t}\``).join('、')}，严禁输出列表之外的 question_type。`,
      allowedTypes: safeTypes,
    }
  }
  return {
    directive:
      '【题型要求】题型智能混搭：基础锚点优先选用 `matching` / `categorization` / `ordering` / `cloze_choice` / `statement_set`，辨析与迁移可混搭 `single_choice` / `multiple_choice` / `true_false`。',
    allowedTypes: allTypes,
  }
}

function buildJsonProtocol(allowedTypes: readonly AttackPackQuestionType[]): string {
  const lines = allowedTypes.map((t, i) => `${i + 1}. ${PROTOCOL_LINES[t]}`).join('\n')
  const exampleType = allowedTypes[0] ?? 'matching'
  return `【紧凑 JSON 协议（强约束双段式）】
输出必须是单个合法 JSON 对象：\`{"d":[...],"q":[...]}\`
- \`d\`（本轮更新后的压缩错因病历，每薄弱单元 1 条）：\`{"u":"单元名","root":"blank|confuse|causal|transfer","stuck":["仍顽固坑(≤25字，最多2条)"],"fixed":["本轮已攻破旧坑"],"next":"下轮切入角度(≤25字)"}\`
- \`q\`（紧凑新题数组，共用字段：\`src\` 原题ID / \`tier\` L1|L2|L3 / \`type\` 题型 / \`stem\` 题干 / \`trap\` 一句纠偏 / \`exp\` 简明解析）：
${lines}

【唯一合法输出格式示例（请紧凑单行输出，勿加多余说明）】
{"d":[{"u":"教育学创立代表","root":"confuse","stuck":["混淆赫尔巴特与杜威的三中心主张"],"fixed":[],"next":"用课堂情境反例检验新旧三中心适用边界"}],"q":[${EXAMPLE_BY_TYPE[exampleType]}]}`
}

export function buildRemediationPromptHeader({
  strategy,
  roundNumber,
  unitDiagnoses = [],
  priorRoundWrongs = [],
  diagnosisEntries = [],
  packConfig,
  learnerLocation,
  existingStems = [],
}: {
  strategy: RemediationPromptStrategy
  roundNumber: number
  unitDiagnoses?: readonly UnitDiagnosisContext[]
  priorRoundWrongs?: readonly PriorRoundWrongRecord[]
  diagnosisEntries?: readonly RemediationDiagnosisEntry[]
  packConfig?: Partial<AttackPackConfig>
  learnerLocation?: LearnerLocation
  /** 原题与这些错题已经出过的补漏题的题干 */
  existingStems?: readonly string[]
}): string {
  const resolved = sanitizeAttackPackConfig({
    ...DEFAULT_ATTACK_PACK_CONFIG,
    ...packConfig,
    strategy: packConfig?.strategy ?? strategy,
  })
  if (resolved.strategy === 'raw_only') return ''

  const diagnosisBlock = unitDiagnoses.length > 0
    ? `【本轮薄弱单元诊断处方】\n${unitDiagnoses
        .map((unit) => {
          const level = unit.rating === 1 ? '忘记（重度松动，需 L1+L2）' : '困难（轻度混淆，需 L2/L3）'
          const title = unit.unitTitle.trim() ? `单元「${unit.unitTitle}」` : '本单元'
          return `- ${title} ｜ 诊断：${level} ｜ 错 ${unit.wrongCount} 题 ｜ 涉及原题 ID：${unit.questionIds.join(', ')}`
        })
        .join('\n')}`
    : ''

  const diagnosisMemoryBlock = formatDiagnosisMemoryPromptBlock(diagnosisEntries)

  const priorBlock = priorRoundWrongs.length > 0
    ? `【前序轮次仍未打通的历史错因链（严禁重复相同设问）】\n${priorRoundWrongs
        .map((item, idx) =>
          [
            `历史错题 ${idx + 1}（${item.roundNumber === 0 ? '主线原题' : `第 ${item.roundNumber} 轮`} · 单元：${item.unitTitle}）`,
            `题干：${item.stem}`,
            `我的误选：${item.selectedAnswer} ｜ 正确答案：${item.correctAnswer}`,
            item.trapNote ? `前轮坑点：${item.trapNote}` : '',
          ]
            .filter(Boolean)
            .join('\n'),
        )
        .join('\n\n')}`
    : ''

  const { directive: typeDirective, allowedTypes } = buildTypeDirective(
    resolved.typeMode,
    resolved.selectedTypes,
  )

  const template = resolved.customTemplate?.trim() || DEFAULT_ATTACK_PACK_TEMPLATE
  const combinedPrior = !template.includes('{{错因病历}}') && diagnosisMemoryBlock
    ? [diagnosisMemoryBlock, priorBlock].filter(Boolean).join('\n\n')
    : priorBlock
  const locationBlock = learnerLocationBlock(learnerLocation)
  const difficultyBlock = DIFFICULTY_DIRECTIVES[resolved.difficulty]
  const explanation = explanationDirective(resolved.explanationDepth)
  // 旧的自定义模板没有新变量：位置放最前，难度/解析要求并进附加要求，别让它们丢掉。
  const extraBlock = [
    !template.includes('{{难度要求}}') ? difficultyBlock : '',
    !template.includes('{{解析要求}}') ? `【解析要求】\`exp\` ${explanation}。` : '',
    resolved.extraInstruction.trim() ? `【学习者补充要求】\n${resolved.extraInstruction.trim()}` : '',
  ].filter(Boolean).join('\n\n')
  let withLocation = !template.includes('{{学习位置}}') && locationBlock
    ? `${locationBlock}\n\n${template}`
    : template
  // 旧模板没有「附加要求」位：补在 JSON 协议前（没有 JSON 协议位就补在最后），难度/解析要求不能丢。
  if (extraBlock && !template.includes('{{附加要求}}')) {
    withLocation = withLocation.includes('{{JSON协议}}')
      ? withLocation.replace('{{JSON协议}}', '{{附加要求}}\n\n{{JSON协议}}')
      : `${withLocation}\n\n{{附加要求}}`
  }
  // 命题质量约束任何模板都要带上：自定义模板没有这个位时同样补在 JSON 协议前。
  if (!withLocation.includes('{{命题质量}}')) {
    withLocation = withLocation.includes('{{JSON协议}}')
      ? withLocation.replace('{{JSON协议}}', '{{命题质量}}\n\n{{JSON协议}}')
      : `${withLocation}\n\n{{命题质量}}`
  }
  const qualityBlock = [existingQuestionsBlock(existingStems), QUALITY_RULES].filter(Boolean).join('\n\n')
  const rendered = withLocation
    .replaceAll('{{学科身份}}', examinerIdentity(learnerLocation, resolved.examTarget))
    .replaceAll('{{学习位置}}', locationBlock)
    .replaceAll('{{难度要求}}', difficultyBlock)
    .replaceAll('{{解析要求}}', explanation)
    .replaceAll('{{策略指令}}', strategyDirective(resolved.strategy, roundNumber))
    .replaceAll('{{题量要求}}', buildCountDirective(resolved.countMode, resolved.fixedTotalCount))
    .replaceAll('{{题型要求}}', typeDirective)
    .replaceAll('{{轮次}}', String(roundNumber))
    .replaceAll('{{诊断处方}}', diagnosisBlock)
    .replaceAll('{{错因病历}}', diagnosisMemoryBlock)
    .replaceAll('{{历史错因链}}', combinedPrior)
    .replaceAll('{{附加要求}}', extraBlock)
    .replaceAll('{{命题质量}}', qualityBlock)
    .replaceAll('{{JSON协议}}', buildJsonProtocol(allowedTypes))
    .replace(/\n{3,}/g, '\n\n')
    .trim()

  return rendered
}
