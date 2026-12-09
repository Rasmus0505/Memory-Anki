import { describe, expect, it } from 'vitest'
import type { QuizFlowSession } from '@/modules/quiz-flow/public'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import { importGenerated } from './remediationAdapters'
import { buildChains, emptyRemediationDoc, planImport, removeLatestLevel } from './remediationModel'

const session = {
  map: { subjects: [], units: [], question_nodes: {}, roots: {} },
  question_palace_ids: { '100': 7 },
} as unknown as QuizFlowSession

const reply = (src: number, stems: string[]) => JSON.stringify(stems.map((stem) => ({
  src, tier: 'L1', type: 'sc', stem, options: ['甲', '乙', '丙', '丁'], answer: 'B', trap: '混淆', exp: '考点：乙。',
})))

describe('导入外部 AI 的回复', () => {
  it('替换：去掉最新一级后导入，新题挂回同一级，编号不和刚去掉的题撞', () => {
    const doc = emptyRemediationDoc()
    doc.questions[-1] = { question: { id: -1, stem: '旧 R1 题' } as PalaceQuizQuestion, level: 1, rootId: 100, parentId: 100, unitId: '', palaceId: 7, jobId: null, createdAt: '' }
    doc.states[-1] = { resolved: true, correct: false }
    doc.questions[-2] = { question: { id: -2, stem: '旧 R2 题' } as PalaceQuizQuestion, level: 2, rootId: 100, parentId: -1, unitId: '', palaceId: 7, jobId: null, createdAt: '' }
    const roots = [{ id: 100, unitId: 'palace:7', palaceId: 7 }]
    const chains = buildChains(doc, roots, [])
    const plan = planImport(doc, chains, roots, [], [100])
    expect(plan.sourceIds).toEqual([-1])
    const removal = removeLatestLevel(doc, chains, [100], false)
    const result = importGenerated(reply(-1, ['新 R2 题甲', '新 R2 题乙']), {
      session, doc: removal.doc, level: 2, jobId: null, sourceIds: plan.sourceIds, palaceId: 7, mainQuestions: [],
      reservedIds: Object.keys(doc.questions).map(Number),
    })
    expect(result.errors).toEqual([])
    expect(result.added.map((item) => item.level)).toEqual([2, 2])
    expect(result.added.every((item) => item.rootId === 100 && item.parentId === -1)).toBe(true)
    expect(result.added.some((item) => item.question.id === -2)).toBe(false)
  })

  it('补的不是这些错题的题会被拒收', () => {
    const roots = [{ id: 100, unitId: 'palace:7', palaceId: 7 }]
    const doc = emptyRemediationDoc()
    const plan = planImport(doc, buildChains(doc, roots, []), roots, [], [100])
    const result = importGenerated(reply(999, ['别处的题']), {
      session, doc, level: 1, jobId: null, sourceIds: plan.sourceIds, palaceId: 7,
      mainQuestions: [{ id: 100, stem: '原题', palace_id: 7 } as PalaceQuizQuestion, { id: 999, stem: '别的题', palace_id: 7 } as PalaceQuizQuestion],
    })
    expect(result.added).toHaveLength(0)
    expect(result.rejected).toBe(1)
  })

  it('同一个任务导入两次、AI 照抄原题或一次回复里重复出题，都不会多出重复的题', () => {
    const roots = [{ id: 100, unitId: 'palace:7', palaceId: 7 }]
    const doc = emptyRemediationDoc()
    const original = { id: 100, stem: '原题题干', options: [{ id: 'A', text: '甲' }, { id: 'B', text: '乙' }, { id: 'C', text: '丙' }, { id: 'D', text: '丁' }], answer_payload: { correct_option_id: 'B' } } as unknown as PalaceQuizQuestion
    const plan = planImport(doc, buildChains(doc, roots, []), roots, [], [100])
    const first = importGenerated(reply(100, ['新题一', '新题一', '原题题干']), {
      session, doc, level: 1, jobId: 'rj-1', sourceIds: plan.sourceIds, palaceId: 7, mainQuestions: [original],
    })
    expect(first.added.map((item) => item.question.stem)).toEqual(['新题一'])
    expect(first.duplicates).toBe(2)
    for (const item of first.added) doc.questions[item.question.id] = item
    const again = importGenerated(reply(100, ['新题一']), {
      session, doc, level: 1, jobId: 'rj-1', sourceIds: plan.sourceIds, palaceId: 7, mainQuestions: [original],
    })
    expect(again.added).toEqual([])
    expect(again.duplicates).toBe(1)
  })

  it('AI 多出题时严格按每题上限和单次总上限截断，并按错题轮询保底覆盖', () => {
    const doc = emptyRemediationDoc()
    const raw = JSON.stringify([
      { src: 100, tier: 'L1', type: 'sc', stem: '100-题1', options: ['甲', '乙', '丙', '丁'], answer: 'A', trap: '坑', exp: '析' },
      { src: 100, tier: 'L1', type: 'sc', stem: '100-题2', options: ['甲', '乙', '丙', '丁'], answer: 'B', trap: '坑', exp: '析' },
      { src: 100, tier: 'L1', type: 'sc', stem: '100-题3', options: ['甲', '乙', '丙', '丁'], answer: 'C', trap: '坑', exp: '析' },
      { src: 200, tier: 'L1', type: 'sc', stem: '200-题1', options: ['甲', '乙', '丙', '丁'], answer: 'A', trap: '坑', exp: '析' },
      { src: 200, tier: 'L1', type: 'sc', stem: '200-题2', options: ['甲', '乙', '丙', '丁'], answer: 'B', trap: '坑', exp: '析' },
    ])
    const result = importGenerated(raw, {
      session,
      doc,
      level: 1,
      jobId: 'rj-cap',
      sourceIds: [100, 200],
      palaceId: 7,
      mainQuestions: [],
      countLimit: { per_source: 2, total: 3 },
    })
    expect(result.added.map((item) => item.question.stem)).toEqual(['100-题1', '100-题2', '200-题1'])
    expect(result.trimmed).toBe(2)
  })
})
