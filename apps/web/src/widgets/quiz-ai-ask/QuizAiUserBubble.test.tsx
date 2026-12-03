import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { UserBubble } from './QuizAiMessageView'
import type { QuizAiMessage } from './quizAiAskApi'

const message = (patch: Partial<QuizAiMessage> = {}): QuizAiMessage => ({
  id: 7, thread_id: 't', role: 'user', content: '讲讲各个学制', attachments: [], status: 'done', model: '', error: '', created_at: null, ...patch,
})

describe('UserBubble actions', () => {
  it('edits and resends only when the text changed', async () => {
    const onEdit = vi.fn().mockResolvedValue(true)
    render(<UserBubble message={message()} onEdit={onEdit} onWithdraw={vi.fn()} />)
    fireEvent.click(screen.getByLabelText('编辑这条消息'))
    const box = screen.getByLabelText('编辑消息')
    fireEvent.change(box, { target: { value: '只讲壬戌学制' } })
    fireEvent.click(screen.getByText('重新发送'))
    await waitFor(() => expect(onEdit).toHaveBeenCalledWith('只讲壬戌学制'))
  })

  it('does not resend an unchanged edit, and Esc cancels', () => {
    const onEdit = vi.fn()
    render(<UserBubble message={message()} onEdit={onEdit} onWithdraw={vi.fn()} />)
    fireEvent.click(screen.getByLabelText('编辑这条消息'))
    fireEvent.click(screen.getByText('重新发送'))
    expect(onEdit).not.toHaveBeenCalled()
    fireEvent.click(screen.getByLabelText('编辑这条消息'))
    fireEvent.keyDown(screen.getByLabelText('编辑消息'), { key: 'Escape' })
    expect(screen.queryByLabelText('编辑消息')).toBeNull()
  })

  it('withdraws only after a second confirming click', async () => {
    const onWithdraw = vi.fn().mockResolvedValue(true)
    render(<UserBubble message={message()} onWithdraw={onWithdraw} />)
    const button = screen.getByLabelText('撤回这条消息')
    fireEvent.click(button)
    expect(onWithdraw).not.toHaveBeenCalled()
    expect(screen.getByText('再点一次确认')).toBeTruthy()
    fireEvent.click(button)
    await waitFor(() => expect(onWithdraw).toHaveBeenCalledTimes(1))
  })

  it('locks actions while sending or while a reply is running', () => {
    const { rerender } = render(<UserBubble message={message({ id: -3 })} onEdit={vi.fn()} onWithdraw={vi.fn()} />)
    expect((screen.getByLabelText('撤回这条消息') as HTMLButtonElement).disabled).toBe(true)
    rerender(<UserBubble message={message()} busy onEdit={vi.fn()} onWithdraw={vi.fn()} />)
    expect((screen.getByLabelText('编辑这条消息') as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByLabelText('复制这条消息') as HTMLButtonElement).disabled).toBe(false)
  })
})
