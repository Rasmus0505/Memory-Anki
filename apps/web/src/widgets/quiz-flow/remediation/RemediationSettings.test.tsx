import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AttackPackPlanPanel } from '@/widgets/quiz-wrong-export/AttackPackPlanPanel'
import { readAttackPackConfig } from '@/widgets/quiz-wrong-export/attackPackConfig'
import { RemediationActions } from './RemediationActions'
import { RemediationOptionFields, RemediationQuickSettings } from './RemediationSettings'
import { emptyRemediationDoc } from './remediationModel'

beforeEach(() => {
  window.localStorage.clear()
})

afterEach(cleanup)

describe('补漏选项', () => {
  it('只显示该方式需要的几项', () => {
    render(<RemediationOptionFields keys={['batch', 'placement']} draft={emptyRemediationDoc()} edit={vi.fn()} />)
    expect(screen.getByText('分批补漏')).toBeTruthy()
    expect(screen.getByText('新题放哪')).toBeTruthy()
    expect(screen.queryByText('什么时候出')).toBeNull()
  })

  it('改了立即生效；点已选中的那项不会重复提交', () => {
    const edit = vi.fn()
    render(<RemediationOptionFields keys={['batch', 'placement']} draft={emptyRemediationDoc()} edit={edit} />)
    fireEvent.click(screen.getByText('集中在补漏页'))
    expect(edit).toHaveBeenCalledWith({ placement: 'block' })
    fireEvent.click(screen.getByText('全部一起'))
    expect(edit).toHaveBeenCalledTimes(1)
  })

  it('「答错当场出」时不再显示「新题放哪」（只能接在错题后面）', () => {
    render(<RemediationOptionFields keys={['trigger', 'placement']} draft={{ ...emptyRemediationDoc(), trigger: 'inline' }} edit={vi.fn()} />)
    expect(screen.queryByText('新题放哪')).toBeNull()
  })
})

describe('出题方式', () => {
  const baseProps = {
    batchText: '',
    pendingCount: 2,
    copied: false,
    modelText: null,
    onRun: vi.fn(),
    onChange: vi.fn(),
    onChangeModel: vi.fn(),
  }

  it('点「复制 / 导入」立刻就是这种方式（不是只切换预览）', () => {
    const onSwitchMode = vi.fn().mockResolvedValue(true)
    render(<RemediationActions {...baseProps} doc={{ ...emptyRemediationDoc(), mode: 'ai' }} onSwitchMode={onSwitchMode} />)
    fireEvent.click(screen.getByText('复制 / 导入'))
    expect(onSwitchMode).toHaveBeenCalledWith('manual')
  })

  it('复制 / 导入方式下没有任何 AI 出题按钮', () => {
    render(<RemediationActions {...baseProps} doc={{ ...emptyRemediationDoc(), mode: 'manual' }} onSwitchMode={vi.fn()} />)
    expect(screen.getByText('复制出题提示词')).toBeTruthy()
    expect(screen.queryByText(/现在就出/)).toBeNull()
    expect(screen.queryByText('换模型')).toBeNull()
  })

  it('AI 方式写明用哪个模型，可以换', () => {
    const onChangeModel = vi.fn()
    render(<RemediationActions {...baseProps} modelText="gpt-6.1-sol · 中等思考" onChangeModel={onChangeModel} doc={{ ...emptyRemediationDoc(), mode: 'ai' }} onSwitchMode={vi.fn()} />)
    expect(screen.getByText(/gpt-6.1-sol · 中等思考/)).toBeTruthy()
    fireEvent.click(screen.getByText('换模型'))
    expect(onChangeModel).toHaveBeenCalled()
  })

  it('题单的做题配置里也能换出题方式', () => {
    const onSwitchMode = vi.fn()
    render(<RemediationQuickSettings doc={{ ...emptyRemediationDoc(), mode: 'ai' }} modelText={null} onSwitchMode={onSwitchMode} onChange={vi.fn()} />)
    fireEvent.click(screen.getByText('复制 / 导入'))
    expect(onSwitchMode).toHaveBeenCalledWith('manual')
  })

  it('补漏页的新题数量限制可自定每题数和单次上限，并与出题方案实时同步', () => {
    render(
      <>
        <RemediationActions {...baseProps} doc={{ ...emptyRemediationDoc(), mode: 'ai' }} onSwitchMode={vi.fn()} />
        <AttackPackPlanPanel />
      </>,
    )
    const countRow = screen.getByTestId('remediation-count-field')
    fireEvent.click(countRow.querySelector('button[role="radio"]:nth-of-type(2)')!)
    const perInput = screen.getByLabelText('每道错题生成新题数') as HTMLInputElement
    fireEvent.change(perInput, { target: { value: '3' } })
    fireEvent.blur(perInput)

    fireEvent.click(screen.getByText('+ 单次上限'))
    const capInput = screen.getAllByLabelText('单次新题上限')[0] as HTMLInputElement
    fireEvent.change(capInput, { target: { value: '7' } })
    fireEvent.blur(capInput)

    expect(readAttackPackConfig()).toMatchObject({
      countMode: 'per_question',
      perQuestionCount: 3,
      maxTotalCount: 7,
    })
    // 设置页的「出题方案」同步更新为相同数值
    expect((screen.getByLabelText('每题新题数') as HTMLInputElement).value).toBe('3')
    expect((screen.getAllByLabelText('单次新题上限')[1] as HTMLInputElement).value).toBe('7')

    // 取消上限后立即同步清空
    fireEvent.click(screen.getAllByLabelText('取消单次上限')[0]!)
    expect(readAttackPackConfig().maxTotalCount).toBeNull()
  })
})
