import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { DEFAULT_FREESTYLE_FEED_CONFIG } from '@/modules/practice/domain/feedConfig'
import type { UnitPreviewCoverage } from './previewModel'
import type { RemediationQuestionItem } from './remediationJsonParser'
import type { UnitLiveSnapshot } from './unitStatusModel'
import { findNextPreviewUnit } from './previewNextSection'
import { PreviewWrapUpCard, summarizePreviewWrapUp } from './PreviewWrapUpCard'

const ensureMock = vi.fn()
vi.mock('@/modules/practice/ui/freestyle/api', () => ({
  ensureFreestyleOverlayQuizApi: (...args: unknown[]) => ensureMock(...args),
  setFreestyleOverlaySkippedPalacesApi: vi.fn(),
}))

const unit = (id: string, title = id) => ({ unitId: id, title, palaceId: 1 } as unknown as UnitLiveSnapshot)
const item = (id: number, unitId: string) => ({ id, remediationMeta: { unitId } } as unknown as RemediationQuestionItem)
const cov = (unitId: string, covered: number, total: number): [string, UnitPreviewCoverage] => [unitId, {
  unitId, totalNodes: total, coveredNodes: covered, uncoveredList: Array.from({ length: total - covered }, (_, i) => `n${i}`),
  percent: 0, questionCount: covered, answeredCount: 0, correctCount: 0,
} as UnitPreviewCoverage]

describe('预习下一节', () => {
  it('按章节顺序跳过已预习完的单元，找到下一个没预习完的', () => {
    const units = [unit('a'), unit('b'), unit('c'), unit('d')]
    const next = findNextPreviewUnit({
      units,
      selectedUnitIds: ['a'],
      previewItems: [item(1, 'a')],
      coverage: new Map([cov('a', 3, 3), cov('b', 4, 4), cov('c', 1, 5)]),
    })
    expect(next?.unitId).toBe('c')
  })

  it('已经是最后一节时不给「预习下一节」', () => {
    expect(findNextPreviewUnit({
      units: [unit('a'), unit('b')],
      selectedUnitIds: ['b'],
      previewItems: [],
      coverage: new Map(),
    })).toBeNull()
  })
})

describe('预习小结', () => {
  it('统计错题与覆盖，按钮各自回调，不自动跳走', () => {
    const items = [item(1, 'a'), item(2, 'a'), item(3, 'a')]
    const stats = summarizePreviewWrapUp(items, {
      1: { resolved: true, correct: true },
      2: { resolved: true, correct: false },
      3: { resolved: true, correct: true },
    }, ['a'], new Map([cov('a', 2, 5)]))
    expect(stats).toMatchObject({ total: 3, wrong: 1, coveredNodes: 2, totalNodes: 5, uncoveredNodes: 3 })
    const onEnterExam = vi.fn()
    const onNextSection = vi.fn()
    const onStay = vi.fn()
    render(
      <PreviewWrapUpCard
        title="第三节"
        stats={stats}
        returnToAnchor={false}
        nextSectionTitle="第四节"
        onEnterExam={onEnterExam}
        onRetryWrong={vi.fn()}
        onFillGaps={vi.fn()}
        onNextSection={onNextSection}
        onStay={onStay}
      />,
    )
    expect(screen.getByText('3 题 · 错 1 · 覆盖 2/5 点')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /预习下一节 · 第四节/ }))
    fireEvent.click(screen.getByRole('button', { name: '留在这里回看' }))
    expect(onNextSection).toHaveBeenCalledTimes(1)
    expect(onStay).toHaveBeenCalledTimes(1)
    expect(onEnterExam).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: '再练错题 1' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '补齐 3 点' })).toBeTruthy()
  })
})

describe('做题配置底部按钮', () => {
  it('没改动时是「继续做题」；改了范围后取消会按原设置把轮次确认回来再关闭', async () => {
    const { OverlayQuizSetupPanel } = await import('../OverlayQuizSetupPanel')
    ensureMock.mockResolvedValue({ round_id: 'r1', plan_version: 3, plan: { overlay_quiz: { kind_counts: { objective: 2, subjective: 0 } } } })
    const onClose = vi.fn()
    const onConfirm = vi.fn()
    const onRoundSync = vi.fn()
    const config = DEFAULT_FREESTYLE_FEED_CONFIG
    render(
      <OverlayQuizSetupPanel
        roundId="r1"
        planVersion={2}
        storedConfig={config}
        setupDone
        scopePalaces={null}
        palaceCount={1}
        onRoundSync={onRoundSync}
        onConfirm={onConfirm}
        onClose={onClose}
      />,
    )
    await waitFor(() => expect(screen.getByRole('button', { name: '继续做题' })).toBeTruthy())
    expect(screen.getByRole('button', { name: '取消' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: '恢复原设置' })).toBeNull()

    const other = config.streams.quiz.overlay_question_range === 'whole_palace' ? 0 : 1
    fireEvent.click(screen.getByRole('radiogroup', { name: '出题范围' }).querySelectorAll('button')[other])
    await waitFor(() => expect(screen.getByRole('button', { name: '保存并继续' })).toBeTruthy())
    expect(screen.getByRole('button', { name: '恢复原设置' })).toBeTruthy()

    ensureMock.mockClear()
    fireEvent.click(screen.getByRole('button', { name: '取消' }))
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
    expect(ensureMock).toHaveBeenCalledTimes(1)
    expect(ensureMock.mock.calls[0][1]).toMatchObject({ config })
    expect(onConfirm).not.toHaveBeenCalled()
  })
})
