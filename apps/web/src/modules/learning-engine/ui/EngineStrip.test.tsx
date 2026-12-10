import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { momentLines } from '../model/moments'
import type { EngineMoment } from '../model/types'
import { EngineStrip } from './EngineStrip'

const tag = { tag: 'golden', label: '快忘了', hint: '这个点大约还记得 62%，现在复习一次记得最牢', points: ['观察学习'] }

function moment(patch: Partial<EngineMoment> = {}): EngineMoment {
  return {
    question_id: 1, rating: 3, evidence: 'clean', predicted: 0.7, correct: true,
    ripple: [], milestones: [], unlocked: [], depth_up: [], cured: [], diagnosis: null, retired: false,
    ...patch,
  }
}

describe('EngineStrip', () => {
  it('作答前：小标签点开有白话理由和原理入口；「不会」和 G 键都能用', () => {
    const onUnknown = vi.fn()
    render(<EngineStrip tag={tag} resolved={false} correct={undefined} onUnknown={onUnknown} onGuess={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: '快忘了' }))
    expect(screen.getByRole('dialog').textContent).toContain('62%')
    fireEvent.click(screen.getByRole('button', { name: /背后的原理/ }))
    expect(screen.getByLabelText('科普：存储强度与提取强度')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /不会/ }))
    fireEvent.keyDown(window, { key: 'g' })
    expect(onUnknown).toHaveBeenCalledTimes(2)
  })

  it('答对后：显示涟漪、「蒙的」可切换；答错时没有「蒙的」', () => {
    const onGuess = vi.fn()
    const m = moment({ ripple: [{ point_id: 'a', name: '强化', weight: 0.3, channel: 'prereq' }] })
    const { rerender } = render(<EngineStrip moment={m} resolved correct onGuess={onGuess} />)
    expect(screen.getByText('顺带巩固了 1 个点')).toBeTruthy()
    fireEvent.keyDown(window, { key: 'G' })
    expect(onGuess).toHaveBeenCalledWith(true)
    rerender(<EngineStrip moment={moment({ correct: false })} resolved correct={false} onGuess={onGuess} />)
    expect(screen.queryByRole('button', { name: /蒙的/ })).toBeNull()
  })

  it('键盘关掉时 G 不响应', () => {
    const onUnknown = vi.fn()
    render(<EngineStrip resolved={false} correct={undefined} onUnknown={onUnknown} keyboard={false} />)
    fireEvent.keyDown(window, { key: 'g' })
    expect(onUnknown).not.toHaveBeenCalled()
  })
})

describe('momentLines', () => {
  it('按分量排序、最多两行；做错给出嫌疑点概率', () => {
    const lines = momentLines(moment({
      milestones: [{ point_id: 'a', name: '观察学习', from_days: 25, to_days: 41 }],
      unlocked: [{ point_id: 'b', name: '自我效能' }],
      ripple: [{ point_id: 'c', name: '强化', weight: 0.3, channel: 'prereq' }],
    }), false)
    expect(lines.map((l) => l.key)).toEqual(['ms-a', 'un-b'])
    expect(lines[0].text).toContain('能记 41 天')
    const wrong = momentLines(moment({
      correct: false,
      diagnosis: { error_type: 'confusion', suspects: [{ point_id: 'a', name: '同化', p: 0.62 }, { point_id: 'b', name: '顺应', p: 0.38 }] },
    }), false)
    expect(wrong[0].text).toBe('可能卡在「同化」62% / 「顺应」38% · 相近概念搞混 · 稍后再考')
  })

  it('标了蒙的：第一行说明不算掌握', () => {
    expect(momentLines(moment(), true)[0].text).toContain('蒙对')
  })
})
