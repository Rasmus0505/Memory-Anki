import { describe, expect, it } from 'vitest'
import type { FreestyleCard, PalaceQuizQuestion } from '@/shared/api/contracts'
import { summarizeQuizUnitRatings } from '../quizUnitRatings'
import { buildLiveTelemetry, diffTelemetryForCausalEvents } from './unitStatusModel'
import { parseExternalAiRemediationJson } from './remediationJsonParser'
import { buildRemediationPromptHeader } from '@/widgets/quiz-wrong-export/remediationPrompts'

function mkCard(unitId: string, palaceId: number, title: string, nodeUids: string[]): FreestyleCard {
  return {
    type: 'mindmap_branch',
    id: `card-${unitId}`,
    unit_id: unitId,
    palace_id: palaceId,
    palace_title: '教育史',
    anchor_uid: nodeUids[0],
    node_uids: nodeUids,
    context_path: [{ uid: nodeUids[0], text: title }],
  } as unknown as FreestyleCard
}

function mkQuestion(id: number, palaceId: number, stem: string): PalaceQuizQuestion {
  return {
    id,
    palace_id: palaceId,
    sort_order: id,
    correct_count: 0,
    incorrect_count: 0,
    attempt_count: 0,
    question_type: 'multiple_choice',
    stem,
    options: [
      { id: 'A', text: '选项A' },
      { id: 'B', text: '选项B' },
    ],
    answer_payload: { correct_option_id: 'A' },
    analysis: '解析',
    source_meta: {
      source_kind: 'manual',
      page_numbers: null,
      image_names: null,
      extra_prompt: '',
      ai_call_log_id: null,
      generated_at: '2026-11-29T00:00:00Z',
      generation_mode: 'manual',
    },
    created_at: null,
    updated_at: null,
  }
}

describe('unitStatusModel & remediation auto-rating', () => {
  const cards = [mkCard('u1', 10, '蔡元培思想', ['n1', 'n2'])]
  const questions = [mkQuestion(1, 10, 'Q1'), mkQuestion(2, 10, 'Q2')]
  const bindingData = {
    bindings: [
      { question_id: 1, palace_id: 10, node_uid: 'n1' },
      { question_id: 2, palace_id: 10, node_uid: 'n2' },
    ],
    roots: { 10: 'root-10' },
    members: { u1: ['n1', 'n2'] },
  }

  it('distinguishes mid-progress from final pass and emits causal events', () => {
    const t0 = buildLiveTelemetry({ questions, states: {}, cards, bindingData })
    expect(t0.units[0]?.phase).toBe('untested')
    expect(t0.units[0]?.effectiveRating).toBeNull()

    const t1 = buildLiveTelemetry({
      questions,
      states: { 1: { resolved: true, correct: true } },
      cards,
      bindingData,
    })
    expect(t1.units[0]?.phase).toBe('in_progress')
    expect(t1.units[0]?.effectiveRating).toBeNull()
    const midEvents = diffTelemetryForCausalEvents(t0, t1, 1000)
    expect(midEvents.map((e) => e.kind)).toContain('mid_progress')

    const t2 = buildLiveTelemetry({
      questions,
      states: {
        1: { resolved: true, correct: true },
        2: { resolved: true, correct: true },
      },
      cards,
      bindingData,
    })
    expect(t2.units[0]?.phase).toBe('final_passed')
    expect(t2.units[0]?.effectiveRating).toBe(3)
    const finalEvents = diffTelemetryForCausalEvents(t1, t2, 2000)
    expect(finalEvents.map((e) => e.kind)).toEqual(['unit_final_remembered', 'palace_cleared'])
  })

  it('flips weak unit to 记得 when latest remediation round passes all items', () => {
    const ratings = summarizeQuizUnitRatings({
      questions,
      states: {
        1: { resolved: true, correct: false },
        2: { resolved: true, correct: true },
      },
      cards,
      bindings: bindingData.bindings,
      rootUids: bindingData.roots,
      remediatedPassedUnitIds: new Set(['u1']),
    })
    expect(ratings[0]?.rating).toBe(3)
    expect(ratings[0]?.selected).toBe(true)
  })
})

describe('remediationJsonParser & prompt suite', () => {
  const cards = [mkCard('u1', 10, '蔡元培思想', ['n1'])]
  const bindingData = {
    bindings: [{ question_id: 1, palace_id: 10, node_uid: 'n1' }],
    roots: { 10: 'root-10' },
    members: { u1: ['n1'] },
  }

  it('parses fenced JSON with partial-valid recovery', () => {
    const raw = `好的，这是为你出的题：
\`\`\`json
[
  {
    "palace_id": 10,
    "target_node_id": "n1",
    "derived_from_question_id": 1,
    "remediation_tier": "L2_discriminate",
    "remediation_round": 1,
    "question_type": "single_choice",
    "stem": "五育并举中属于蔡元培首创并强调超轶现世的是？",
    "options": [
      { "key": "A", "text": "军国民教育" },
      { "key": "B", "text": "世界观教育" }
    ],
    "answer": ["B"],
    "trap_note": "不要与实利主义教育混淆",
    "explanation": "世界观教育超越现世。"
  },
  {
    "stem": ""
  }
]
\`\`\``
    const res = parseExternalAiRemediationJson(raw, {
      roundNumber: 1,
      promptStrategy: 'adaptive_tiered',
      cards,
      bindingData,
      mainQuestions: [],
      fallbackPalaceId: 10,
    })
    expect(res.items).toHaveLength(1)
    expect(res.errors).toHaveLength(1)
    expect(res.items[0]?.remediationMeta.unitId).toBe('u1')
    expect(res.items[0]?.answer_payload.correct_option_id).toBe('B')
    expect(res.items[0]?.source_meta.source_kind).toBe('external_ai_remediation')
  })

  it('restores palace and real node from a short source question reference', () => {
    const res = parseExternalAiRemediationJson(JSON.stringify([{
      derived_from_question_id: 1,
      question_type: 'single_choice',
      stem: '仅通过原题号关联的新题',
      options: [{ key: 'A', text: '甲' }, { key: 'B', text: '乙' }],
      answer: ['B'],
    }]), {
      roundNumber: 1, promptStrategy: 'adaptive_tiered', cards, bindingData,
      mainQuestions: [mkQuestion(1, 10, '来源题')], fallbackPalaceId: null,
    })
    expect(res.errors).toEqual([])
    expect(res.items[0]?.remediationMeta).toMatchObject({
      palaceId: 10, targetNodeId: 'n1', unitId: 'u1', derivedFromQuestionId: 1,
    })
  })

  it('includes round-2 history chain and tier prescriptions in adaptive prompt', () => {
    const header = buildRemediationPromptHeader({
      strategy: 'adaptive_tiered',
      roundNumber: 2,
      unitDiagnoses: [{
        unitId: 'u1',
        unitTitle: '蔡元培思想',
        palaceId: 10,
        rating: 1,
        wrongCount: 2,
        questionIds: [1, 2],
      }],
      priorRoundWrongs: [{
        roundNumber: 1,
        unitTitle: '蔡元培思想',
        targetNodeId: 'n1',
        derivedFromQuestionId: 1,
        stem: '旧题干',
        selectedAnswer: 'A',
        correctAnswer: 'B',
        trapNote: '混淆点',
      }],
    })
    expect(header).toContain('第 2 轮深挖要求')
    expect(header).toContain('忘记（重度松动，需 L1+L2）')
    expect(header).toContain('前序轮次仍未打通的历史错因链')
  })

  it('parses all 5 rich interactive question types and produces collectable drafts', () => {
    const raw = JSON.stringify({
      questions: [
        {
          target_node_id: 'n1',
          question_type: 'matching',
          stem: '连线匹配',
          pairs: [
            { left_id: 'L1', left: '甲', right_id: 'R1', right: '1' },
            { left_id: 'L2', left: '乙', right_id: 'R2', right: '2' },
          ],
          analysis: '解析',
        },
        {
          target_node_id: 'n1',
          question_type: 'categorization',
          stem: '分桶归类',
          categories: [
            { id: 'C1', name: '组A' },
            { id: 'C2', name: '组B' },
          ],
          items: [
            { id: 'I1', text: '项1', category_id: 'C1' },
            { id: 'I2', text: '项2', category_id: 'C2' },
          ],
        },
        {
          target_node_id: 'n1',
          question_type: 'ordering',
          stem: '脉络排序',
          items: [
            { id: 'O1', text: '先' },
            { id: 'O2', text: '后' },
          ],
          correct_order_ids: ['O1', 'O2'],
        },
        {
          target_node_id: 'n1',
          question_type: 'statement_set',
          stem: '连判组',
          statements: [
            { id: 'S1', text: '陈述1', is_true: true, correction: '提示' },
            { id: 'S2', text: '陈述2', is_true: false },
          ],
        },
        {
          target_node_id: 'n1',
          question_type: 'cloze_choice',
          stem: '词卡填空',
          template: '因为{{b1}}所以{{b2}}',
          blanks: [
            { id: 'b1', answer: '原因' },
            { id: 'b2', answer: '结果' },
          ],
          word_bank: ['原因', '结果', '干扰'],
        },
      ],
    })
    const res = parseExternalAiRemediationJson(raw, {
      roundNumber: 1,
      promptStrategy: 'adaptive_tiered',
      cards,
      bindingData,
      mainQuestions: [],
      fallbackPalaceId: 10,
    })
    expect(res.errors).toEqual([])
    expect(res.items.map((q) => q.question_type)).toEqual([
      'matching',
      'categorization',
      'ordering',
      'statement_set',
      'cloze_choice',
    ])
    expect(res.items[0]?.answer_payload.pairs).toHaveLength(2)
    expect(res.items[3]?.answer_payload.statements).toHaveLength(2)
    expect(res.items[4]?.answer_payload.template).toBe('因为{{b1}}所以{{b2}}')
  })

  it('parses compact JSON protocol for all 8 question types with >=35% char savings over verbose format', () => {
    const compactPayload = [
      {
        src: 1, tier: 'L1', type: 'sc', stem: '单选紧凑',
        options: ['甲选项', '乙选项', '丙选项', '丁选项'], answer: 'B',
        trap: '混淆甲乙', exp: '考点：乙正确，甲混淆定义。',
      },
      {
        src: 1, tier: 'L2', type: 'mc', stem: '多选紧凑',
        options: ['项A', '项B', '项C', '项D'], answer: ['A', 'C'],
        trap: '漏选C', exp: '考点：AC正确。',
      },
      {
        src: 1, tier: 'L1', type: 'tf', stem: '判断紧凑',
        answer: false, false_exp: '主体张冠李戴',
        trap: '注意主体', exp: '考点：应为杜威而非赫尔巴特。',
      },
      {
        src: 1, tier: 'L1', type: 'match', stem: '连线紧凑',
        pairs: [['赫尔巴特', '普通教育学'], ['杜威', '民主主义与教育']],
        trap: '区分流派', exp: '考点：代表作对应。',
      },
      {
        src: 1, tier: 'L2', type: 'cat', stem: '归类紧凑',
        groups: { 传统派: ['教师中心', '教材中心'], 现代派: ['儿童中心', '活动中心'] },
        trap: '区分三中心', exp: '考点：新旧三中心对比。',
      },
      {
        src: 1, tier: 'L1', type: 'order', stem: '排序紧凑',
        order: ['明了', '联想', '系统', '方法'],
        trap: '顺序易混', exp: '考点：四阶段教学法。',
      },
      {
        src: 1, tier: 'L2', type: 'stmt', stem: '连判紧凑',
        statements: [['赫尔巴特提出四阶段论', true], ['杜威强调教师中心', false, '应为儿童中心']],
        trap: '概念互换', exp: '考点：辨析核心观点。',
      },
      {
        src: 1, tier: 'L3', type: 'cloze', stem: '填空紧凑',
        template: '现代三中心强调{{儿童}}、{{经验}}与活动。',
        distractors: ['教师', '教材'],
        trap: '新旧三中心', exp: '考点：杜威现代三中心。',
      },
    ]
    const compactRaw = JSON.stringify(compactPayload)
    const verboseRaw = JSON.stringify([
      {
        derived_from_question_id: 1, remediation_tier: 'L1_anchor', remediation_round: 1, question_type: 'single_choice',
        stem: '单选紧凑',
        options: [{ key: 'A', text: '甲选项' }, { key: 'B', text: '乙选项' }, { key: 'C', text: '丙选项' }, { key: 'D', text: '丁选项' }],
        answer: ['B'], trap_note: '混淆甲乙', explanation: '考点：乙正确，甲混淆定义。',
      },
      {
        derived_from_question_id: 1, remediation_tier: 'L2_discriminate', remediation_round: 1, question_type: 'multiple_choice',
        stem: '多选紧凑',
        options: [{ key: 'A', text: '项A' }, { key: 'B', text: '项B' }, { key: 'C', text: '项C' }, { key: 'D', text: '项D' }],
        answer: ['A', 'C'], trap_note: '漏选C', explanation: '考点：AC正确。',
      },
      {
        derived_from_question_id: 1, remediation_tier: 'L1_anchor', remediation_round: 1, question_type: 'true_false',
        stem: '判断紧凑', answer: false, false_explanation: '主体张冠李戴',
        trap_note: '注意主体', explanation: '考点：应为杜威而非赫尔巴特。',
      },
      {
        derived_from_question_id: 1, remediation_tier: 'L1_anchor', remediation_round: 1, question_type: 'matching',
        stem: '连线紧凑',
        pairs: [{ left_id: 'L1', left: '赫尔巴特', right_id: 'R1', right: '普通教育学' }, { left_id: 'L2', left: '杜威', right_id: 'R2', right: '民主主义与教育' }],
        trap_note: '区分流派', explanation: '考点：代表作对应。',
      },
      {
        derived_from_question_id: 1, remediation_tier: 'L2_discriminate', remediation_round: 1, question_type: 'categorization',
        stem: '归类紧凑',
        categories: [{ id: 'C1', name: '传统派' }, { id: 'C2', name: '现代派' }],
        items: [
          { id: 'I1', text: '教师中心', category_id: 'C1' }, { id: 'I2', text: '教材中心', category_id: 'C1' },
          { id: 'I3', text: '儿童中心', category_id: 'C2' }, { id: 'I4', text: '活动中心', category_id: 'C2' },
        ],
        trap_note: '区分三中心', explanation: '考点：新旧三中心对比。',
      },
      {
        derived_from_question_id: 1, remediation_tier: 'L1_anchor', remediation_round: 1, question_type: 'ordering',
        stem: '排序紧凑',
        items: [{ id: 'O1', text: '明了' }, { id: 'O2', text: '联想' }, { id: 'O3', text: '系统' }, { id: 'O4', text: '方法' }],
        correct_order_ids: ['O1', 'O2', 'O3', 'O4'],
        trap_note: '顺序易混', explanation: '考点：四阶段教学法。',
      },
      {
        derived_from_question_id: 1, remediation_tier: 'L2_discriminate', remediation_round: 1, question_type: 'statement_set',
        stem: '连判紧凑',
        statements: [
          { id: 'S1', text: '赫尔巴特提出四阶段论', is_true: true, correction: '' },
          { id: 'S2', text: '杜威强调教师中心', is_true: false, correction: '应为儿童中心' },
        ],
        trap_note: '概念互换', explanation: '考点：辨析核心观点。',
      },
      {
        derived_from_question_id: 1, remediation_tier: 'L3_transfer', remediation_round: 1, question_type: 'cloze_choice',
        stem: '填空紧凑', template: '现代三中心强调{{b1}}、{{b2}}与活动。',
        blanks: [{ id: 'b1', answer: '儿童' }, { id: 'b2', answer: '经验' }],
        word_bank: ['儿童', '经验', '教师', '教材'],
        trap_note: '新旧三中心', explanation: '考点：杜威现代三中心。',
      },
    ], null, 2)

    expect(compactRaw.length).toBeLessThan(verboseRaw.length * 0.65)

    const res = parseExternalAiRemediationJson(compactRaw, {
      roundNumber: 1,
      promptStrategy: 'adaptive_tiered',
      cards,
      bindingData,
      mainQuestions: [mkQuestion(1, 10, '来源题')],
      fallbackPalaceId: 10,
    })
    expect(res.errors).toEqual([])
    expect(res.items).toHaveLength(8)
    expect(res.items.map((q) => q.question_type)).toEqual([
      'multiple_choice',
      'multiple_choice',
      'true_false',
      'matching',
      'categorization',
      'ordering',
      'statement_set',
      'cloze_choice',
    ])
    expect(res.items[0]?.remediationMeta.tier).toBe('L1_anchor')
    expect(res.items[1]?.answer_payload.correct_option_ids).toEqual(['A', 'C'])
    expect(res.items[2]?.answer_payload).toMatchObject({ correct_answer: false, false_explanation: '主体张冠李戴' })
    expect(res.items[4]?.answer_payload.categories).toHaveLength(2)
    expect(res.items[4]?.answer_payload.items).toHaveLength(4)
    expect(res.items[5]?.answer_payload.correct_order_ids).toHaveLength(4)
    expect(res.items[6]?.answer_payload.statements?.[1]?.correction).toBe('应为儿童中心')
    expect(res.items[7]?.answer_payload.template).toBe('现代三中心强调{{1}}、{{2}}与活动。')
    expect(res.items[7]?.answer_payload.blanks).toEqual([{ id: '1', answer: '儿童' }, { id: '2', answer: '经验' }])
    expect(res.items[7]?.answer_payload.word_bank).toEqual(['儿童', '经验', '教师', '教材'])
  })
})
