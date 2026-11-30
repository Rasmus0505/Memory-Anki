import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_AI_REMEDIATION_PREFS,
  writeAiRemediationPrefs,
} from '@/shared/preferences/aiRemediationPrefs'
import { RemediationWorkbench } from './RemediationWorkbench'

vi.mock('@/modules/quiz/public', () => ({ QuizQuestionAnswerSurface: () => null, QuizQuestionIndexPager: () => null }))
vi.mock('./QuizAiCardChrome', () => ({ QuizAiCardFrame: () => null, QuizAiMetaHeader: () => null, QuizAiTrapNote: () => null }))
vi.mock('./QuizCausalReceiptStrip', () => ({ QuizCausalReceiptStrip: () => null }))

function props() {
  return {
    telemetry: { weakUnits: [{ unitId: 'unit', title: '知识点', palaceId: 1, effectiveRating: 1, mainWrong: 1, wrongQuestionIds: [7] }] },
    rounds: [], currentRound: null, activeRoundNumber: 1, activeIndex: 0,
    promptStrategy: 'adaptive_tiered', nextCopyRoundNumber: 1, priorRoundWrongs: [], exporting: false,
    collectingId: null, latestReceipt: null, fontScalePercent: 100, comboScopeKey: 'test',
    onSelectStrategy: vi.fn(), onCopyAttackPack: vi.fn(), onParseDraft: vi.fn(), onImportItems: vi.fn(),
    onSelectRound: vi.fn(), onSelectIndex: vi.fn(), onUpdateState: vi.fn(), onCollectItem: vi.fn(),
    onStartNextRound: vi.fn(), onGenerate: vi.fn(),
  } as unknown as React.ComponentProps<typeof RemediationWorkbench>
}

describe('automatic workbench controls', () => {
  beforeEach(() => {
    window.localStorage.clear()
    writeAiRemediationPrefs(DEFAULT_AI_REMEDIATION_PREFS)
  })

  it('retains manual mode and requires explicit generate and start', () => {
    const handlers = props()
    const { rerender } = render(<RemediationWorkbench {...handlers} automatic={{ phase: 'idle', completed: 0, total: 0, items: [], skipped: 0, error: null }} />)
    expect(screen.getByText('从剪贴板导入')).toBeTruthy()
    fireEvent.click(screen.getByText('AI 自动生成'))
    expect(screen.queryByText('从剪贴板导入')).toBeNull()
    expect(handlers.onGenerate).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('生成第 1 轮'))
    expect(handlers.onGenerate).toHaveBeenCalledWith(['unit'], 1)
    rerender(<RemediationWorkbench {...handlers} automatic={{ phase: 'ready', completed: 1, total: 1, items: [{ id: -1 }] as never, skipped: 0, error: null }} />)
    expect(handlers.onImportItems).not.toHaveBeenCalled()
    expect(screen.getByRole('status').textContent).toContain('宫殿 1/1')
    fireEvent.click(screen.getByText('开始补漏（1 题）'))
    expect(handlers.onImportItems).toHaveBeenCalledTimes(1)
  })

  it('shows active AI model link and routes to AI settings without local model controls', () => {
    const onOpenAiSettings = vi.fn()
    const handlers = props()
    render(
      <RemediationWorkbench
        {...handlers}
        automatic={{ phase: 'idle', completed: 0, total: 0, items: [], skipped: 0, error: null }}
        automaticModelLabel="Gemini 2.5 Pro · 思考 高"
        onOpenAiSettings={onOpenAiSettings}
      />,
    )
    fireEvent.click(screen.getByText('AI 自动生成'))
    expect(screen.queryByRole('button', { name: '选择模型' })).toBeNull()
    expect(screen.queryByLabelText('思考强度')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Gemini 2.5 Pro · 思考 高' }))
    expect(onOpenAiSettings).toHaveBeenCalledTimes(1)
  })
})
