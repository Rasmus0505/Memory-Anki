import { describe, expect, it } from 'vitest'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import {
  buildChains,
  chainSummary,
  emptyRemediationDoc,
  interludesAfter,
  lineageOf,
  planInsertions,
  planImport,
  planJobs,
  rearrangeInsertions,
  removeLatestLevel,
  restoreRemoval,
  unitsFullyCleared,
  type JobLike,
  type RemediationDoc,
} from './remediationModel'

function addQuestion(doc: RemediationDoc, id: number, level: number, rootId: number, parentId = rootId) {
  doc.questions[id] = {
    question: { id } as PalaceQuizQuestion,
    level, rootId, parentId, unitId: 'u1', palaceId: 7, jobId: null, createdAt: '',
  }
}

const wrong = [{ id: 100, unitId: 'u1', palaceId: 7 }, { id: 200, unitId: 'u2', palaceId: 7 }]

describe('remediation chains', () => {
  it('walks a chain from needing R1 to cleared', () => {
    const doc = emptyRemediationDoc()
    expect(buildChains(doc, wrong, [])[0].status).toBe('needs_generation')

    const running: JobLike[] = [{ job_id: 'j', status: 'running', level: 1, source_question_ids: [100], imported_at: null }]
    expect(buildChains(doc, wrong, running)[0].status).toBe('generating')

    addQuestion(doc, -1, 1, 100)
    addQuestion(doc, -2, 1, 100)
    const answering = buildChains(doc, wrong, [])[0]
    expect(answering.status).toBe('answering')
    expect(answering.pendingIds).toEqual([-1, -2])

    doc.states[-1] = { resolved: true, correct: true }
    doc.states[-2] = { resolved: true, correct: false }
    const next = buildChains(doc, wrong, [])[0]
    expect(next.status).toBe('needs_next')
    expect(next.nextLevel).toBe(2)
    expect(next.nextSourceIds).toEqual([-2])

    expect(lineageOf(doc, -2, 100)).toEqual({ rootId: 100, parentId: -2, level: 2 })
    addQuestion(doc, -3, 2, 100, -2)
    doc.states[-3] = { resolved: true, correct: true }
    expect(buildChains(doc, wrong, [])[0].status).toBe('cleared')
  })

  it('marks a failed job so the user can retry, and stops at R5', () => {
    const doc = emptyRemediationDoc()
    const failed: JobLike[] = [{ job_id: 'j', status: 'failed', level: 1, source_question_ids: [200], imported_at: null }]
    expect(buildChains(doc, wrong, failed)[1].status).toBe('failed')
    for (let level = 1; level <= 5; level += 1) {
      addQuestion(doc, -level, level, 100)
      doc.states[-level] = { resolved: true, correct: false }
    }
    expect(buildChains(doc, wrong, [])[0].status).toBe('maxed')
  })

  it('groups jobs per palace and level, and respects dispositions', () => {
    const doc = emptyRemediationDoc()
    const jobs = planJobs(buildChains(doc, wrong, []))
    expect(jobs).toEqual([{ level: 1, palaceId: 7, unitIds: ['u1', 'u2'], sourceIds: [100, 200], rootIds: [100, 200] }])
    doc.chains[200] = { disposition: 'let_go', at: '' }
    const chains = buildChains(doc, wrong, [])
    expect(chains[1].status).toBe('let_go')
    expect(chainSummary(chains).parked).toBe(1)
  })

  it('reports units whose every chain is cleared', () => {
    const doc = emptyRemediationDoc()
    addQuestion(doc, -1, 1, 100)
    doc.states[-1] = { resolved: true, correct: true }
    expect(unitsFullyCleared(buildChains(doc, wrong, []))).toEqual(['u1'])
  })

  it('spreads inserted questions over upcoming main questions without going backwards', () => {
    const doc = emptyRemediationDoc()
    const placed = planInsertions([-1, -2, -3], [11, 12, 13, 14, 15, 16, 17, 18], 3)
    const anchors = [-1, -2, -3].map((id) => placed[id])
    expect(anchors.every((anchor) => [11, 12, 13, 14, 15, 16, 17, 18].includes(anchor))).toBe(true)
    expect([...anchors].sort((a, b) => a - b)).toEqual(anchors)
    addQuestion(doc, -1, 1, 100)
    doc.insertions = placed
    expect(interludesAfter(doc, placed[-1])).toEqual([-1])
  })
})

describe('remediation batches and carry-over', () => {
  const roots = Array.from({ length: 10 }, (_, i) => ({ id: 100 + i, unitId: `u${i}`, palaceId: 7 }))

  it('works through 30% batches without a separate "end" step', async () => {
    const { currentBatch } = await import('./remediationModel')
    const doc = { ...emptyRemediationDoc(), batch_mode: 'percent' as const, batch_value: 30 }
    let batch = currentBatch(doc, buildChains(doc, roots, []))
    expect(batch.canAdvance).toBe(true)
    expect(batch.nextRoots).toEqual([100, 101, 102])
    expect(batch.total).toBe(4)
    doc.batch_roots = batch.nextRoots
    batch = currentBatch(doc, buildChains(doc, roots, []))
    expect(batch.done).toBe(false)
    expect(batch.chains.map((c) => c.rootId)).toEqual([100, 101, 102])
    expect(batch.remainingAfter).toBe(7)
    for (const root of [100, 101, 102]) {
      addQuestion(doc, -root, 1, root)
      doc.states[-root] = { resolved: true, correct: true }
    }
    batch = currentBatch(doc, buildChains(doc, roots, []))
    expect(batch.done).toBe(true)
    expect(batch.nextRoots).toEqual([103, 104, 105])
  })

  it('进度共享：做完第 1 批后改分批、切「全部一起」再切回来，已经补过的错题不会被重新排进第 1 批', async () => {
    const { currentBatch } = await import('./remediationModel')
    const doc = { ...emptyRemediationDoc(), batch_mode: 'count' as const, batch_value: 5 }
    let batch = currentBatch(doc, buildChains(doc, roots, []))
    doc.batch_roots = batch.nextRoots
    doc.batch_number = batch.nextNumber
    expect(doc.batch_number).toBe(1)
    // 第 1 批的 5 道用外部 AI 补完、全部做对
    for (const root of [100, 101, 102, 103, 104]) {
      addQuestion(doc, -root, 1, root)
      doc.states[-root] = { resolved: true, correct: true }
    }
    // 改成每批 3 道（以前会把 batch_roots 清空、编号回到 1）
    doc.batch_value = 3
    batch = currentBatch(doc, buildChains(doc, roots, []))
    expect(batch.done).toBe(true)
    expect(batch.nextRoots).toEqual([105, 106, 107])
    expect(batch.nextNumber).toBe(2)
    expect(batch.total).toBe(3)
    // 切到「全部一起」：只剩没补过的 5 道
    const all = currentBatch({ ...doc, batch_mode: 'all' }, buildChains(doc, roots, []))
    expect(all.chains.map((c) => c.rootId)).toEqual([105, 106, 107, 108, 109])
    // 正在做的一批改大小：这批照做完
    doc.batch_roots = batch.nextRoots
    doc.batch_number = batch.nextNumber
    doc.batch_value = 10
    batch = currentBatch(doc, buildChains(doc, roots, []))
    expect(batch.done).toBe(false)
    expect(batch.number).toBe(2)
    expect(batch.chains.map((c) => c.rootId)).toEqual([105, 106, 107])
  })

  it('carries unfinished chains into the next round and drops finished ones', async () => {
    const { carryOver } = await import('./remediationModel')
    const doc = emptyRemediationDoc()
    addQuestion(doc, -1, 1, 100)
    doc.states[-1] = { resolved: true, correct: true }
    addQuestion(doc, -2, 1, 101)
    const two = roots.slice(0, 3)
    const carried = carryOver(doc, buildChains(doc, two, []), two)
    expect(carried?.carried_roots.map((r) => r.id)).toEqual([101, 102])
    expect(Object.keys(carried?.questions ?? {})).toEqual(['-2'])
  })

  it('错题全补完也照样把补漏设置带到下一轮（不再变回 AI 自动出题）', async () => {
    const { carryOver } = await import('./remediationModel')
    const doc = { ...emptyRemediationDoc(), mode: 'manual' as const, placement: 'block' as const, batch_mode: 'count' as const, batch_value: 7 }
    const carried = carryOver(doc, [], [])
    expect(carried).toMatchObject({ schema: 2, mode: 'manual', placement: 'block', batch_mode: 'count', batch_value: 7, carried_roots: [] })
  })
})

describe('补漏设置和全局偏好互转', () => {
  it('来回转换不丢信息', async () => {
    const { settingsFromPrefs, prefsPatchFromSettings } = await import('./remediationPrefs')
    const { DEFAULT_AI_REMEDIATION_PREFS } = await import('@/shared/preferences/aiRemediationPrefs')
    const settings = { mode: 'ai', trigger: 'inline', placement: 'insert', continuation: 'auto', batch_mode: 'percent', batch_value: 40 } as const
    const prefs = { ...DEFAULT_AI_REMEDIATION_PREFS, ...prefsPatchFromSettings(settings) }
    expect(settingsFromPrefs(prefs)).toEqual(settings)
    expect(settingsFromPrefs(DEFAULT_AI_REMEDIATION_PREFS).mode).toBe('manual')
  })
})

describe('withSettings', () => {
  it('切到 AI 自动出题时，手动模式下没出题的错题也交给 AI', async () => {
    const { withSettings } = await import('./remediationModel')
    const doc = { ...emptyRemediationDoc(), mode: 'manual' as const, preexisting_roots: [101, 102], manual_pack: { batch_number: 1, root_ids: [101], copied_at: 'x' } }
    const next = withSettings(doc, { mode: 'ai' })
    expect(next.mode).toBe('ai')
    expect(next.preexisting_roots).toEqual([])
    expect(next.manual_pack).toBeNull()
  })

  it('其他设置改动不动错题登记', async () => {
    const { withSettings } = await import('./remediationModel')
    const doc = { ...emptyRemediationDoc(), preexisting_roots: [101] }
    expect(withSettings(doc, { placement: 'block' }).preexisting_roots).toEqual([101])
  })
})

describe('switching where remediation questions go', () => {
  function docWithThree() {
    const doc = emptyRemediationDoc()
    addQuestion(doc, -1, 1, 100)
    addQuestion(doc, -2, 1, 100)
    addQuestion(doc, -3, 1, 200)
    doc.insertions = { '-1': 5, '-2': 6, '-3': 1 }
    doc.states[-1] = { resolved: true, correct: true }
    return doc
  }

  it('block pulls unanswered questions out of the main flow and keeps the answered ones on record', () => {
    const doc = docWithThree()
    const result = rearrangeInsertions(doc, 'block', [5, 6, 7], null, 1)
    expect(result.insertions).toEqual({ '-1': 5 })
    expect(result.moved).toBe(2)
    const blocked = { ...doc, placement: 'block' as const, insertions: result.insertions }
    expect(interludesAfter(blocked, 6)).toEqual([])
  })

  it('stored positions stay hidden while placement is block', () => {
    const doc = { ...docWithThree(), placement: 'block' as const }
    expect(interludesAfter(doc, 6)).toEqual([])
    expect(interludesAfter({ ...doc, placement: 'insert' }, 6)).toEqual([-2])
  })

  it('insert puts every unanswered question back ahead of you; valid positions are kept', () => {
    const doc = { ...docWithThree(), insertions: { '-1': 5, '-2': 6 } as Record<string, number>, placement: 'insert' as const }
    // 真题 1 已经做过、不在接下来的题里：-3 要重新穿插；-2 的位置 6 仍在前面，不动
    const result = rearrangeInsertions(doc, 'insert', [6, 7, 8], 5, 3)
    expect(result.insertions['-2']).toBe(6)
    expect([6, 7, 8]).toContain(result.insertions['-3'])
    expect(result.insertions['-1']).toBe(5)
    expect(result.moved).toBe(1)
  })

  it('round trip: block then insert brings the questions back', () => {
    const doc = docWithThree()
    const blocked = rearrangeInsertions(doc, 'block', [5, 6, 7], null, 1)
    const back = rearrangeInsertions({ ...doc, insertions: blocked.insertions }, 'insert', [5, 6, 7], null, 1)
    expect(Object.keys(back.insertions).sort()).toEqual(['-1', '-2', '-3'])
    expect(back.moved).toBe(2)
  })

  it('reports questions that cannot be placed when no main questions are left', () => {
    const doc = { ...docWithThree(), insertions: {} }
    const result = rearrangeInsertions(doc, 'insert', [], null, 1)
    expect(result.moved).toBe(0)
    expect(result.unplaced).toBe(2)
  })
})

describe('重来与导入', () => {
  function docWithLevels() {
    const doc = emptyRemediationDoc()
    addQuestion(doc, -1, 1, 100)
    addQuestion(doc, -2, 1, 100)
    doc.states[-1] = { resolved: true, correct: false }
    doc.states[-2] = { resolved: true, correct: true }
    addQuestion(doc, -3, 2, 100, -1)
    doc.states[-3] = { resolved: true, correct: true }
    doc.insertions[-3] = 5
    return doc
  }

  it('重来只去掉最新一级（含作答和插播位置），链退回待出这一级', () => {
    const doc = docWithLevels()
    const chains = buildChains(doc, wrong, [])
    expect(chains[0].status).toBe('cleared')
    const removal = removeLatestLevel(doc, chains, [100], true)
    expect(Object.keys(removal.removed.questions)).toEqual(['-3'])
    expect(removal.answered).toBe(1)
    expect(removal.doc.questions[-1]).toBeDefined()
    expect(removal.doc.insertions[-3]).toBeUndefined()
    expect(removal.doc.held_roots).toEqual([100])
    const after = buildChains(removal.doc, wrong, [])[0]
    expect(after.status).toBe('needs_next')
    expect(after.nextLevel).toBe(2)
    expect(after.nextSourceIds).toEqual([-1])

    const restored = restoreRemoval(removal.doc, removal)
    expect(restored.questions[-3]).toBeDefined()
    expect(restored.states[-3]).toEqual({ resolved: true, correct: true })
    expect(restored.insertions[-3]).toBe(5)
    expect(restored.held_roots).toEqual([])
  })

  it('导入计划：没题的出下一级；有题的针对最新一级（可替换）', () => {
    const doc = docWithLevels()
    const chains = buildChains(doc, wrong, [])
    const plan = planImport(doc, chains, wrong, [], [100, 200])
    expect(plan.replaceable.map((c) => c.rootId)).toEqual([100])
    const byRoot = Object.fromEntries(plan.chains.map((c) => [c.rootId, c]))
    expect(byRoot[100].nextLevel).toBe(2)
    expect(byRoot[100].nextSourceIds).toEqual([-1])
    expect(byRoot[200].nextLevel).toBe(1)
    expect(plan.sourceIds.sort()).toEqual([-1, 200])
  })

  it('先跳过 / 不补了的错题也能导入', () => {
    const doc = emptyRemediationDoc()
    doc.chains[200] = { disposition: 'let_go', at: '' }
    const chains = buildChains(doc, wrong, [])
    const plan = planImport(doc, chains, wrong, [], [200])
    expect(plan.chains.map((c) => c.rootId)).toEqual([200])
    expect(plan.jobs).toHaveLength(1)
  })
})
