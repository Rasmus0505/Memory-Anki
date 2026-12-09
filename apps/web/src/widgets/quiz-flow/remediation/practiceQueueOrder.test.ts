import { describe, expect, it } from 'vitest'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import type { RemediationQuestion } from './remediationModel'
import { appendNewQuestionIds, resolvePinnedCursor, sortBatchQuestionIds } from './practiceQueueOrder'

function item(id: number, level: number, rootId: number): RemediationQuestion {
  return {
    question: { id, stem: `题 ${id}` } as PalaceQuizQuestion,
    level,
    rootId,
    parentId: rootId,
    unitId: 'u1',
    palaceId: 1,
    jobId: null,
    createdAt: '',
  }
}

describe('practiceQueueOrder', () => {
  it('后台新到达更靠前错题根或更低级别的题时，只追加到队尾不打乱已有顺序', () => {
    const rootOrder = new Map<number, number>([[101, 0], [102, 1], [103, 2]])
    const initialQuestions = {
      '-1': item(-1, 1, 102),
      '-2': item(-2, 2, 103),
    }
    const pinned0 = sortBatchQuestionIds(initialQuestions, rootOrder)
    expect(pinned0).toEqual([-1, -2])

    // 第一波后台到达：root 101 的 R1（按初始排序规则本会排到 -1、-2 之前）
    const wave1Questions = {
      ...initialQuestions,
      '-3': item(-3, 1, 101),
      '-4': item(-4, 1, 101),
    }
    const wave1 = appendNewQuestionIds(pinned0, sortBatchQuestionIds(wave1Questions, rootOrder))
    expect(wave1.order).toEqual([-1, -2, -3, -4])
    expect(wave1.appended).toEqual([-3, -4])

    // 第二波后台到达：root 101 更小的题号 / 同批另一道题，也不打乱第一波顺序
    const wave2Questions = {
      ...wave1Questions,
      '-5': item(-5, 1, 102),
    }
    const wave2 = appendNewQuestionIds(wave1.order, sortBatchQuestionIds(wave2Questions, rootOrder))
    expect(wave2.order).toEqual([-1, -2, -3, -4, -5])
    expect(wave2.appended).toEqual([-5])
  })

  it('按题号钉住当前位置：前面的题被移除时仍停在当前题，当前题被移除时平滑落到邻题', () => {
    expect(resolvePinnedCursor([-2, -3, -4], -3, 2)).toBe(1)
    expect(resolvePinnedCursor([-1, -3], -2, 1)).toBe(1)
    expect(resolvePinnedCursor([-1], -2, 1)).toBe(0)
    expect(resolvePinnedCursor([], -2, 1)).toBe(0)
  })
})
