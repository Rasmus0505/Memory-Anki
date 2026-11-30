import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import type { FreestyleCard, PalaceQuizQuestion } from '@/shared/api/contracts'
import { QuizPalaceLedgerRail } from './QuizPalaceLedgerRail'
import { QuizRoundPassDialog } from './QuizRoundPassDialog'
import { buildRoundEndImpact } from './roundEndImpact'
import {
  buildLiveTelemetry,
  resolveJumpQuestionIndex,
} from './unitStatusModel'

function mkCard(unitId: string, palaceId: number, palaceTitle: string, title: string, nodeUids: string[]): FreestyleCard {
  return {
    type: 'mindmap_branch',
    id: `card-${unitId}`,
    unit_id: unitId,
    palace_id: palaceId,
    palace_title: palaceTitle,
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

describe('three-level quiz telemetry & jump model', () => {
  const cards = [
    mkCard('u-pass', 10, '苏联教育', '俄罗斯联邦的教育', ['n1']),
    mkCard('u-weak', 10, '苏联教育', '苏联教育思想', ['n2']),
    mkCard('u-noq', 10, '苏联教育', '无题知识点', ['n3']),
    mkCard('u-flip', 20, '美国教育', '国防教育法', ['n4']),
  ]
  const questions = [
    mkQuestion(1, 10, 'Q1'),
    mkQuestion(2, 10, 'Q2-a'),
    mkQuestion(3, 10, 'Q2-b'),
    mkQuestion(4, 20, 'Q4'),
  ]
  const bindingData = {
    bindings: [
      { question_id: 1, palace_id: 10, node_uid: 'n1' },
      { question_id: 2, palace_id: 10, node_uid: 'n2' },
      { question_id: 3, palace_id: 10, node_uid: 'n2' },
      { question_id: 4, palace_id: 20, node_uid: 'n4' },
    ],
    roots: { 10: 'r10', 20: 'r20' },
    members: {
      'u-pass': ['n1'],
      'u-weak': ['n2'],
      'u-noq': ['n3'],
      'u-flip': ['n4'],
    },
  }

  it('keeps no-question units, recognizes flip-rated units, and fixes palace cleared count', () => {
    const telemetry = buildLiveTelemetry({
      questions,
      states: {
        1: { resolved: true, correct: true },
        2: { resolved: true, correct: false },
        3: { resolved: true, correct: true },
      },
      cards,
      bindingData,
      ratingSaveEntries: {
        'card-u-pass': {
          status: 'saved',
          rating: 3,
          ackedRating: 3,
          ackedOperationId: 'op-1',
          ackedSchedule: { intervalDays: 14, dueDate: '2026-12-14', scheduleChanged: true, intradayKind: null, retryAfterMinutes: null },
        },
        'card-u-weak': {
          status: 'saved',
          rating: 1,
          ackedRating: 1,
          ackedOperationId: 'op-2',
        },
      },
      roundEncounters: {
        'card-u-flip': { selectedRating: 3, status: 'closed' },
      },
    })

    expect(telemetry.units).toHaveLength(4)
    expect(telemetry.unitById.get('u-noq')?.phase).toBe('no_questions')
    expect(telemetry.unitById.get('u-flip')?.syncedSource).toBe('flip')
    expect(telemetry.unitById.get('u-flip')?.phase).toBe('final_passed')

    const soviet = telemetry.palaces.find((p) => p.palaceId === 10)!
    // 1 passed out of 3 (weak & no-question are NOT counted as cleared!)
    expect(soviet.finalizedCount).toBe(1)
    expect(soviet.syncedPassedCount).toBe(1)
    expect(soviet.totalUnitCount).toBe(3)
    expect(soviet.cleared).toBe(false)
    expect(soviet.scheduleCleared).toBe(false)

    const usa = telemetry.palaces.find((p) => p.palaceId === 20)!
    expect(usa.cleared).toBe(true)
    expect(usa.scheduleCleared).toBe(true)
    expect(telemetry.roundSummary.syncedPassedUnits).toBe(2)
    expect(telemetry.roundSummary.syncedWeakUnits).toBe(1)
    expect(telemetry.roundSummary.noQuestionUnits).toBe(1)
  })

  it('picks unanswered question first, then wrong question, then first question', () => {
    const unit = { questionIds: [2, 3] }
    expect(resolveJumpQuestionIndex(unit, questions, { 2: { resolved: true, correct: false } })).toBe(2)
    expect(
      resolveJumpQuestionIndex(unit, questions, {
        2: { resolved: true, correct: false },
        3: { resolved: true, correct: true },
      }),
    ).toBe(1)
    expect(
      resolveJumpQuestionIndex(unit, questions, {
        2: { resolved: true, correct: true },
        3: { resolved: true, correct: true },
      }),
    ).toBe(1)
  })
})

describe('QuizPalaceLedgerRail & QuizRoundPassDialog', () => {
  const cards = [
    mkCard('u-pass', 10, '苏联教育', '俄罗斯联邦的教育', ['n1']),
    mkCard('u-weak', 10, '苏联教育', '苏联教育思想', ['n2']),
    mkCard('u-noq', 10, '苏联教育', '无题知识点', ['n3']),
    mkCard('u-done', 20, '美国教育', '国防教育法', ['n4']),
  ]
  const questions = [
    mkQuestion(1, 10, 'Q1'),
    mkQuestion(2, 10, 'Q2'),
    mkQuestion(4, 20, 'Q4'),
  ]
  const bindingData = {
    bindings: [
      { question_id: 1, palace_id: 10, node_uid: 'n1' },
      { question_id: 2, palace_id: 10, node_uid: 'n2' },
      { question_id: 4, palace_id: 20, node_uid: 'n4' },
    ],
    roots: { 10: 'r10', 20: 'r20' },
    members: { 'u-pass': ['n1'], 'u-weak': ['n2'], 'u-noq': ['n3'], 'u-done': ['n4'] },
  }

  it('pins active palaces on top, auto-collapses fully cleared palaces, and supports click-to-jump and no-question actions', () => {
    const telemetry = buildLiveTelemetry({
      questions,
      states: {
        1: { resolved: true, correct: true },
        2: { resolved: true, correct: false },
        4: { resolved: true, correct: true },
      },
      cards,
      bindingData,
      ratingSaveEntries: {
        'card-u-pass': {
          status: 'saved',
          rating: 3,
          ackedRating: 3,
          ackedOperationId: 'op-1',
          ackedSchedule: { intervalDays: 14, dueDate: '2026-12-14', scheduleChanged: true, intradayKind: null, retryAfterMinutes: null },
        },
        'card-u-weak': { status: 'saved', rating: 1, ackedRating: 1, ackedOperationId: 'op-2' },
        'card-u-done': { status: 'saved', rating: 3, ackedRating: 3, ackedOperationId: 'op-4' },
      },
    })

    const onJump = vi.fn()
    const onPass = vi.fn()
    const onSkipNoQ = vi.fn()
    const onOpenEndRound = vi.fn()

    render(
      <QuizPalaceLedgerRail
        telemetry={telemetry}
        activeTrack="remediation"
        mainAnswered={3}
        hasSyncRatings
        autoSync
        onAutoSyncChange={vi.fn()}
        onOpenEndRound={onOpenEndRound}
        onOpenClearAi={vi.fn()}
        onJumpToUnit={onJump}
        onPassUnit={onPass}
        onSkipNoQuestionUnit={onSkipNoQ}
      />,
    )

    // Active palace visible & expanded; cleared palace collapsed under 「已全部通关」
    expect(screen.getByText('苏联教育')).toBeTruthy()
    expect(screen.getByText('记得 · 14天后')).toBeTruthy()
    expect(screen.getByText('忘记 · 已入排期')).toBeTruthy()
    expect(screen.getByText('无题')).toBeTruthy()
    expect(screen.queryByText('美国教育')).toBeNull()
    expect(screen.getByText('已全部通关')).toBeTruthy()

    // Expand cleared palaces group
    fireEvent.click(screen.getByRole('button', { name: /已全部通关/ }))
    expect(screen.getByText('美国教育 · 国防教育法')).toBeTruthy()

    // Click unit row -> jumps to question
    fireEvent.click(screen.getByRole('button', { name: /苏联教育思想/ }))
    expect(onJump).toHaveBeenCalledWith(expect.objectContaining({ unitId: 'u-weak' }))

    // No-question unit quick actions
    fireEvent.click(screen.getByRole('button', { name: '跳过本轮' }))
    expect(onSkipNoQ).toHaveBeenCalledWith(expect.objectContaining({ unitId: 'u-noq' }))

    // Always-visible end-round button in remediation track
    fireEvent.click(screen.getByRole('button', { name: '结束本轮' }))
    expect(onOpenEndRound).toHaveBeenCalledTimes(1)
  })

  it('shows impact list in QuizRoundPassDialog and supports both write-and-next and end-without-write', async () => {
    const telemetry = buildLiveTelemetry({
      questions,
      states: {
        1: { resolved: true, correct: true },
        2: { resolved: true, correct: false },
      },
      cards,
      bindingData,
      ratingSaveEntries: {
        'card-u-done': { status: 'saved', rating: 3, ackedRating: 3, ackedOperationId: 'op-4' },
      },
    })

    const impactDefault = buildRoundEndImpact(telemetry, { passWeakUnits: false })
    expect(impactDefault.writes.map((w) => [w.unit.unitId, w.rating])).toEqual([
      ['u-pass', 3],
      ['u-weak', 1],
    ])
    const impactOverride = buildRoundEndImpact(telemetry, { passWeakUnits: true })
    expect(impactOverride.writes.find((w) => w.unit.unitId === 'u-weak')?.rating).toBe(3)

    const onSyncRatings = vi.fn(async () => undefined)
    const onSettle = vi.fn()
    const onOpenChange = vi.fn()

    const { rerender } = render(
      <QuizRoundPassDialog
        open
        onOpenChange={onOpenChange}
        telemetry={telemetry}
        onSyncRatings={onSyncRatings}
        onSettleAndStartNextRound={onSettle}
      />,
    )

    // Option 1: end without modifying schedule
    fireEvent.click(screen.getByRole('button', { name: '不改排期，直接结束' }))
    await waitFor(() => expect(onSettle).toHaveBeenCalledTimes(1))
    expect(onSyncRatings).not.toHaveBeenCalled()

    // Option 2: switch weak units to 记得 and write all tested units
    rerender(
      <QuizRoundPassDialog
        open
        onOpenChange={onOpenChange}
        telemetry={telemetry}
        onSyncRatings={onSyncRatings}
        onSettleAndStartNextRound={onSettle}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: /薄弱改评「记得」过关/ }))
    fireEvent.click(screen.getByRole('button', { name: /写入「记得」\(2\) 并开下一轮/ }))
    await waitFor(() => expect(onSyncRatings).toHaveBeenCalledWith([
      { cardId: 'card-u-pass', rating: 3 },
      { cardId: 'card-u-weak', rating: 3 },
    ]))
    expect(onSettle).toHaveBeenCalledTimes(2)
  })

  function buildHierarchyTelemetry(states: Parameters<typeof buildLiveTelemetry>[0]['states']) {
    return buildLiveTelemetry({
      questions,
      states,
      cards: cards.map((card) => {
        if (card.type !== 'mindmap_branch') return card
        return {
          ...card,
          palace_context: {
            id: card.palace_id,
            title: card.palace_title,
            subject: { id: 1, name: '教育史', color: '#3b82f6' },
            primary_chapter: { id: 1, name: '教育制度', subject_id: 1 },
          },
        }
      }),
      bindingData,
    })
  }

  it('keeps one complete hierarchy across active and cleared palaces', () => {
    const telemetry = buildHierarchyTelemetry({ 4: { resolved: true, correct: true } })
    render(<QuizPalaceLedgerRail telemetry={telemetry} onOpenClearAi={vi.fn()} />)
    const subject = screen.getByLabelText('选择学科 教育史') as HTMLInputElement
    const chapter = screen.getByLabelText('选择章节 教育制度') as HTMLInputElement
    expect(screen.queryByLabelText('选择 美国教育')).toBeNull()
    fireEvent.click(subject)
    fireEvent.click(screen.getByRole('button', { name: /已全部通关/ }))
    expect(screen.getAllByText('教育史')).toHaveLength(1)
    expect(screen.getAllByText('教育制度')).toHaveLength(1)
    const cleared = screen.getByLabelText('选择 美国教育') as HTMLInputElement
    expect(cleared.checked).toBe(true)
    fireEvent.click(cleared)
    expect(subject.indeterminate).toBe(true)
    expect(chapter.indeterminate).toBe(true)
    fireEvent.click(chapter)
    expect(cleared.checked).toBe(true)
    fireEvent.click(chapter)
    expect(subject.checked).toBe(false)
    expect(subject.indeterminate).toBe(false)
    expect(cleared.checked).toBe(false)
  })

  it.each(['preview', 'remediation'] as const)('selects only eligible descendants in %s mode', (selectionMode) => {
    const telemetry = buildHierarchyTelemetry({
      1: { resolved: true, correct: true },
      2: { resolved: true, correct: false },
      4: { resolved: true, correct: false },
    })
    const onGroupSelect = vi.fn()
    const onJump = vi.fn()
    function ControlledRail() {
      const [selected, setSelected] = useState<Set<string>>(new Set())
      const toggle = (ids: readonly string[]) => setSelected((current) => {
        const allSelected = ids.every((id) => current.has(id))
        const next = new Set(current)
        ids.forEach((id) => { if (allSelected) next.delete(id); else next.add(id) })
        return next
      })
      return (
        <QuizPalaceLedgerRail
          telemetry={telemetry}
          selectionMode={selectionMode}
          selectedUnitIds={selected}
          onToggleUnitSelect={(id) => toggle([id])}
          onTogglePalaceSelect={(ids) => { onGroupSelect(ids); toggle(ids) }}
          onJumpToUnit={onJump}
          onOpenClearAi={vi.fn()}
        />
      )
    }
    render(<ControlledRail />)
    const subject = screen.getByLabelText('选择学科 教育史') as HTMLInputElement
    const chapter = screen.getByLabelText('选择章节 教育制度') as HTMLInputElement
    fireEvent.click(subject)
    expect(onGroupSelect).toHaveBeenCalledWith(selectionMode === 'preview'
      ? ['u-pass', 'u-weak', 'u-noq', 'u-done']
      : ['u-weak', 'u-done'])
    expect(subject.checked).toBe(true)
    expect(chapter.checked).toBe(true)
    if (selectionMode === 'remediation') {
      expect(screen.queryByLabelText('选择单元 俄罗斯联邦的教育')).toBeNull()
      expect(screen.queryByLabelText('选择单元 无题知识点')).toBeNull()
    } else {
      expect((screen.getByLabelText('选择单元 无题知识点') as HTMLInputElement).checked).toBe(true)
    }
    fireEvent.click(screen.getByRole('button', { name: /苏联教育思想/ }))
    expect(subject.indeterminate).toBe(true)
    expect(chapter.indeterminate).toBe(true)
    expect(onJump).not.toHaveBeenCalled()
    fireEvent.click(chapter)
    expect(subject.checked).toBe(true)
    fireEvent.click(subject)
    expect(subject.checked).toBe(false)
    expect(chapter.indeterminate).toBe(false)
  })

  it('disables selection and actions while locked and removes them from history', () => {
    const telemetry = buildHierarchyTelemetry({ 2: { resolved: true, correct: false } })
    const onJump = vi.fn()
    const onPass = vi.fn()
    const { rerender } = render(
      <QuizPalaceLedgerRail telemetry={telemetry} disabled onOpenClearAi={vi.fn()} onJumpToUnit={onJump} onPassUnit={onPass} />,
    )
    expect(screen.getAllByRole('checkbox').every((input) => (input as HTMLInputElement).disabled)).toBe(true)
    expect((screen.getByRole('button', { name: /苏联教育思想/ }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getAllByRole('button', { name: '标掌握' })[0] as HTMLButtonElement).disabled).toBe(true)
    expect(onJump).not.toHaveBeenCalled()
    expect(onPass).not.toHaveBeenCalled()
    rerender(<QuizPalaceLedgerRail telemetry={telemetry} isHistory onOpenClearAi={vi.fn()} onPassUnit={onPass} />)
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0)
    expect(screen.queryByRole('button', { name: '标掌握' })).toBeNull()
  })

  it('groups palaces by subject / chapter / palace and cascades parent-child multi-select', () => {
    const hierarchicalCards: FreestyleCard[] = [
      {
        ...mkCard('u-1', 101, '清末新政时期的教育', '癸卯学制', ['n1']),
        palace_context: {
          id: 101,
          title: '清末新政时期的教育',
          subject: { id: 1, name: '中国教育史', color: '#3b82f6' },
          primary_chapter: { id: 11, name: '第九章 近代教育体制的变革', subject_id: 1 },
        },
      },
      {
        ...mkCard('u-2', 102, '洋务运动时期的教育', '京师同文馆', ['n2']),
        palace_context: {
          id: 102,
          title: '洋务运动时期的教育',
          subject: { id: 1, name: '中国教育史', color: '#3b82f6' },
          primary_chapter: { id: 11, name: '第九章 近代教育体制的变革', subject_id: 1 },
        },
      },
      {
        ...mkCard('u-3', 103, '现代欧美教育思潮', '哲学', ['n3']),
        palace_context: {
          id: 103,
          title: '现代欧美教育思潮',
          subject: { id: 2, name: '外国教育史', color: '#10b981' },
          primary_chapter: { id: 21, name: '第十二章 现代欧美教育', subject_id: 2 },
        },
      },
      {
        ...mkCard('u-4', 103, '现代欧美教育思潮', '新传统主义', ['n4']),
        palace_context: {
          id: 103,
          title: '现代欧美教育思潮',
          subject: { id: 2, name: '外国教育史', color: '#10b981' },
          primary_chapter: { id: 21, name: '第十二章 现代欧美教育', subject_id: 2 },
        },
      },
    ]

    const telemetry = buildLiveTelemetry({
      questions: [
        mkQuestion(101, 101, 'Q1'),
        mkQuestion(102, 102, 'Q2'),
        mkQuestion(103, 103, 'Q3'),
        mkQuestion(104, 103, 'Q4'),
      ],
      states: {},
      cards: hierarchicalCards,
      bindingData: {
        bindings: [
          { question_id: 101, palace_id: 101, node_uid: 'n1' },
          { question_id: 102, palace_id: 102, node_uid: 'n2' },
          { question_id: 103, palace_id: 103, node_uid: 'n3' },
          { question_id: 104, palace_id: 103, node_uid: 'n4' },
        ],
        roots: { 101: 'r101', 102: 'r102', 103: 'r103' },
        members: { 'u-1': ['n1'], 'u-2': ['n2'], 'u-3': ['n3'], 'u-4': ['n4'] },
      },
    })

    const onJump = vi.fn()
    render(
      <QuizPalaceLedgerRail
        telemetry={telemetry}
        onOpenClearAi={vi.fn()}
        onJumpToUnit={onJump}
      />,
    )

    // Hierarchy headers are rendered
    expect(screen.getByText('中国教育史')).toBeTruthy()
    expect(screen.getByText('第九章 近代教育体制的变革')).toBeTruthy()
    expect(screen.getByText('外国教育史')).toBeTruthy()
    expect(screen.getByText('第十二章 现代欧美教育')).toBeTruthy()

    const subjectCb = screen.getByLabelText('选择学科 外国教育史') as HTMLInputElement
    const chapterCb = screen.getByLabelText('选择章节 第十二章 现代欧美教育') as HTMLInputElement
    const palaceCb = screen.getByLabelText('选择 现代欧美教育思潮') as HTMLInputElement
    const unit3Cb = screen.getByLabelText('选择单元 哲学') as HTMLInputElement
    const unit4Cb = screen.getByLabelText('选择单元 新传统主义') as HTMLInputElement

    // Checking subject selects all descendant chapter / palace / unit checkboxes
    fireEvent.click(subjectCb)
    expect(subjectCb.checked).toBe(true)
    expect(chapterCb.checked).toBe(true)
    expect(palaceCb.checked).toBe(true)
    expect(unit3Cb.checked).toBe(true)
    expect(unit4Cb.checked).toBe(true)

    // Unchecking one child unit sets parent checkboxes to indeterminate
    fireEvent.click(unit3Cb)
    expect(unit3Cb.checked).toBe(false)
    expect(unit4Cb.checked).toBe(true)
    expect(palaceCb.checked).toBe(false)
    expect(palaceCb.indeterminate).toBe(true)
    expect(chapterCb.checked).toBe(false)
    expect(chapterCb.indeterminate).toBe(true)
    expect(subjectCb.checked).toBe(false)
    expect(subjectCb.indeterminate).toBe(true)

    // A partial parent selects all; a fully selected parent clears every descendant.
    fireEvent.click(chapterCb)
    expect(unit3Cb.checked).toBe(true)
    expect(subjectCb.indeterminate).toBe(false)
    fireEvent.click(subjectCb)
    expect(unit3Cb.checked).toBe(false)
    expect(unit4Cb.checked).toBe(false)
    expect(chapterCb.indeterminate).toBe(false)
    expect(palaceCb.indeterminate).toBe(false)

    // Other branches are unaffected, and single-unit palaces have only one row.
    const singlePalaceCb = screen.getByLabelText('选择 清末新政时期的教育') as HTMLInputElement
    expect(singlePalaceCb.checked).toBe(false)
    expect(screen.getAllByText('清末新政时期的教育 · 癸卯学制')).toHaveLength(1)
    expect(screen.queryByLabelText('选择单元 癸卯学制')).toBeNull()
    fireEvent.click(singlePalaceCb)
    expect((screen.getByLabelText('选择学科 中国教育史') as HTMLInputElement).indeterminate).toBe(true)

    // Collapsing a branch does not discard its selections.
    fireEvent.click(screen.getByRole('button', { name: /中国教育史/ }))
    fireEvent.click(screen.getByRole('button', { name: /中国教育史/ }))
    expect((screen.getByLabelText('选择 清末新政时期的教育') as HTMLInputElement).checked).toBe(true)

    // Clicking unit text still jumps to question in normal mode
    fireEvent.click(screen.getByRole('button', { name: /哲学/ }))
    expect(onJump).toHaveBeenCalledWith(expect.objectContaining({ unitId: 'u-3' }))
  })

  it('shows batch scope bar and invokes clear callback in batch selection mode', () => {
    const cards = [
      mkCard('u-1', 10, '古希腊教育', '斯巴达', ['n1']),
      mkCard('u-2', 20, '先秦教育', '孔子', ['n2']),
    ]
    const questions = [
      mkQuestion(1, 10, 'Q1'),
      mkQuestion(2, 20, 'Q2'),
    ]
    const telemetry = buildLiveTelemetry({
      questions,
      states: {},
      cards,
      bindingData: {
        bindings: [
          { question_id: 1, palace_id: 10, node_uid: 'n1' },
          { question_id: 2, palace_id: 20, node_uid: 'n2' },
        ],
        roots: { 10: 'r10', 20: 'r20' },
        members: { 'u-1': ['n1'], 'u-2': ['n2'] },
      },
      remediationItems: [],
      remediationStates: {},
      strict: false,
      scopePalaces: {
        palaces: [
          { palace_id: 10, title: '古希腊教育', subject_id: 1, subject_name: '外国教育史', chapter_id: 11, chapter_name: '第一章', question_count: 1 },
          { palace_id: 20, title: '先秦教育', subject_id: 2, subject_name: '中国教育史', chapter_id: 21, chapter_name: '第一章', question_count: 1 },
        ],
        total_questions: 2,
      } as never,
    })

    const onTogglePalace = vi.fn()
    const onClear = vi.fn()
    render(
      <QuizPalaceLedgerRail
        telemetry={telemetry}
        onOpenClearAi={vi.fn()}
        selectionMode="batch"
        selectedUnitIds={new Set(['u-1'])}
        batchQuestionCount={1}
        onToggleUnitSelect={vi.fn()}
        onTogglePalaceSelect={onTogglePalace}
        onClearBatchSelection={onClear}
      />,
    )

    expect(screen.getByTestId('ledger-batch-scope-bar').textContent).toContain('本批 1 题')
    fireEvent.click(screen.getByLabelText('选择学科 中国教育史'))
    expect(onTogglePalace).toHaveBeenCalledWith(['u-2'])
    fireEvent.click(screen.getByRole('button', { name: '全部题目' }))
    expect(onClear).toHaveBeenCalledTimes(1)
  })
})
