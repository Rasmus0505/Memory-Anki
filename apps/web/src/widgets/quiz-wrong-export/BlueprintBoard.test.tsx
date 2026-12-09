import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BlueprintBoard } from './BlueprintBoard'
import {
  parseBlueprint,
  renderBlueprintDirective,
  type Blueprint,
} from './blueprintModel'

function mkBlueprint(): Blueprint {
  return {
    points: [
      {
        id: 'bp-1',
        point: '癸卯与壬子癸丑是并列学制；五年通儒院归属癸卯',
        ask: '给出「高等教育末端设通儒院五年」，判断应归入哪一学制',
        traps: ['壬寅学制·大学院：相邻混淆', '壬寅学制·大学堂3年：张冠李戴'],
      },
      {
        id: 'bp-2',
        point: '癸卯与壬子癸丑是并列学制；须以颁布信息校验误归',
        ask: '档案标注1904年《奏定学堂章程》，判断归为壬子癸丑是否成立',
        traps: ['壬寅·1902年颁布：相邻混淆'],
      },
    ],
  }
}

describe('parseBlueprint', () => {
  it('reads points out of a reply that has chatter around the JSON', () => {
    const result = parseBlueprint(
      '好的，这是方案：\n```json\n{"points":[{"point":"考归属","ask":"给条文判断","traps":["甲：张冠李戴"]}]}\n```\n希望有用。',
    )
    expect(result.errors).toEqual([])
    expect(result.blueprint.points).toHaveLength(1)
    expect(result.blueprint.points[0]!.point).toBe('考归属')
    expect(result.blueprint.points[0]!.traps).toEqual(['甲：张冠李戴'])
  })

  it('drops points with no subject and reports it', () => {
    const result = parseBlueprint('{"points":[{"ask":"只有问法"},{"point":"有考点"}]}')
    expect(result.blueprint.points).toHaveLength(1)
    expect(result.errors[0]).toContain('第 1 个考点')
  })

  it('reports a usable error when the reply is not JSON at all', () => {
    expect(parseBlueprint('模型今天不想说话').blueprint.points).toEqual([])
    expect(parseBlueprint('模型今天不想说话').errors[0]).toContain('重试')
    expect(parseBlueprint('{"points":[]}').errors[0]).toContain('重试')
  })

  it('caps runaway point and trap counts', () => {
    const points = Array.from({ length: 20 }, (_, i) => ({
      point: `考点 ${i}`,
      ask: '问法',
      traps: Array.from({ length: 9 }, (_, j) => `干扰 ${j}`),
    }))
    const result = parseBlueprint(JSON.stringify({ points }))
    expect(result.blueprint.points).toHaveLength(8)
    expect(result.blueprint.points[0]!.traps).toHaveLength(4)
  })
})

describe('renderBlueprintDirective', () => {
  it('writes the confirmed points back as a directive for the question generator', () => {
    const directive = renderBlueprintDirective(mkBlueprint())
    expect(directive).toContain('命题蓝图')
    expect(directive).toContain('癸卯与壬子癸丑是并列学制；五年通儒院归属癸卯')
    expect(directive).toContain('怎么问：给出「高等教育末端设通儒院五年」')
    expect(directive).toContain('「壬寅学制·大学院：相邻混淆」')
    expect(directive).toContain('不要出蓝图之外的考点')
  })

  it('is empty when every point was deleted', () => {
    expect(renderBlueprintDirective({ points: [] })).toBe('')
  })
})

describe('BlueprintBoard', () => {
  afterEach(cleanup)

  it('lists each point with how it will be asked and where the distractors come from', () => {
    render(
      <BlueprintBoard
        blueprint={mkBlueprint()}
        wrongStem="建立了五年的通儒院，以「能发明新理以著成新书」为宗旨的学制是"
        onChange={vi.fn()}
        onConfirm={vi.fn()}
      />,
    )
    expect(screen.getByText(/五年通儒院归属癸卯/)).toBeTruthy()
    expect(screen.getByText(/高等教育末端设通儒院五年/)).toBeTruthy()
    expect(screen.getByText('壬寅学制·大学院：相邻混淆')).toBeTruthy()
    expect(screen.getByText('确认后按这 2 个考点出题')).toBeTruthy()
  })

  it('deletes a point and blocks confirming when nothing is left', () => {
    const onChange = vi.fn()
    const { rerender } = render(
      <BlueprintBoard blueprint={mkBlueprint()} wrongStem="题干" onChange={onChange} onConfirm={vi.fn()} />,
    )
    fireEvent.click(screen.getByRole('button', { name: '删掉考点 1' }))
    expect(onChange).toHaveBeenCalledWith({ points: [expect.objectContaining({ id: 'bp-2' })] })

    rerender(<BlueprintBoard blueprint={{ points: [] }} wrongStem="题干" onChange={onChange} onConfirm={vi.fn()} />)
    expect(screen.getByText('所有考点都删掉了。')).toBeTruthy()
    expect((screen.getByTestId('blueprint-confirm') as HTMLButtonElement).disabled).toBe(true)
  })

  it('drops a point dragged onto the trash zone', () => {
    const onChange = vi.fn()
    render(<BlueprintBoard blueprint={mkBlueprint()} wrongStem="题干" onChange={onChange} onConfirm={vi.fn()} />)
    const zone = screen.getByText('把不想考的考点拖到这里删掉').closest('div')!
    const dataTransfer = {
      data: {} as Record<string, string>,
      effectAllowed: 'move',
      dropEffect: 'move',
      setData(type: string, value: string) {
        this.data[type] = value
      },
      getData(type: string) {
        return this.data[type] ?? ''
      },
    }
    const item = screen.getByText(/五年通儒院归属癸卯/).closest('li')!
    // jsdom 的 dragStart 不一定会把事件转给 React，所以两种方式都试：先按标准拖拽，
    // 不行就直接把 id 塞进 dataTransfer 再 drop（组件对两种来源都认）。
    fireEvent.dragStart(item, { dataTransfer })
    if (!onChange.mock.calls.length) {
      dataTransfer.setData('text/plain', 'bp-1')
      fireEvent.dragOver(zone, { dataTransfer })
      fireEvent.drop(zone, { dataTransfer })
    }
    expect(onChange).toHaveBeenCalledWith({ points: [expect.objectContaining({ id: 'bp-2' })] })
  })

  it('edits a point in place and saves the trimmed result', () => {
    const onChange = vi.fn()
    render(<BlueprintBoard blueprint={mkBlueprint()} wrongStem="题干" onChange={onChange} onConfirm={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: '改写考点 1' }))

    const pointInput = screen.getByLabelText('考点') as HTMLInputElement
    fireEvent.change(pointInput, { target: { value: '  改过的考点  ' } })
    fireEvent.change(screen.getByLabelText('干扰项来源'), { target: { value: '甲：张冠李戴\n\n  乙：相邻混淆  ' } })
    fireEvent.click(screen.getByRole('button', { name: '改好了' }))

    expect(onChange).toHaveBeenCalledWith({
      points: [
        expect.objectContaining({
          id: 'bp-1',
          point: '改过的考点',
          traps: ['甲：张冠李戴', '乙：相邻混淆'],
        }),
        expect.objectContaining({ id: 'bp-2' }),
      ],
    })
  })

  it('disables every action while the questions are being generated', () => {
    render(
      <BlueprintBoard blueprint={mkBlueprint()} wrongStem="题干" busy onChange={vi.fn()} onConfirm={vi.fn()} onRegenerate={vi.fn()} />,
    )
    expect((screen.getByTestId('blueprint-confirm') as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: '删掉考点 1' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: '换一批' }) as HTMLButtonElement).disabled).toBe(true)
  })
})
