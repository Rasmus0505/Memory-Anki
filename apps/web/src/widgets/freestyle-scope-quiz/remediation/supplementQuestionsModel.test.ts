import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { FreestyleCard, PalaceQuizQuestion } from '@/shared/api/contracts'
import {
  buildSupplementPackJobs,
  buildSupplementPalacePrompt,
  DEFAULT_SUPPLEMENT_CONFIG,
  parseSupplementQuestionsJson,
  toSupplementQuestionDraft,
} from './supplementQuestionsModel'
import type { PalaceLiveSnapshot, UnitLiveSnapshot } from './unitStatusModel'

const { getEditor, getQuestions } = vi.hoisted(() => ({
  getEditor: vi.fn(),
  getQuestions: vi.fn(),
}))

vi.mock('@/modules/content/public', () => ({ getPalaceEditorApi: getEditor }))
vi.mock('@/modules/quiz/domain/quiz-entity/api', () => ({ getPalaceQuizQuestionsApi: getQuestions }))

function makeUnit(palaceId: number): UnitLiveSnapshot {
  return {
    unitId: `u-${palaceId}`, cardId: `card-${palaceId}`, palaceId,
    palaceTitle: `宫殿${palaceId}`, title: '共同单元', hasQuestions: false,
    mainTotal: 0, mainAnswered: 0, mainWrong: 0, questionIds: [], wrongQuestionIds: [],
    remediationRound: 0, remediationTotal: 0, remediationAnswered: 0, remediationWrong: 0,
    phase: 'no_questions', disposition: null, effectiveRating: null, syncedRating: null,
    syncedSource: null, ackedSchedule: null, canUndoSync: false, syncError: null,
    needsSync: false, syncState: 'unsynced', finalizedBy: null, finalizedRound: null,
  }
}

function makePalace(palaceId: number): PalaceLiveSnapshot {
  return {
    palaceId, title: `宫殿${palaceId}`, units: [makeUnit(palaceId)], totalUnitCount: 1,
    finalizedCount: 0, rememberedCount: 0, remediatedCount: 0, noQuestionCount: 1,
    syncedPassedCount: 0, syncedCount: 0, unsyncedReadyCount: 0, weakCount: 0,
    cleared: false, scheduleCleared: false,
  }
}

function makeCard(palaceId: number): Extract<FreestyleCard, { type: 'mindmap_branch' }> {
  return {
    id: `card-${palaceId}`, type: 'mindmap_branch', content_type: 'mindmap_branch',
    palace_id: palaceId, palace_title: `宫殿${palaceId}`, unit_id: `u-${palaceId}`,
    unit_revision: 1, anchor_uid: `node-${palaceId}`, node_uids: [`node-${palaceId}`],
    node_count: 1, context_path: [{ uid: `node-${palaceId}`, text: '共同单元' }],
  }
}

function makeQuestion(id: number): PalaceQuizQuestion {
  return {
    id, palace_id: 10, question_type: 'multiple_choice', stem: `已有题干-${id}`,
    options: [{ id: 'A', text: '甲' }, { id: 'B', text: '乙' }],
    answer_payload: { correct_option_id: 'A' }, analysis: '解析', sort_order: id,
    correct_count: 0, incorrect_count: 0, attempt_count: 0, created_at: null, updated_at: null,
    source_meta: {
      source_kind: 'manual', page_numbers: null, image_names: null, extra_prompt: '',
      ai_call_log_id: null, generated_at: '2026-11-30T00:00:00Z', generation_mode: 'manual',
    },
  }
}

const makeRawQuestion = (p: number, stem = `新题-${p}`) => ({
  p, u: '共同单元', tier: 'L2', type: 'single_choice', stem,
  options: ['甲', '乙', '丙', '丁'], answer: 'A', exp: '依据导图考查易混边界',
})

function buildJobs(ids: number[], fixedTotalCount = 5) {
  return buildSupplementPackJobs({
    selectedPalaces: ids.map(makePalace), cards: ids.map(makeCard), bindingData: null,
    config: { ...DEFAULT_SUPPLEMENT_CONFIG, countMode: 'fixed_total', fixedTotalCount },
  })
}

describe('supplementQuestionsModel boundaries', () => {
  beforeEach(() => {
    getEditor.mockReset().mockImplementation(async (id: number) => ({
      palace: { id, title: `宫殿${id}` },
      editor_doc: { root: { data: { uid: `root-${id}`, text: `宫殿${id}` }, children: [] } },
    }))
    getQuestions.mockReset().mockResolvedValue({ items: [] })
  })

  it('splits a fixed total of five between two palaces as three plus two', async () => {
    const { jobs, combinedPrompt } = await buildJobs([10, 20])
    expect(jobs.map((job) => job.palaceId)).toEqual([10, 20])
    expect(jobs[0].prompt).toContain('恰好 3 道')
    expect(jobs[1].prompt).toContain('恰好 2 道')
    expect(combinedPrompt).toBe(jobs.map((job) => job.prompt).join('\n\n========\n\n'))
  })

  it('creates only two one-question jobs when three palaces share two questions', async () => {
    const { jobs } = await buildJobs([10, 20, 30], 2)
    expect(jobs.map((job) => job.palaceId)).toEqual([10, 20])
    expect(jobs.map((job) => Number(job.prompt.match(/恰好 (\d+) 道/)?.[1])))
      .toEqual([1, 1])
  })

  it('keeps original entry indices and binds duplicate unit titles inside the stated palace', () => {
    const ids = [10, 20]
    const parsed = parseSupplementQuestionsJson(JSON.stringify({ q: [
      null,
      { ...makeRawQuestion(10), stem: '' },
      makeRawQuestion(20),
      makeRawQuestion(10),
    ] }), {
      selectedPalaces: ids.map(makePalace), cards: ids.map(makeCard), fallbackPalaceId: 10,
      bindingData: { bindings: [], roots: { 10: 'root-10', 20: 'root-20' }, members: {
        'u-10': ['node-10'], 'u-20': ['node-20'],
      } },
    })
    expect(parsed.rawArrayCount).toBe(4)
    expect(parsed.errors.map((error) => error.index)).toEqual([1, 2])
    expect(parsed.items.map((item) => ({
      palaceId: item.palace_id, unitId: item.remediationMeta.unitId,
      cardId: item.remediationMeta.cardId, nodeId: item.remediationMeta.targetNodeId,
    }))).toEqual([
      { palaceId: 20, unitId: 'u-20', cardId: 'card-20', nodeId: 'node-20' },
      { palaceId: 10, unitId: 'u-10', cardId: 'card-10', nodeId: 'node-10' },
    ])
  })

  it('rejects an explicit unselected palace rather than falling back to a selected palace', () => {
    const parsed = parseSupplementQuestionsJson(JSON.stringify({ q: [makeRawQuestion(30)] }), {
      selectedPalaces: [makePalace(10)], cards: [makeCard(10), makeCard(30)],
      bindingData: null, fallbackPalaceId: 10,
    })
    expect(parsed.items).toEqual([])
    expect(parsed.errors).toEqual([{ index: 1, message: '第 1 题不属于所选宫殿' }])
  })

  it('marks saved drafts as formal supplements rather than temporary remediation questions', () => {
    const parsed = parseSupplementQuestionsJson(JSON.stringify({ q: [{
      ...makeRawQuestion(10), trap: '区分相似人物',
    }] }), {
      selectedPalaces: [makePalace(10)], cards: [makeCard(10)], bindingData: null,
    })
    expect(parsed.items).toHaveLength(1)
    const draft = toSupplementQuestionDraft(parsed.items[0])
    expect(draft.source_meta.source_kind).toBe('external_ai_supplement')
    expect(draft.source_meta.generation_mode).toBe('palace_supplement')
    expect(draft.source_meta.remediation_tier).toBe('L2_discriminate')
    expect(draft.source_meta.trap_note).toBe('区分相似人物')
    expect(draft.stem).toBe(parsed.items[0].stem)
    expect(draft.answer_payload).toEqual(parsed.items[0].answer_payload)
  })

  it.each(['editor', 'questions'] as const)('rejects when the %s API fails instead of fabricating empty material', async (source) => {
    const failure = new Error(`${source} unavailable`)
    if (source === 'editor') getEditor.mockRejectedValueOnce(failure)
    else getQuestions.mockRejectedValueOnce(failure)
    await expect(buildJobs([10])).rejects.toBe(failure)
  })

  it('includes all existing questions beyond forty in the prompt', () => {
    const prompt = buildSupplementPalacePrompt({
      material: {
        palaceId: 10, palaceTitle: '宫殿10', units: [],
        existingQuestions: Array.from({ length: 45 }, (_, index) => makeQuestion(index + 1)),
      },
      config: DEFAULT_SUPPLEMENT_CONFIG,
    })
    expect(prompt).toContain('共 45 道')
    for (let id = 1; id <= 45; id += 1) expect(prompt).toContain(`已有题干-${id}`)
    expect(prompt).toContain('45. [multiple_choice] 已有题干-45')
  })

  it('loads the full palace outline including nodes outside the current round unit', async () => {
    getEditor.mockResolvedValueOnce({
      palace: { id: 10, title: '完整宫殿' },
      editor_doc: { root: {
        data: { uid: 'root-10', text: '完整宫殿' },
        children: [
          { data: { uid: 'node-10', text: '本轮知识点' } },
          { data: { uid: 'outside-round', text: '未进本轮的遗漏知识点', note: '仍需用于查漏补缺' } },
        ],
      } },
    })
    const { jobs } = await buildJobs([10])
    expect(getEditor).toHaveBeenCalledWith(10)
    expect(getQuestions).toHaveBeenCalledWith(10)
    expect(jobs[0].prompt).toContain('本轮知识点')
    expect(jobs[0].prompt).toContain('未进本轮的遗漏知识点')
    expect(jobs[0].prompt).toContain('仍需用于查漏补缺')
  })
})
