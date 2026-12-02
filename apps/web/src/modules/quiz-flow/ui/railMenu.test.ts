import { describe, expect, it, vi } from 'vitest'
import type { QuizFlowPalace, QuizFlowUnit } from '../model/types'
import { EMPTY_TALLY } from './railProgress'
import { railMenuEntries, type RailMenuActions, type RailTarget } from './railMenu'

const unit: QuizFlowUnit = {
  unit_id: 'u1', palace_id: 7, anchor_uid: 'anchor', node_uids: ['n1'], title: '哲学',
  question_ids: [1, 2], answered: 2, wrong: 1, rating: null, ready: false, synced_rating: null,
}
const palace: QuizFlowPalace = {
  palace_id: 7, title: '外国教育史', order: 0, question_ids: [1, 2, 3], answered: 2, wrong: 1,
  units: [unit, { ...unit, unit_id: 'u2', title: '新传统主义' }], sprint: false, skipped: false,
}

function actions(): RailMenuActions {
  return {
    onFocusQuestions: vi.fn(), onOpenPalace: vi.fn(), onEditPalace: vi.fn(), onOnlyBatch: vi.fn(),
    onToggleBatch: vi.fn(), onRedoWrong: vi.fn(), onMastered: vi.fn(), onDefer: vi.fn(),
    onSkipPalaces: vi.fn(), onCopyQuestions: vi.fn(), onCopyOutline: vi.fn(),
    onSettleScope: vi.fn(), onUnsettle: vi.fn(),
  }
}

const ids = (target: RailTarget, a = actions()) => railMenuEntries(target, a).flatMap((e) => (e.type === 'item' ? [e.id] : []))

describe('railMenuEntries', () => {
  it('单元：能定位查看宫殿、标掌握、留后补、重做错题', () => {
    const a = actions()
    const target: RailTarget = {
      kind: 'unit', title: '哲学', keys: ['u:u1'], questionIds: [1, 2], palaces: [], palace, unit,
      tally: { ...EMPTY_TALLY, total: 2, answered: 2, wrong: 1, done: true }, check: 'off',
    }
    expect(ids(target, a)).toEqual(['focus', 'view', 'edit', 'only', 'check', 'redo', 'mastered', 'defer', 'settle', 'copy-q', 'copy-outline'])
    const view = railMenuEntries(target, a).find((e) => e.type === 'item' && e.id === 'view')
    if (view?.type === 'item') view.run()
    expect(a.onOpenPalace).toHaveBeenCalledWith(7, ['anchor', 'n1'])
  })

  it('章节：没有查看宫殿，有整章跳过；没错题就不给重做', () => {
    const target: RailTarget = {
      kind: 'chapter', title: '第二节', keys: ['u:u1'], questionIds: [1], palaces: [palace],
      tally: { ...EMPTY_TALLY, total: 1 }, check: 'on', batchSize: 3,
    }
    expect(ids(target)).toEqual(['focus', 'only', 'uncheck', 'skip', 'settle', 'settle-batch', 'copy-q'])
  })

  it('全部跳过的宫殿给「恢复出题」', () => {
    const skipped = { ...palace, skipped: true }
    const a = actions()
    const target: RailTarget = {
      kind: 'palace', title: '外国教育史', keys: ['u:u1', 'u:u2'], questionIds: [1, 2, 3], palaces: [skipped], palace: skipped,
      tally: EMPTY_TALLY, check: 'off',
    }
    const skip = railMenuEntries(target, a).find((e) => e.type === 'item' && e.id === 'skip')
    expect(skip?.type === 'item' && skip.label).toBe('恢复出题')
    if (skip?.type === 'item') skip.run()
    expect(a.onSkipPalaces).toHaveBeenCalledWith([skipped], false, '外国教育史')
  })
  it('已结算的行给「撤销结算」', () => {
    const a = actions()
    const target: RailTarget = {
      kind: 'chapter', title: '第一节', keys: ['u:u1'], questionIds: [1], palaces: [palace],
      tally: EMPTY_TALLY, check: 'off', settled: true,
    }
    expect(ids(target, a)).toContain('unsettle')
    expect(ids(target, a)).not.toContain('settle')
  })
})
