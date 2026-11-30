import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { FreestyleCard, PalaceQuizQuestion } from '@/shared/api/contracts'
import { mergeDiagnosisEntries, type RemediationDiagnosisEntry } from '@/widgets/quiz-wrong-export/diagnosisMemory'
import { buildRemediationPromptHeader } from '@/widgets/quiz-wrong-export/remediationPrompts'
import {
  computeUnitPreviewCoverage,
  extractUnitKnowledgePoints,
  type StoredPreviewSession,
} from './previewModel'
import { buildChapterPreviewPrompt } from './previewPrompts'
import { QuizDiagnosisMemoryStrip } from './QuizDiagnosisMemoryStrip'
import { QuizStageFlowRail } from './QuizStageFlowRail'
import { parseExternalAiRemediationJson } from './remediationJsonParser'
import { collectPriorRoundWrongs } from './remediationSessionHelpers'

function mkCard(unitId: string, palaceId: number, title: string, nodeUids: string[]): FreestyleCard {
  return {
    type: 'mindmap_branch',
    id: `card-${unitId}`,
    unit_id: unitId,
    palace_id: palaceId,
    palace_title: '中教史',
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
      generated_at: '2026-11-30T00:00:00Z',
      generation_mode: 'manual',
    },
    created_at: null,
    updated_at: null,
  }
}

describe('dual-envelope diagnosis memory and R1->R2->R3 lineage', () => {
  const cards = [mkCard('u1', 10, '朱子读书法', ['n1', 'n2'])]
  const bindingData = {
    bindings: [{ question_id: 101, palace_id: 10, node_uid: 'n1' }],
    roots: { 10: 'r10' },
    members: { u1: ['n1', 'n2'] },
  }

  it('parses {"d":[...],"q":[...]} envelope, preserves rootSourceId across generations, and injects diagnosis into R2 prompt', () => {
    const r1Raw = `这是第1轮结果：
\`\`\`json
{
  "d": [
    {
      "u": "朱子读书法",
      "root": "confuse",
      "stuck": ["混淆居敬持志与循序渐进的根本前提地位", "误将程颐语录归为朱熹", "多余第三条应被压缩截断"],
      "fixed": [],
      "next": "改用教学情境反例辨析六法边界"
    }
  ],
  "q": [
    {
      "src": 101,
      "tier": "L2",
      "type": "stmt",
      "stem": "判断朱子读书法相关表述：",
      "statements": [
        ["居敬持志是朱子读书法的根本前提", true],
        ["切己体察强调死记硬背原文", false, "应强调联系自身体验"]
      ],
      "trap": "区分六法各自侧重点",
      "exp": "居敬持志为根本，切己体察重体验。"
    }
  ]
}
\`\`\``

    const r1 = parseExternalAiRemediationJson(r1Raw, {
      roundNumber: 1,
      promptStrategy: 'adaptive_tiered',
      cards,
      bindingData,
      mainQuestions: [mkQuestion(101, 10, '原题101')],
      fallbackPalaceId: 10,
      nextTempId: () => -11,
    })

    expect(r1.errors).toEqual([])
    expect(r1.envelopeDetected).toBe(true)
    expect(r1.diagnoses).toHaveLength(1)
    expect(r1.diagnoses[0]).toMatchObject({
      unitId: 'u1',
      palaceId: 10,
      rootCause: 'confuse',
      updatedRound: 1,
    })
    expect(r1.diagnoses[0]?.stuckPoints).toHaveLength(2)
    expect(r1.items[0]?.remediationMeta.rootSourceId).toBe(101)

    // Simulate R1 wrong on statement_set (statement 2 wrongly judged true) and generate R2 derived from -11
    const priorWrongs = collectPriorRoundWrongs({
      rounds: [{
        roundNumber: 1,
        items: r1.items,
        states: { '-11': { resolved: true, correct: false, statementAnswers: { stmt_1: true, stmt_2: true } } },
        createdAt: 1,
      }],
      mainQuestions: [mkQuestion(101, 10, '原题101')],
      mainQuestionStates: { 101: { resolved: true, correct: false, selectedOptionId: 'B' } },
      bindingData,
      cards,
      unitTitleById: new Map([['u1', '朱子读书法']]),
    })
    expect(priorWrongs).toHaveLength(2)
    expect(priorWrongs[0]?.roundNumber).toBe(0)
    expect(priorWrongs[0]?.rootSourceId).toBe(101)
    expect(priorWrongs[1]?.roundNumber).toBe(1)
    expect(priorWrongs[1]?.rootSourceId).toBe(101)
    expect(priorWrongs[1]?.selectedAnswer).toContain('判对✗')

    const r2Prompt = buildRemediationPromptHeader({
      strategy: 'adaptive_tiered',
      roundNumber: 2,
      diagnosisEntries: r1.diagnoses,
      priorRoundWrongs: priorWrongs,
    })
    expect(r2Prompt).toContain('前序轮次累积错因病历')
    expect(r2Prompt).toContain('混淆居敬持志与循序渐进的根本前提地位')
    expect(r2Prompt).toContain('判对✗')
    expect(r2Prompt).toContain('{"d":[...],"q":[...]}')

    // R2 item derived from R1's -11 still traces rootSourceId back to 101
    const r2 = parseExternalAiRemediationJson(JSON.stringify({
      d: [{
        u: '朱子读书法',
        root: 'transfer',
        stuck: ['情境题仍漏看切己体察'],
        fixed: ['已分清居敬持志与循序渐进'],
        next: '构造课堂读书指导案例测试迁移',
      }],
      q: [{
        src: -11,
        tier: 'L3',
        type: 'sc',
        stem: 'R2 情境迁移题',
        options: ['切己体察', '循序渐进'],
        answer: 'A',
        exp: '解析',
      }],
    }), {
      roundNumber: 2,
      promptStrategy: 'adaptive_tiered',
      cards,
      bindingData,
      mainQuestions: [mkQuestion(101, 10, '原题101'), ...r1.items],
      fallbackPalaceId: 10,
      nextTempId: () => -22,
    })

    expect(r2.items[0]?.remediationMeta.derivedFromQuestionId).toBe(-11)
    expect(r2.items[0]?.remediationMeta.rootSourceId).toBe(101)

    const merged = mergeDiagnosisEntries(r1.diagnoses, r2.diagnoses)
    expect(merged).toHaveLength(1)
    expect(merged[0]?.updatedRound).toBe(2)
    expect(merged[0]?.fixedPoints).toContain('已分清居敬持志与循序渐进')
    expect(merged[0]?.stuckPoints).toEqual(['情境题仍漏看切己体察'])
  })

  it('renders collapsible QuizDiagnosisMemoryStrip with inline edit and delete', () => {
    const onUpdate = vi.fn()
    const onRemove = vi.fn()
    const entries: RemediationDiagnosisEntry[] = [{
      id: 'diag:u1',
      unitId: 'u1',
      unitTitle: '朱子读书法',
      rootCause: 'confuse',
      stuckPoints: ['混淆居敬持志与循序渐进', '漏看切己体察'],
      fixedPoints: ['记住六法名称'],
      nextAngle: '课堂情境反例',
      updatedRound: 2,
    }]

    render(
      <QuizDiagnosisMemoryStrip
        entries={entries}
        onUpdateEntry={onUpdate}
        onRemoveEntry={onRemove}
      />,
    )

    const toggle = screen.getByRole('button', { name: /AI 已记住前 2 轮的 2 个顽固坑/ })
    expect(screen.queryByText('混淆居敬持志与循序渐进')).toBeNull()
    fireEvent.click(toggle)
    expect(screen.getByText('混淆居敬持志与循序渐进')).toBeTruthy()
    expect(screen.getByText(/已攻破：记住六法名称/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '编辑 朱子读书法 错因' }))
    fireEvent.change(screen.getByPlaceholderText(/顽固误区/), { target: { value: '只剩切己体察模糊' } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    expect(onUpdate).toHaveBeenCalledWith('diag:u1', {
      stuckPoints: ['只剩切己体察模糊'],
      nextAngle: '课堂情境反例',
    })

    fireEvent.click(screen.getByRole('button', { name: '删除 朱子读书法 错因' }))
    expect(onRemove).toHaveBeenCalledWith('diag:u1')
  })
})

describe('chapter preview coverage tracker, prompts, and 3-stage flow rail', () => {
  it('extracts unit mindmap points, tracks covered vs uncovered nodes, and builds targeted follow-up prompts', () => {
    const editorDoc = {
      root: {
        data: { uid: 'root', text: '宋代教育' },
        children: [
          {
            data: { uid: 'u-zhuzi', text: '朱子读书法' },
            children: [
              { data: { uid: 'c1', text: '循序渐进', note: '量力而行' }, children: [] },
              { data: { uid: 'c2', text: '熟读精思' }, children: [] },
              { data: { uid: 'c3', text: '虚心涵泳' }, children: [] },
              { data: { uid: 'c4', text: '切己体察' }, children: [] },
            ],
          },
        ],
      },
    }

    const extracted = extractUnitKnowledgePoints({
      editorDoc,
      unitTitle: '朱子读书法',
      memberNodeUids: ['u-zhuzi', 'c1', 'c2', 'c3', 'c4'],
      anchorUid: 'u-zhuzi',
    })
    expect(extracted.points).toEqual(['循序渐进', '熟读精思', '虚心涵泳', '切己体察'])
    expect(extracted.outline).toContain('备注：量力而行')

    const previewSession: StoredPreviewSession = {
      items: [{
        ...mkQuestion(-50, 10, '预习连线'),
        remediationMeta: {
          round: 1,
          tier: 'L1_anchor',
          derivedFromQuestionId: null,
          targetNodeId: 'u-zhuzi',
          unitId: 'u1',
          cardId: 'card-u1',
          palaceId: 10,
          trapNote: '先背关键词',
          promptStrategy: 'anchor_breakdown',
          savedQuestionId: null,
          coveredNodes: ['循序渐进', '熟读精思'],
          isPreview: true,
        },
      }],
      states: { '-50': { resolved: true, correct: true } },
      activeIndex: 0,
      selectedUnitIds: ['u1'],
      unitNodes: { u1: extracted.points },
      coveredByUnit: { u1: ['循序渐进', '熟读精思'] },
      returnAnchorQuestionId: 101,
    }

    const cov = computeUnitPreviewCoverage('u1', previewSession)
    expect(cov.totalNodes).toBe(4)
    expect(cov.coveredNodes).toBe(2)
    expect(cov.percent).toBe(50)
    expect(cov.uncoveredList).toEqual(['虚心涵泳', '切己体察'])

    const followUpPrompt = buildChapterPreviewPrompt({
      palaceTitle: '宋代教育',
      units: [{
        unitId: 'u1',
        unitTitle: '朱子读书法',
        palaceId: 10,
        palaceTitle: '宋代教育',
        outline: extracted.outline,
        allPoints: extracted.points,
        coveredPoints: ['循序渐进', '熟读精思'],
        uncoveredPoints: cov.uncoveredList,
      }],
      focusUncoveredOnly: true,
    })
    expect(followUpPrompt).toContain('已覆盖（请勿重复）：循序渐进、熟读精思')
    expect(followUpPrompt).toContain('本批必须补齐的未覆盖知识点（2 项）：虚心涵泳、切己体察')
  })

  it('switches among preview, main, and remediation stages in QuizStageFlowRail', () => {
    const onSelect = vi.fn()
    render(
      <QuizStageFlowRail
        activeTrack="main"
        onSelectTrack={onSelect}
        previewAnswered={2}
        previewTotal={6}
        mainAnswered={5}
        mainTotal={10}
        weakCount={3}
      />,
    )

    fireEvent.click(screen.getByTestId('desktop-preview-toggle'))
    expect(onSelect).toHaveBeenCalledWith('preview')
    fireEvent.click(screen.getByTestId('desktop-remediation-toggle'))
    expect(onSelect).toHaveBeenCalledWith('remediation')
  })

  it('keeps preview palaceId and unitId on virtual quiz-palace units instead of falling back to main-track palace', () => {
    const unrelatedCards = [mkCard('u-minguo', 10, '第一节 民国初年的教育改革', ['n10'])]
    const res = parseExternalAiRemediationJson(JSON.stringify({
      q: [{
        u: '皮亚杰晚期发展',
        cov: ['具体运算阶段', '形式运算阶段'],
        tier: 'L1',
        type: 'single_choice',
        stem: '下列属于形式运算阶段特征的是？',
        options: ['假设演绎推理', '泛灵论'],
        answer: 'A',
      }],
    }), {
      roundNumber: 1,
      promptStrategy: 'anchor_breakdown',
      cards: unrelatedCards,
      knownUnits: [
        { unitId: 'u-minguo', palaceId: 10, title: '第一节 民国初年的教育改革', palaceTitle: '第一节 民国初年的教育改革' },
        { unitId: 'quiz-palace:42', palaceId: 42, title: '第二节 认知发展理论与教育', palaceTitle: '第二节 认知发展理论与教育' },
      ],
      allowedUnitIds: ['quiz-palace:42'],
      bindingData: null,
      mainQuestions: [],
      fallbackPalaceId: 10,
      fallbackUnitId: 'quiz-palace:42',
      isPreview: true,
    })

    expect(res.errors).toEqual([])
    expect(res.items).toHaveLength(1)
    expect(res.items[0]?.palace_id).toBe(42)
    expect(res.items[0]?.remediationMeta.palaceId).toBe(42)
    expect(res.items[0]?.remediationMeta.unitId).toBe('quiz-palace:42')
  })

  it('prefers allowedUnitIds over earlier unrelated cards when unit hint is ambiguous', () => {
    const mixedCards = [
      mkCard('u-minguo', 10, '第一节 民国初年的教育改革', ['n10']),
      mkCard('u-piaget', 42, '第二节 认知发展理论与教育', ['n42']),
    ]
    const res = parseExternalAiRemediationJson(JSON.stringify({
      q: [{
        u: '教育',
        tier: 'L1',
        type: 'true_false',
        stem: '皮亚杰认为具体运算阶段儿童已具备守恒概念。',
        answer: true,
      }],
    }), {
      roundNumber: 1,
      promptStrategy: 'anchor_breakdown',
      cards: mixedCards,
      allowedUnitIds: ['u-piaget'],
      bindingData: null,
      mainQuestions: [],
      fallbackPalaceId: 10,
      fallbackUnitId: 'u-piaget',
      isPreview: true,
    })

    expect(res.errors).toEqual([])
    expect(res.items[0]?.palace_id).toBe(42)
    expect(res.items[0]?.remediationMeta.palaceId).toBe(42)
    expect(res.items[0]?.remediationMeta.unitId).toBe('u-piaget')
  })
})
