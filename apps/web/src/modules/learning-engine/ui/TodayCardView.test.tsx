import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { EngineTodayCard, PalaceGraph } from '../model/types'
import { PointRelationsPanel } from './PointRelationsPanel'
import { TodayCardView } from './TodayCardView'

const card: EngineTodayCard = {
  day: '2026-12-07',
  answers: 247,
  correct: 178,
  lines: [
    { kind: 'memory', text: '「观察学习」53 天 → 能记 107 天' },
    { kind: 'new', text: '新学了 80 个点，版图又大了一圈' },
  ],
  regions: [{ palace_id: 1, title: '第二章 实践与认识', points: 217 }],
  coach: '节奏很稳。',
}

describe('TodayCardView', () => {
  it('四行以内的变化、巩固区域、教练一句话和两个按钮', () => {
    const onContinue = vi.fn()
    const onFinish = vi.fn()
    render(<TodayCardView card={card} onContinue={onContinue} onFinish={onFinish} />)
    expect(screen.getByText('今日达标')).toBeTruthy()
    expect(screen.getByText('答了 247 题，对 178 题')).toBeTruthy()
    expect(screen.getByText('「观察学习」53 天 → 能记 107 天')).toBeTruthy()
    expect(screen.getByText('217 点')).toBeTruthy()
    expect(screen.getByText('节奏很稳。')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '继续刷' }))
    fireEvent.click(screen.getByRole('button', { name: '收工' }))
    expect(onContinue).toHaveBeenCalledOnce()
    expect(onFinish).toHaveBeenCalledOnce()
  })

  it('还在汇总时先显示占位，不闪空白', () => {
    render(<TodayCardView card={null} onContinue={vi.fn()} onFinish={vi.fn()} />)
    expect(screen.getByText('正在汇总今天的变化…')).toBeTruthy()
  })
})

describe('PointRelationsPanel', () => {
  const point = { id: 'a', name: '观察学习', kind: 'concept', node_uids: ['n1'], recall: 0.66, depth: 1, stability_days: 0.4, suspicion: 0, genes: ['张冠李戴'], status: 'red' as const }
  const graph: PalaceGraph = {
    palace_id: 1,
    points: [point, { ...point, id: 'b', name: '替代强化', node_uids: ['n2'], status: 'green' }],
    edges: [{ id: 9, src: 'b', dst: 'a', kind: 'prereq_hard', reason: '先懂强化', source: 'ai' }],
    external: [],
  }

  it('白话状态 + 按类型分组的关系（带方向和理由），点名字能跳到导图卡片', () => {
    const onFocusNode = vi.fn()
    render(<PointRelationsPanel graph={graph} point={point} onChanged={vi.fn()} onFocusNode={onFocusNode} />)
    expect(screen.getByText(/已经过期 · 想起把握 66% · 能记不到 1 天/)).toBeTruthy()
    expect(screen.getByText('常犯：张冠李戴')).toBeTruthy()
    expect(screen.getByRole('heading', { name: '必须先会' })).toBeTruthy()
    expect(screen.getByText('先懂强化')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /前置.*替代强化/ }))
    expect(onFocusNode).toHaveBeenCalledWith('n2')
  })
})
