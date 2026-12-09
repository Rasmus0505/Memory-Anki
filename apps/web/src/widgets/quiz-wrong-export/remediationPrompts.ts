import {
  DEFAULT_ATTACK_PACK_CONFIG,
  DEFAULT_ATTACK_PACK_TEMPLATE,
  sanitizeAttackPackConfig,
  type AttackPackConfig,
  type AttackPackDifficulty,
  type AttackPackExplanationDepth,
  type LearnerLocation,
  type AttackPackQuestionType,
  type AttackPackTypeMode,
} from './attackPackConfig'
import { resolveRemediationCountBudget } from './remediationCountLimit'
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

/** 情境要贴合学科本身，不能一律写成「某校某教师」，更禁止编造假学术元评论壳。 */
const SITUATION_HINT = '情境取材贴合本学科真题考法（教育史用时期排除、双人/双学制对比或史料条文；教原/教心用不点破术语的真实教学或行为微场景；政治用帽子辨析、经典著作时期配对或生活时政材料；研究方法用具体实验设计缺陷），严禁写「某研究者整理/对其处理最恰当的评价」类元评论套壳'

/**
 * 命题质量硬约束（2026-12 经真实错题 + 真题对照实测迭代 V2）：
 * 重点根除 AI 出题六大病灶（元评论套壳、辩证万能送分句、异类选项泄密、机械 2×2 凑项、
 * 题干/否定项泄题、选项长度失衡），并给出真题级干扰项与多点交互题底线。
 */
export const QUALITY_RULES = `【命题质量硬约束（混进历年真题卷也分辨不出是 AI 出的）】
1. 对准漏洞、不重复：先读懂「我的误选」与「正确答案」的分歧点，每道新题直接检验这个具体概念边界（换角度、换材料），不跑到同章别的考点，不照抄或微调原题及【已有题目】，同批新题问法两两不同。
2. 禁元评论套壳与辩证废话：严禁编造「某研究者梳理…对其处理/评价最恰当的是」「专题索引归档有误的是」类假学术壳；严禁出现「应区分 X 与 Y」「应分别考察」「不能混为一谈」「兼顾…与…」类不背书也能靠语感秒选的送分句。
3. 选项 100% 同构且禁 2×2 凑项：四个选项的语法结构、主语类别、抽象层级必须完全一致（绝不出现 3 项「人物→皇帝」、1 项「举措→人物」这种结构异类）；严禁拿两个词玩「甲甲/乙乙/甲乙/乙甲」机械排列凑四个选项，四项须各有独立知识含量。
4. 干扰项必须是「真话错位」：优先从导图同级兄弟节点、相近人物、对立流派取材，善用「主语移花接木 / 多维对称对调（前者…后者…）/ 地位帽子错配（根本/基础/最早颁布/首次实施）/ 时期或维度滑移」。禁「全部/绝对/完全取代/从来不」一眼假极端词，禁「以上都对/都不对/均可」。
5. 不泄题：情境题/引文题不在题干直接喂核心术语原词；否定题（「不属于甲的是」）的选项里绝不直接写出乙的名字自爆身份；排序题干不剧透先后；连线左右列不靠字面重合送分；归类所有条目保持同一维度；词卡填空的干扰词卡与正解词性、字数、层级完全一致；判断/连判的错句须是真实高频混淆。
6. 长度均衡与规范：四个选项字数自然齐平（最长与最短差 ≤ 20%），绝不让正确答案因堆砌修饰词成为最长项；单选恰好 1 个答案，多选题干末尾标「（多选）」且 \`answer\` 用数组（如 \`["A","C"]\`）；选项正文不写 A/B/C/D 字母；正确答案位置在 A/B/C/D 间随机分散。
7. 事实严谨与逐项排错：人物、年代、著作、观点严格依据导图与原题，拿不准宁可不出；\`trap\`（≤30字）一句捅破误选项与正解的分界线；\`exp\` 按「【考点】…【正解】…【排错】…」逐一指明每个干扰项错在把谁的什么安错了位置。`

/** 已有的题：原题和之前出过的补漏题。告诉 AI 别再出一样的。 */
export function existingQuestionsBlock(stems: readonly string[]): string {
  const list = [...new Set(stems.map((stem) => stem.replace(/\s+/g, ' ').trim()).filter(Boolean))].slice(0, 40)
  if (!list.length) return ''
  return `【已有题目（新题不要与这些重复，也不要只换几个字）】\n${list.map((stem, index) => `${index + 1}. ${stem.slice(0, 120)}`).join('\n')}`
}

/** 一道真题范本：题干、选项、答案、解析。 */
export interface ExamExemplar {
  stem: string
  options: readonly { id?: string; text?: string }[]
  answer: string
  analysis: string
}

/** 一道题最近一次做错：当时误选了什么、正确答案是什么。 */
export interface WrongAttemptRecord {
  selected_text?: string | null
  correct_text?: string | null
}

/**
 * 错题历史：这些知识点上以前还错在哪。
 *
 * 第一次错和反复错需要的补救深度完全不同。只带当前这一题的误选，AI 不知道学生是不是在同一组
 * 概念上反复摔跤；把近几次做错的记录一起给它，它才能往真正的顽固盲区上挖。
 */
export function wrongHistoryBlock(
  history: Readonly<Record<string, readonly WrongAttemptRecord[]>>,
  questionIds: readonly number[],
): string {
  const lines: string[] = []
  for (const qid of questionIds) {
    const attempts = history[String(qid)] ?? []
    const wrong = attempts.filter((item) => item.selected_text?.trim())
    if (!wrong.length) continue
    const picks = wrong.map((item) => `「${item.selected_text!.trim()}」`).join('、')
    lines.push(`- 原题 ${qid}：近期还错选过 ${picks}${wrong.length >= 2 ? '（反复错）' : ''}`)
  }
  if (!lines.length) return ''
  return [
    '【这些知识点上你以前还错在哪（反复错的地方才是真正的盲区）】',
    ...lines,
    '出题时优先往这些反复错的混淆点上挖，不要只盯着最后一次的误选。',
  ].join('\n')
}

/**
 * 真题范本：让 AI 照着这门课真题的混淆密度和设问方式命题。
 *
 * 2026-12 用库里 13 个真实错题做过新旧提示词对比：光靠文字规则描述「干扰项要像真题」
 * 效果有限，把真实真题直接摆出来，干扰项的混淆度立刻上一个台阶。库里手动录入的真题
 * （肖秀荣 1000 题、843 等）就是最好的范本来源，按宫殿就近取。
 */
export function examExemplarsBlock(exemplars: readonly ExamExemplar[], limit = 4): string {
  const picked = exemplars.filter((item) => item.stem.trim()).slice(0, limit)
  if (!picked.length) return ''
  const blocks = picked.map((item, index) => {
    const options = item.options
      .map((option) => `  ${option.id ?? ''}. ${String(option.text ?? '').trim()}`)
      .join('\n')
    const analysis = item.analysis.trim()
    return [
      `【真题范本 ${index + 1}】`,
      `题干：${item.stem.trim()}`,
      options,
      `答案：${item.answer}`,
      analysis ? `解析：${analysis.slice(0, 600)}` : '',
    ]
      .filter(Boolean)
      .join('\n')
  })
  return `【这门课的真题长什么样（请照着这个混淆密度和设问方式命题）】\n${blocks.join('\n\n')}`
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

function buildCountDirective(
  config: AttackPackConfig,
  sourceCount?: number,
  totalCapOverride?: number | null,
): { directive: string; coverageRule: string } {
  const count = sourceCount && sourceCount > 0 ? Math.floor(sourceCount) : 0
  const budget = resolveRemediationCountBudget(config, {
    sourceCount: count || undefined,
    totalCapOverride,
  })
  const coverageRule = budget.fewerThanSources && budget.totalMax != null
    ? `新题总数严格不超过 ${budget.totalMax} 道（错题多于上限时，优先为最薄弱的错题出题，不必每道错题都覆盖）`
    : '每道错题至少有 1 道新题'

  if (budget.isFixedTotal) {
    const target = budget.totalMax ?? config.fixedTotalCount
    return {
      directive: `【题量要求】请总共生成恰好 ${target} 道新题（严格不超过 ${target} 道），按错题薄弱程度均匀分配考点。`,
      coverageRule,
    }
  }

  if (budget.perSourceMax != null) {
    const per = budget.perSourceMax
    if (budget.cappedByTotal && budget.totalMax != null && count > 0) {
      if (budget.fewerThanSources) {
        return {
          directive: `【题量要求】本次新题总数严格不超过 ${budget.totalMax} 道（共 ${count} 道错题，优先挑选最薄弱的 ${budget.totalMax} 道错题各生成 1 道针对性新题，严禁超出上限）。`,
          coverageRule,
        }
      }
      const extra = budget.totalMax - count
      return {
        directive: `【题量要求】每道错题最多生成 ${per} 道新题，且本次新题总数严格不超过 ${budget.totalMax} 道（共 ${count} 道错题，先保证每道错题有 1 道新题，其余 ${extra} 道名额分配给最薄弱的错题，总共恰好 ${budget.totalMax} 道）。`,
        coverageRule,
      }
    }
    if (per === 1) {
      const capText = count > 0
        ? `（共 ${count} 道，每道错题严格不超过 1 道）`
        : budget.explicitTotalCap != null
          ? `（每道错题严格不超过 1 道，且本次总数严格不超过 ${budget.explicitTotalCap} 道）`
          : '（每道错题严格不超过 1 道）'
      return {
        directive: `【题量要求】请严格针对下方每一道错题，各生成 1 道针对性新题${capText}。`,
        coverageRule,
      }
    }
    const capText = count > 0
      ? `（共 ${count * per} 道，每道错题严格不超过 ${per} 道）`
      : budget.explicitTotalCap != null
        ? `（每道错题严格不超过 ${per} 道，且本次总数严格不超过 ${budget.explicitTotalCap} 道）`
        : `（每道错题严格不超过 ${per} 道）`
    return {
      directive: `【题量要求】请严格针对下方每一道错题，各生成 ${per} 道递进式新题${capText}。`,
      coverageRule,
    }
  }

  if (budget.totalMax != null) {
    const overflowHint = budget.fewerThanSources
      ? '（错题多于上限时，优先挑选最薄弱的错题出题）'
      : ''
    return {
      directive: `【题量要求】由你根据错题复杂度与薄弱档位自行决定题量（通常每道错题 1~2 道），但本次生成的新题总数严格不超过 ${budget.totalMax} 道${overflowHint}。`,
      coverageRule,
    }
  }

  return {
    directive: '【题量要求】由你根据错题复杂度与薄弱档位自行决定题量（通常每道错题 1~2 道，多点交互题可一题覆盖整块基础）。',
    coverageRule,
  }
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
  examExemplars = [],
  wrongHistory = {},
  wrongQuestionIds = [],
  blueprintDirective = '',
  sourceCount,
  totalCapOverride,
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
  /** 同宫殿手动录入的真题，当范本让 AI 照着命题 */
  examExemplars?: readonly ExamExemplar[]
  /** 每道题最近几次做错的记录 */
  wrongHistory?: Readonly<Record<string, readonly WrongAttemptRecord[]>>
  /** 这些错题历史对应哪些题 */
  wrongQuestionIds?: readonly number[]
  /** 学习者确认过的命题蓝图；出题时照着它来 */
  blueprintDirective?: string
  /** 本次涉及的错题数（用于精确计算单次题量与上限约束） */
  sourceCount?: number
  /** 多宫殿分摊后的当前任务总上限覆盖值 */
  totalCapOverride?: number | null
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
  // 真题范本同样不能丢：自定义模板没有这个位时补在命题质量之前。
  if (examExemplars.length > 0 && !withLocation.includes('{{真题范本}}')) {
    withLocation = withLocation.includes('{{命题质量}}')
      ? withLocation.replace('{{命题质量}}', '{{真题范本}}\n\n{{命题质量}}')
      : `${withLocation}\n\n{{真题范本}}`
  }
  const historyBlock = wrongHistoryBlock(wrongHistory, wrongQuestionIds)
  // 学习者确认过的蓝图优先级最高：放在最前面，让 AI 先看到「要考什么」再看素材。
  if (blueprintDirective && !withLocation.includes('{{命题蓝图}}')) {
    withLocation = `${blueprintDirective}\n\n${withLocation}`
  }
  // 错题历史同样不能丢：自定义模板没有这个位时补在真题范本之前。
  if (historyBlock && !withLocation.includes('{{错题历史}}')) {
    withLocation = withLocation.includes('{{真题范本}}')
      ? withLocation.replace('{{真题范本}}', '{{错题历史}}\n\n{{真题范本}}')
      : withLocation.includes('{{命题质量}}')
        ? withLocation.replace('{{命题质量}}', '{{错题历史}}\n\n{{命题质量}}')
        : `${withLocation}\n\n{{错题历史}}`
  }
  const qualityBlock = [existingQuestionsBlock(existingStems), QUALITY_RULES].filter(Boolean).join('\n\n')
  const exemplarBlock = examExemplarsBlock(examExemplars)
  const { directive: countDirective, coverageRule } = buildCountDirective(
    resolved,
    sourceCount ?? (wrongQuestionIds.length || undefined),
    totalCapOverride,
  )
  const rendered = withLocation
    .replaceAll('{{学科身份}}', examinerIdentity(learnerLocation, resolved.examTarget))
    .replaceAll('{{学习位置}}', locationBlock)
    .replaceAll('{{难度要求}}', difficultyBlock)
    .replaceAll('{{解析要求}}', explanation)
    .replaceAll('{{策略指令}}', strategyDirective(resolved.strategy, roundNumber))
    .replaceAll('{{题量要求}}', countDirective)
    .replaceAll('{{题量覆盖约束}}', coverageRule)
    .replaceAll('{{题型要求}}', typeDirective)
    .replaceAll('{{轮次}}', String(roundNumber))
    .replaceAll('{{诊断处方}}', diagnosisBlock)
    .replaceAll('{{错因病历}}', diagnosisMemoryBlock)
    .replaceAll('{{历史错因链}}', combinedPrior)
    .replaceAll('{{附加要求}}', extraBlock)
    .replaceAll('{{命题质量}}', qualityBlock)
    .replaceAll('{{真题范本}}', exemplarBlock)
    .replaceAll('{{错题历史}}', historyBlock)
    .replaceAll('{{命题蓝图}}', blueprintDirective)
    .replaceAll('{{JSON协议}}', buildJsonProtocol(allowedTypes))
    .replace(/\n{3,}/g, '\n\n')
    .trim()

  return rendered
}
