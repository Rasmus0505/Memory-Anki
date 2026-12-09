import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import { QuizAiAskButton } from './QuizAiAskButton'
import type { QuizAiAskTarget } from './quizAiAskContext'
import { buildQuestionAttachment, quickPromptsFor } from './quizAiAskContext'
import { getQuizAiState, resetQuizAiStore } from './quizAiAskStore'

const api = vi.hoisted(() => ({
  listQuizAiThreads: vi.fn(),
  getQuizAiThread: vi.fn(),
  deleteQuizAiThreads: vi.fn(),
  appendQuizAiAnswerToAnalysis: vi.fn(),
  streamQuizAiAsk: vi.fn(),
  attachQuizAiReply: vi.fn(),
  stopQuizAiReply: vi.fn(),
  searchQuizAiContextPicker: vi.fn(),
  QuizAiHttpError: class QuizAiHttpError extends Error {
    status: number
    constructor(message: string, status: number) {
      super(message)
      this.status = status
    }
  },
}))
vi.mock('./quizAiAskApi', () => api)

const content = vi.hoisted(() => ({ getPalaceEditorApi: vi.fn() }))
vi.mock('@/modules/content/public', () => content)

function question(overrides: Partial<PalaceQuizQuestion> = {}): PalaceQuizQuestion {
  return {
    id: 42,
    palace_id: 7,
    question_type: 'multiple_choice',
    stem: '光合作用的场所是？',
    options: [{ id: 'A', text: '线粒体' }, { id: 'B', text: '叶绿体' }],
    answer_payload: { correct_option_id: 'B' },
    analysis: '叶绿体含叶绿素。',
    sort_order: 0,
    correct_count: 0,
    incorrect_count: 0,
    attempt_count: 0,
    created_at: null,
    updated_at: null,
    ...overrides,
  } as PalaceQuizQuestion
}

function target(overrides: Partial<QuizAiAskTarget> = {}): QuizAiAskTarget {
  return {
    question: question(),
    state: { resolved: true, correct: false, selectedOptionId: 'A' },
    palaceId: 7,
    palaceTitle: '生物·细胞',
    bankQuestionId: 42,
    ...overrides,
  }
}

beforeEach(() => {
  resetQuizAiStore()
  Object.values(api).forEach((fn) => { if ('mockReset' in fn) fn.mockReset() })
  content.getPalaceEditorApi.mockReset()
  api.listQuizAiThreads.mockResolvedValue({ items: [], total: 0 })
  api.searchQuizAiContextPicker.mockResolvedValue({ palaces: [], questions: [], mode: 'recommended' })
  window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }) as never
  window.localStorage.clear()
})

describe('quizAiAskContext', () => {
  it('sends stem, options, answer, analysis and my answer', () => {
    const text = buildQuestionAttachment(target()).text
    expect(text).toContain('所属宫殿：生物·细胞')
    expect(text).toContain('光合作用的场所是？')
    expect(text).toContain('B. 叶绿体')
    expect(text).toContain('叶绿体含叶绿素')
    expect(text).toContain('作答情况：答错')
    expect(text).toContain('我的答案：A. 线粒体')
  })

  it('offers 我错在哪 only after a wrong answer and 对应导图 only with the map', () => {
    expect(quickPromptsFor(target(), false).map((p) => p.label)).toContain('我错在哪')
    expect(quickPromptsFor(target({ state: {} }), false).map((p) => p.label)).not.toContain('我错在哪')
    expect(quickPromptsFor(target(), true).map((p) => p.label)).toContain('对应导图哪里')
  })
})

async function openPanel(props: Partial<Parameters<typeof QuizAiAskButton>[0]> = {}) {
  render(
    <MemoryRouter>
      <QuizAiAskButton target={target()} {...props} />
    </MemoryRouter>,
  )
  fireEvent.click(screen.getByTestId('quiz-ai-ask-button'))
  return screen.findByTestId('quiz-ai-ask-panel')
}

describe('QuizAiAskPanel', () => {
  it('owns keyboard focus so 做题 shortcuts stay quiet while typing', async () => {
    const panel = await openPanel()
    expect(panel.hasAttribute('data-quiz-shortcut-settings')).toBe(true)
    await waitFor(() => expect(document.activeElement?.tagName).toBe('TEXTAREA'))
  })

  it('keeps answering after the sheet is folded or closed; only 停止 stops it', async () => {
    let finish: (value: unknown) => void = () => undefined
    api.streamQuizAiAsk.mockImplementation((_body, handlers) => {
      handlers.onMeta({
        thread: { id: 't1', question_id: 42, palace_id: 7, palace_title: '', title: '讲讲', question_stem: '光合作用的场所是？', message_count: 2, last_reply_preview: '', created_at: null, updated_at: null },
        user_message: { id: 1, thread_id: 't1', role: 'user', content: '讲讲', attachments: [], status: 'done', model: '', error: '', created_at: null },
        assistant_message_id: 2,
      })
      handlers.onStage?.('thinking')
      handlers.onThinking?.('先回忆叶绿体')
      return new Promise((resolve) => { finish = resolve })
    })
    api.stopQuizAiReply.mockImplementation(async () => {
      const message = { id: 2, thread_id: 't1', role: 'assistant', content: '', attachments: [], status: 'stopped', model: '', error: '', created_at: null }
      finish({ kind: 'done', message })
      return { stopped: true, message }
    })
    await openPanel()
    fireEvent.change(screen.getByPlaceholderText('想问这道题什么？'), { target: { value: '讲讲' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '发送' }))
    })
    expect(await screen.findByText('AI 思考中')).toBeTruthy()
    expect(screen.getByRole('button', { name: /看思考过程/ })).toBeTruthy()

    // Hide the desktop dock: nothing is aborted, the reply keeps running in the background.
    fireEvent.click(screen.getByRole('button', { name: '收起 AI 问' }))
    await waitFor(() => expect(screen.queryByTestId('quiz-ai-ask-panel')).toBeNull())
    expect(Object.keys(getQuizAiState().runs)).toEqual(['t1'])
    expect(api.stopQuizAiReply).not.toHaveBeenCalled()

    fireEvent.click(screen.getByTestId('quiz-ai-ask-button'))
    await act(async () => {
      fireEvent.click(await screen.findByRole('button', { name: '停止生成' }))
    })
    expect(api.stopQuizAiReply).toHaveBeenCalledWith(2)
    expect(await screen.findByText(/已停止/)).toBeTruthy()
    expect(getQuizAiState().runs).toEqual({})
  })

  it('shows the reason a reply failed', async () => {
    api.streamQuizAiAsk.mockImplementation(async (_body, handlers) => {
      handlers.onMeta({
        thread: { id: 't3', question_id: 42, palace_id: 7, palace_title: '', title: '讲讲', question_stem: '', message_count: 2, last_reply_preview: '', created_at: null, updated_at: null },
        user_message: { id: 1, thread_id: 't3', role: 'user', content: '讲讲', attachments: [], status: 'done', model: '', error: '', created_at: null },
        assistant_message_id: 2,
      })
      const detail = 'AI 服务返回 HTTP 401：密钥无效或已过期。'
      return { kind: 'error', detail, message: { id: 2, thread_id: 't3', role: 'assistant', content: '', attachments: [], status: 'error', model: 'm', error: detail, created_at: null } }
    })
    await openPanel()
    fireEvent.change(screen.getByPlaceholderText('想问这道题什么？'), { target: { value: '讲讲' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '发送' }))
    })
    expect(await screen.findByText(/密钥无效或已过期/)).toBeTruthy()
    expect(screen.getAllByText(/密钥无效或已过期/)).toHaveLength(1)
    expect(screen.getByRole('button', { name: /重试/ })).toBeTruthy()
  })

  it('reattaches to a reply still generating on the server', async () => {
    const summary = { id: 't5', question_id: 42, palace_id: 7, palace_title: '', title: '上次', question_stem: '光合作用', message_count: 2, last_reply_preview: '', created_at: null, updated_at: null }
    api.listQuizAiThreads.mockResolvedValue({ items: [summary], total: 1 })
    api.getQuizAiThread.mockResolvedValue({
      ...summary,
      messages: [
        { id: 1, thread_id: 't5', role: 'user', content: '上次的问题', attachments: [], status: 'done', model: '', error: '', created_at: null },
        { id: 2, thread_id: 't5', role: 'assistant', content: '半', attachments: [], status: 'streaming', model: '', error: '', created_at: null, live: true },
      ],
    })
    api.attachQuizAiReply.mockImplementation(async (_id, handlers) => {
      handlers.onDelta('接着生成完了')
      return { kind: 'done', message: { id: 2, thread_id: 't5', role: 'assistant', content: '接着生成完了', attachments: [], status: 'done', model: '', error: '', created_at: null } }
    })
    await openPanel()
    expect(await screen.findByText('接着生成完了')).toBeTruthy()
    expect(api.attachQuizAiReply).toHaveBeenCalledWith(2, expect.anything())
  })

  it('streams a reply with the question attached and appends it to 解析', async () => {
    const onQuestionUpdated = vi.fn()
    api.streamQuizAiAsk.mockImplementation(async (_body, handlers) => {
      handlers.onMeta({
        thread: { id: 't1', question_id: 42, palace_id: 7, palace_title: '生物·细胞', title: '为什么', question_stem: '', message_count: 2, last_reply_preview: '', created_at: null, updated_at: null },
        user_message: { id: 1, thread_id: 't1', role: 'user', content: '为什么是 B', attachments: [{ kind: 'question', label: '题目+选项', repeated: false, chars: 10 }], status: 'done', model: '', error: '', created_at: null },
        assistant_message_id: 2,
      })
      handlers.onDelta('因为**叶绿体**')
      return { kind: 'done', message: { id: 2, thread_id: 't1', role: 'assistant', content: '因为**叶绿体**是场所', attachments: [], status: 'done', model: 'm', error: '', created_at: null } }
    })
    api.appendQuizAiAnswerToAnalysis.mockResolvedValue({ question_id: 42, analysis: '叶绿体含叶绿素。\n\n【AI 问答补充】\n因为' })
    await openPanel({ onQuestionUpdated })

    const input = screen.getByPlaceholderText('想问这道题什么？')
    fireEvent.change(input, { target: { value: '为什么是 B' } })
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Enter' })
    })

    const body = api.streamQuizAiAsk.mock.calls[0][0]
    expect(body.question_id).toBe(42)
    expect(body.attachments.map((a: { kind: string }) => a.kind)).toEqual(['question'])
    expect(await screen.findByText('叶绿体', { selector: 'strong' })).toBeTruthy()
    expect(screen.getByText('题目+选项', { selector: 'span' })).toBeTruthy()

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /追加到解析/ }))
    })
    expect(api.appendQuizAiAnswerToAnalysis).toHaveBeenCalledWith(42, '因为**叶绿体**是场所')
    expect(onQuestionUpdated).toHaveBeenCalledWith(expect.objectContaining({ id: 42, analysis: expect.stringContaining('AI 问答补充') }))
    expect(await screen.findByRole('button', { name: /已追加到解析/ })).toBeTruthy()
  })

  it('attaches the palace mind map when toggled and remembers the choice', async () => {
    content.getPalaceEditorApi.mockResolvedValue({ palace: { title: '生物·细胞' }, editor_doc: { root: { data: { text: '细胞' }, children: [{ data: { text: '叶绿体' }, children: [] }] } } })
    api.streamQuizAiAsk.mockResolvedValue({ kind: 'done', message: null })
    await openPanel()
    fireEvent.click(screen.getByRole('switch', { name: /附带本宫殿导图/ }))
    expect(window.localStorage.getItem('memory_anki.quiz_ai_ask.include_mindmap.v1')).toBe('true')
    fireEvent.change(screen.getByPlaceholderText('想问这道题什么？'), { target: { value: '讲讲' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '发送' }))
    })
    await waitFor(() => expect(api.streamQuizAiAsk).toHaveBeenCalled())
    const kinds = api.streamQuizAiAsk.mock.calls[0][0].attachments.map((a: { kind: string }) => a.kind)
    expect(kinds).toEqual(['question', 'mindmap'])
  })

  it('reopens the latest conversation for this question and lists history', async () => {
    window.localStorage.setItem('memory_anki.quiz_ai_ask.history_collapsed.v1', '0')
    const summary = { id: 't9', question_id: 42, palace_id: 7, palace_title: '生物·细胞', title: '上次的问题', question_stem: '光合作用', message_count: 2, last_reply_preview: '上次的回答', created_at: null, updated_at: '2026-12-01T08:00:00' }
    api.listQuizAiThreads.mockResolvedValue({ items: [summary], total: 1 })
    api.getQuizAiThread.mockResolvedValue({
      ...summary,
      messages: [
        { id: 1, thread_id: 't9', role: 'user', content: '上次的问题', attachments: [], status: 'done', model: '', error: '', created_at: null },
        { id: 2, thread_id: 't9', role: 'assistant', content: '上次的回答', attachments: [], status: 'done', model: '', error: '', created_at: null },
      ],
    })
    await openPanel()
    expect((await screen.findAllByText('上次的回答')).length).toBeGreaterThan(0)
    // Desktop: the history rail is always there on the left, scoped to this question.
    const rail = screen.getByRole('complementary', { name: 'AI 问历史记录' })
    expect(within(rail).getByText('历史记录')).toBeTruthy()
    await waitFor(() => expect(api.listQuizAiThreads).toHaveBeenLastCalledWith(expect.objectContaining({ questionId: 42 })))
    expect(within(rail).getAllByText('上次的问题').length).toBeGreaterThan(0)

    // Collapse to the narrow rail, and it is remembered.
    fireEvent.click(within(rail).getByRole('button', { name: '收起历史记录' }))
    expect(screen.getByRole('button', { name: '展开历史记录' })).toBeTruthy()
    expect(window.localStorage.getItem('memory_anki.quiz_ai_ask.history_collapsed.v1')).toBe('1')
    expect(within(screen.getByRole('complementary', { name: 'AI 问历史记录' })).queryByText('历史记录')).toBeNull()
  })

  it('does not offer 追加到解析 for AI-made questions without a bank row', async () => {
    api.streamQuizAiAsk.mockImplementation(async () => ({
      kind: 'done',
      message: { id: 5, thread_id: 't2', role: 'assistant', content: '解释', attachments: [], status: 'done', model: '', error: '', created_at: null },
    }))
    await openPanel({ target: target({ bankQuestionId: null, question: question({ id: -3 }) }) })
    fireEvent.change(screen.getByPlaceholderText('想问这道题什么？'), { target: { value: '讲讲' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '发送' }))
    })
    expect(await screen.findByText('解释')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /追加到解析/ })).toBeNull()
    expect(api.streamQuizAiAsk.mock.calls[0][0].question_id).toBeNull()
  })

  it('sends auto_recall by default and supports picking extra palaces and questions via 加参考', async () => {
    api.searchQuizAiContextPicker.mockImplementation(async ({ kind }: { kind?: string }) => ({
      palaces: kind === 'question' ? [] : [{ id: 99, title: '洋务运动', subject: '中教', chapter: '近代', match_snippet: '同章宫殿' }],
      questions: kind === 'palace' ? [] : [{ id: 77, palace_id: 7, palace_title: '生物·细胞', subject: '生物', stem: '线粒体的功能是什么？', wrong_before: true }],
      mode: 'recommended',
    }))
    api.streamQuizAiAsk.mockResolvedValue({ kind: 'done', message: null })
    await openPanel()

    fireEvent.click(screen.getByRole('button', { name: /加参考/ }))
    fireEvent.click(await screen.findByText('洋务运动'))
    fireEvent.click(screen.getByRole('tab', { name: /其他题目/ }))
    fireEvent.click(await screen.findByText('线粒体的功能是什么？'))
    fireEvent.click(screen.getByRole('button', { name: '关闭参考选择器' }))

    fireEvent.change(screen.getByPlaceholderText('想问这道题什么？'), { target: { value: '对比一下' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '发送' }))
    })
    await waitFor(() => expect(api.streamQuizAiAsk).toHaveBeenCalled())
    const body = api.streamQuizAiAsk.mock.calls[0][0]
    expect(body.extra_context).toEqual({
      auto_recall: true,
      palace_ids: [99],
      question_ids: [77],
    })
  })
})
