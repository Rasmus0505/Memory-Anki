/**
 * 科普卡（白皮书 5.2，第一版 16 张）：大白话一句、原理三句、出处、它在这个系统里体现在哪。
 * ★ = 教育心理学常见考点。文字为本项目自写的概括，不摘抄原文。
 */

export interface ScienceCard {
  id: string
  title: string
  term: string
  plain: string
  principle: string[]
  source: string
  where: string
  exam: boolean
}

export const SCIENCE_CARDS: ScienceCard[] = [
  {
    id: 'forgetting-curve',
    title: '遗忘曲线',
    term: 'Forgetting curve',
    plain: '学过的东西，不复习就会越忘越多，头几天忘得最快。',
    principle: [
      '记忆保持量随时间大致呈先快后慢的下降。',
      '每次成功回忆后，下降会变得更平缓。',
      '所以复习时间应当随着掌握程度逐步拉长。',
    ],
    source: 'Ebbinghaus 1885',
    where: '每个知识点都有一条自己的遗忘曲线；“快忘了”标签就是曲线快跌到底时提醒你。',
    exam: true,
  },
  {
    id: 'spacing',
    title: '间隔效应',
    term: 'Spacing effect',
    plain: '同样的复习次数，分散在几天里做，比一口气做完记得牢得多。',
    principle: [
      '集中重复带来的“熟悉感”很快消退。',
      '间隔开的复习迫使大脑重新提取，巩固更深。',
      '最佳间隔与想记住多久成正比。',
    ],
    source: 'Cepeda 等 2006',
    where: '做错的点会在本轮、隔天、几天后各考一次（回马枪三连）。',
    exam: true,
  },
  {
    id: 'testing',
    title: '测试效应',
    term: 'Testing effect / retrieval practice',
    plain: '做题本身就是最好的复习，比再读一遍有效得多。',
    principle: [
      '从记忆里“拿出来”这个动作会强化记忆本身。',
      '即使没有反馈，提取练习也优于重读。',
      '提取越费力（但仍成功），收益越大。',
    ],
    source: 'Roediger & Karpicke 2006',
    where: '整个刷题流的立足点：用做题代替重读。',
    exam: false,
  },
  {
    id: 'new-disuse',
    title: '存储强度与提取强度',
    term: 'New theory of disuse',
    plain: '“记得牢”和“现在想得起来”是两回事；快想不起来时复习，收获最大。',
    principle: [
      '存储强度只增不减，提取强度会随时间衰退。',
      '提取强度越低时成功回忆，存储强度涨得越多。',
      '因此“快忘了但还想得起来”是复习的黄金时刻。',
    ],
    source: 'Bjork & Bjork 1992',
    where: '“快忘了”标签：想起把握在 50%–75% 之间的点优先出题。',
    exam: false,
  },
  {
    id: 'desirable-difficulty',
    title: '必要难度',
    term: 'Desirable difficulties',
    plain: '学的时候稍微费点劲，反而记得更久；太顺手的练习收益很小。',
    principle: [
      '让练习变难的某些做法会降低当下表现，却提高长期保持。',
      '包括间隔、穿插、变式、提取等。',
      '难度必须是“努力能克服”的，否则就是无效难度。',
    ],
    source: 'Bjork 1994',
    where: '连续三次秒答对的题会“退休”，换成变式题或更高层级的题。',
    exam: false,
  },
  {
    id: 'interleaving',
    title: '穿插练习',
    term: 'Interleaving',
    plain: '把容易混的东西交替着练，比一类练完再练下一类更能分清它们。',
    principle: [
      '分块练习时，你不需要判断“这是哪一类”。',
      '穿插迫使你每次先辨认，再提取。',
      '对相似概念的辨别力提升最明显。',
    ],
    source: 'Rohrer & Taylor 2007',
    where: '“易混切割”标签，以及同单元不连出 3 题的节奏约束。',
    exam: false,
  },
  {
    id: 'pretesting',
    title: '预测试效应',
    term: 'Pretesting effect',
    plain: '还没学就先试着答一下，哪怕答错，之后学得更好。',
    principle: [
      '预先作答会激活相关知识、制造“想知道答案”的好奇。',
      '随后的学习更有针对性。',
      '前提是之后马上看到正确答案。',
    ],
    source: 'Richland 等 2009',
    where: '新知识点进入刷题流时，先出一道预习题。',
    exam: false,
  },
  {
    id: 'hypercorrection',
    title: '超矫正效应',
    term: 'Hypercorrection effect',
    plain: '越是自信地答错，被纠正后记得越牢。',
    principle: [
      '高自信错误被纠正时会引起强烈的“意外”。',
      '这种意外让注意力集中在正确答案上。',
      '所以高自信错误值得特别跟进。',
    ],
    source: 'Butterfield & Metcalfe 2001',
    where: '又快又错的题，错因权重额外加分，回马枪优先安排。',
    exam: false,
  },
  {
    id: 'zpd',
    title: '最近发展区',
    term: 'Zone of proximal development',
    plain: '最该学的，是“差一点就会”的那些东西。',
    principle: [
      '学习者独立能做到的与在帮助下能做到的之间存在一段区域。',
      '教学落在这段区域里最有效。',
      '太难或太易都会降低学习效率。',
    ],
    source: 'Vygotsky 1978',
    where: '新点只从“前置都掌握了”的知识外缘里挑。',
    exam: true,
  },
  {
    id: 'kst',
    title: '知识空间理论',
    term: 'Knowledge space theory',
    plain: '知识点之间有先后：没学会 A，B 也学不会。',
    principle: [
      '一个领域的知识可以表示为带先后关系的网络。',
      '学习者的状态是网络中“已掌握”的一个子集。',
      '下一步应该学的，是紧挨着这个子集外缘的点。',
    ],
    source: 'Doignon & Falmagne 1999',
    where: '知识点关系网、外缘解锁、做错时沿关系网诊断病根。',
    exam: false,
  },
  {
    id: 'implicit-repetition',
    title: '隐式重复',
    term: 'Implicit repetition',
    plain: '做一道综合题，顺带也复习了它用到的基础知识点。',
    principle: [
      '高级知识点的练习会间接练到它的前置知识。',
      '这部分复习可以按比例计入前置点的记忆。',
      '这样能少刷很多重复的基础题。',
    ],
    source: 'Skycak（Math Academy）',
    where: '答对后的“涟漪”：顺带巩固了几个点，它们的复习会相应推迟。',
    exam: false,
  },
  {
    id: 'bkt',
    title: '贝叶斯知识追踪',
    term: 'Bayesian knowledge tracing',
    plain: '答对不一定是会，答错不一定是不会——要把“蒙对”和“失手”算进去。',
    principle: [
      '把“是否掌握”当作看不见的状态。',
      '每次作答都按蒙对率和失手率更新这个状态的概率。',
      '选项越少，蒙对的可能越大，单次答对的证据就越弱。',
    ],
    source: 'Corbett & Anderson 1995',
    where: '“蒙的”键、蒙对复验，以及做错时给每个嫌疑点算概率。',
    exam: false,
  },
  {
    id: 'metacognition',
    title: '元认知与校准',
    term: 'Metacognition & calibration',
    plain: '知道自己会什么、不会什么，本身就是一种能力，而且能练。',
    principle: [
      '学习者普遍高估自己的掌握程度。',
      '把“自信”和“实际”并排摆出来，是改善校准最直接的办法。',
      '校准越好，自主安排学习就越准确。',
    ],
    source: 'Flavell 1979；Dunlosky & Metcalfe 2009',
    where: '每道题的小标签、教练点评、成长报告里“引擎预计 vs 实际”。',
    exam: true,
  },
  {
    id: 'cognitive-load',
    title: '认知负荷',
    term: 'Cognitive load theory',
    plain: '脑子的“工作台”很小，界面上多一样东西，就少一分心思做题。',
    principle: [
      '工作记忆容量有限。',
      '与学习无关的信息会占用这部分容量（外在负荷）。',
      '好的设计尽量减少外在负荷，把容量留给内容本身。',
    ],
    source: 'Sweller 1988',
    where: '题卡只多一个键；所有解释都折叠起来，点开才看。',
    exam: true,
  },
  {
    id: 'flow',
    title: '心流',
    term: 'Flow',
    plain: '难度刚好、节奏顺畅时，人会全情投入、忘记时间。',
    principle: [
      '挑战与能力匹配时最容易进入心流。',
      '太难焦虑，太易无聊。',
      '即时反馈和清晰目标能维持这种状态。',
    ],
    source: 'Csikszentmihalyi 1990',
    where: '连续几道耗脑题后偶尔插一道“秒杀”题，调节节奏。',
    exam: false,
  },
  {
    id: 'sdt',
    title: '自我决定论与自我效能',
    term: 'Self-determination theory / self-efficacy',
    plain: '知道为什么、看得见进步，人就更愿意坚持。',
    principle: [
      '自主、胜任、关联三种需要被满足时，内在动机最强。',
      '亲身体验到的成功最能提升“我能行”的信念。',
      '所以要让进步看得见、让理由说得清。',
    ],
    source: 'Deci & Ryan 2000；Bandura 1977',
    where: '白盒标签说明为什么出这题；今日达标和成长报告让变化看得见。',
    exam: true,
  },
]

/** 每个标签最相关的那张卡（标签卡片里“这是什么原理”链接）。 */
export const TAG_SCIENCE: Record<string, string> = {
  retest: 'spacing',
  probe: 'kst',
  guess_check: 'bkt',
  sweep: 'implicit-repetition',
  golden: 'new-disuse',
  discriminate: 'interleaving',
  new: 'zpd',
  deepen: 'desirable-difficulty',
  crit: 'flow',
  extra: 'testing',
  review: 'forgetting-curve',
}

export function scienceCard(id: string | undefined): ScienceCard | undefined {
  return SCIENCE_CARDS.find((card) => card.id === id)
}
