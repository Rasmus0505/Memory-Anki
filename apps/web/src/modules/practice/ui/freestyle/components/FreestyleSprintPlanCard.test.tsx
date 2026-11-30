import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { FreestyleSprintPlanResponse } from '../api/freestyleApi'
import { FreestyleSprintPlanCard } from './FreestyleSprintPlanCard'

const plan: FreestyleSprintPlanResponse = {
  target_date: '2026-12-10', today: '2026-11-30', days_remaining: 11, created_at: null,
  total_palaces: 0, completed_palaces: 0, total_questions: 0, attempted_questions: 0,
  pace_status: 'on_track', backlog_palace_ids: [], today_palace_ids: [],
  today_pending_palace_ids: [], launch_palace_ids: [],
  due_review_palaces: [{ palace_id: 2, title: '到期宫殿', subject_id: 1, subject_name: '教育学', due_unit_count: 1, question_count: 10 }],
  due_review_palace_ids: [2], combined_launch_palace_ids: [2], days: [],
}

describe('FreestyleSprintPlanCard', () => {
  it('keeps due reviews accessible when there are no new palaces', () => {
    const onStartToday = vi.fn()
    render(<FreestyleSprintPlanCard plan={plan} onStartToday={onStartToday} onRebalance={vi.fn()} onRetry={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: '开始今日刷题（新 0 宫 + 复习 1 宫）' }))
    expect(onStartToday).toHaveBeenCalledOnce()
    expect(screen.getByText('到期宫殿')).toBeTruthy()
  })

  it('shows a retry instead of disappearing after a failed initial request', () => {
    const onRetry = vi.fn()
    render(<FreestyleSprintPlanCard plan={null} error="排期加载失败" onStartToday={vi.fn()} onRebalance={vi.fn()} onRetry={onRetry} />)
    expect(screen.getByRole('alert').textContent).toContain('排期加载失败')
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    expect(onRetry).toHaveBeenCalledOnce()
  })
})
