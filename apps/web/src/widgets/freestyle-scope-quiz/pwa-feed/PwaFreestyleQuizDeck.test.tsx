import {
  ensureFreestyleOverlayQuizApiMock,
  getPalaceQuizQuestionsByIdsApiMock,
  progressFreestyleOverlayQuizApiMock,
} from '../FreestyleScopeQuizDialog.mocks'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearQuizSessionProgress } from '@/modules/quiz/public'
import {
  applyRemoteClientPreferences,
  resetClientPreferenceCacheForTest,
} from '@/shared/preferences/clientPreferences'
import { renderScopeQuizDialog } from '../FreestyleScopeQuizDialog.testHelpers'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import * as inlineRemediation from '../remediation/useInlineAiRemediation'
import { parseExternalAiRemediationJson } from '../remediation/remediationJsonParser'

const QUESTIONS: PalaceQuizQuestion[] = [
  {
    id: 501,
    palace_id: 1,
    question_type: 'multiple_choice',
    stem: '第一题：工作记忆容量大约是多少？',
    options: [
      { id: 'A', text: '7±2 组块' },
      { id: 'B', text: '100 组块' },
    ],
    answer_payload: { correct_option_id: 'A' },
    analysis: '米勒定律指出短时记忆容量约为 7±2 个组块。',
    marked: false,
    attempt_count: 0,
    correct_count: 0,
  } as PalaceQuizQuestion,
  {
    id: 502,
    palace_id: 1,
    question_type: 'multiple_choice',
    stem: '第二题：哪一个脑区与长时记忆巩固密切相关？',
    options: [
      { id: 'A', text: '海马体' },
      { id: 'B', text: '小脑蚓部' },
    ],
    answer_payload: { correct_option_id: 'A' },
    analysis: '海马体负责将短时记忆巩固为陈述性长时记忆。',
    marked: false,
    attempt_count: 1,
    correct_count: 1,
  } as PalaceQuizQuestion,
]

function mockStandalonePwa(enabled: boolean, wideDesktop = false) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches:
        enabled &&
        (query === '(display-mode: standalone)' ||
          (wideDesktop ? query === '(min-width: 1024px)' : query === '(max-width: 900px)')),
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  })
}

describe('PWA vertical swipe freestyle quiz deck', () => {
  const originalMatchMedia = window.matchMedia

  beforeEach(() => {
    clearQuizSessionProgress()
    window.localStorage.clear()
    window.sessionStorage.clear()
    resetClientPreferenceCacheForTest()
    vi.clearAllMocks()
    progressFreestyleOverlayQuizApiMock.mockResolvedValue({} as never)
    ensureFreestyleOverlayQuizApiMock.mockResolvedValue({
      round_id: 'round-pwa',
      plan_version: 2,
      plan: {
        overlay_quiz: {
          question_ids: [501, 502],
          current_index: 0,
          completed_ids: [],
          states: {},
          quiz_scope: 'cross_palace_random',
          seed: 1,
          scope_signature: 'sig',
          limit_reached: false,
          candidate_count: 2,
          kind_counts: { objective: 2, subjective: 0 },
          scope_palaces: {
            palaces: [{ palace_id: 1, title: '认知心理学', question_count: 2 }],
            total_palaces: 1,
            total_questions: 2,
          },
        },
      },
    } as never)
    getPalaceQuizQuestionsByIdsApiMock.mockResolvedValue({ items: QUESTIONS } as never)
  })

  afterEach(() => {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: originalMatchMedia,
    })
  })

  it('renders the streamlined vertical swipe deck on PWA with slim charge bar and no bottom footer', async () => {
    mockStandalonePwa(true)
    renderScopeQuizDialog({ presentation: 'page', setupDone: true })

    expect(await screen.findByTestId('pwa-freestyle-quiz-deck')).toBeTruthy()
    expect(screen.getByTestId('pwa-quiz-charge-bar')).toBeTruthy()
    expect(screen.getByTestId('pwa-quiz-position').textContent).toBe('1 / 2')
    expect(screen.getByText(/第一题：工作记忆容量大约是多少/)).toBeTruthy()
    expect(screen.queryByTestId('pwa-quiz-stage-footer')).toBeNull()
    expect(screen.queryByText('主观')).toBeNull()

    // Swipe up from bottom -> moves to question #2
    const stage = screen.getByTestId('pwa-quiz-swipe-stage')
    fireEvent.touchStart(stage, { touches: [{ clientX: 180, clientY: 500 }] })
    fireEvent.touchMove(stage, { touches: [{ clientX: 182, clientY: 380 }] })
    fireEvent.touchEnd(stage, { changedTouches: [{ clientX: 182, clientY: 360 }] })

    await waitFor(() => {
      expect(screen.getByText(/第二题：哪一个脑区与长时记忆巩固密切相关/)).toBeTruthy()
      expect(screen.getByTestId('pwa-quiz-position').textContent).toBe('2 / 2')
    })

    // Swipe down -> returns to question #1
    fireEvent.touchStart(stage, { touches: [{ clientX: 180, clientY: 220 }] })
    fireEvent.touchMove(stage, { touches: [{ clientX: 180, clientY: 360 }] })
    fireEvent.touchEnd(stage, { changedTouches: [{ clientX: 180, clientY: 380 }] })

    await waitFor(() => {
      expect(screen.getByText(/第一题：工作记忆容量大约是多少/)).toBeTruthy()
    })
  })

  it('advances charge bar, shows minimal analysis directly, and exposes jelly next CTA', async () => {
    mockStandalonePwa(true)
    renderScopeQuizDialog({ presentation: 'dialog', setupDone: true })

    expect(await screen.findByTestId('pwa-freestyle-quiz-deck')).toBeTruthy()
    const optionA = await screen.findByRole('button', { name: /7±2 组块/ })
    fireEvent.click(optionA)

    expect(await screen.findByText(/米勒定律指出短时记忆容量约为 7±2 个组块/)).toBeTruthy()
    expect(screen.queryByText('答对了')).toBeNull()
    expect(screen.queryByText(/正确答案：/)).toBeNull()
    expect(screen.getByTestId('pwa-quiz-charge-bar').textContent).toMatch(/1\/[456]/)
    // Stays on question 1 until the user swipes or taps 下一题
    expect(screen.getByText(/第一题：工作记忆容量大约是多少/)).toBeTruthy()

    const nextCta = screen.getByRole('button', { name: '下一题' })
    fireEvent.click(nextCta)
    await waitFor(() => {
      expect(screen.getByText(/第二题：哪一个脑区与长时记忆巩固密切相关/)).toBeTruthy()
    })
  })

  it('keeps history, settings and round actions available when the mobile round is empty', async () => {
    mockStandalonePwa(true)
    getPalaceQuizQuestionsByIdsApiMock.mockResolvedValue({ items: [] } as never)
    const onOpenPalaceRangeConfig = vi.fn()
    renderScopeQuizDialog({
      presentation: 'page',
      onSettleAndStartNextRound: vi.fn(),
      onOpenPalaceRangeConfig,
    })
    await screen.findByText('当前做题范围内没有题目')
    expect(screen.getByRole('button', { name: '结算并开下一轮' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '调整宫殿与章节范围' }))
    expect(onOpenPalaceRangeConfig).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: '历史记录与错题' }))
    expect(await screen.findByText('历史战绩与错题')).toBeTruthy()
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByText('历史战绩与错题')).toBeNull())
    fireEvent.click(screen.getByRole('button', { name: '调整做题设置' }))
    expect(await screen.findByTestId('pwa-quiz-config-scroller')).toBeTruthy()
  })

  it('keeps the classic desktop layout when not in PWA mode', async () => {
    mockStandalonePwa(false)
    renderScopeQuizDialog({ presentation: 'dialog', setupDone: true })

    expect(await screen.findByText(/第一题：工作记忆容量大约是多少/)).toBeTruthy()
    expect(screen.queryByTestId('pwa-freestyle-quiz-deck')).toBeNull()
  })

  it('keeps the classic desktop layout for wide-screen desktop installed PWAs', async () => {
    mockStandalonePwa(true, true)
    renderScopeQuizDialog({ presentation: 'dialog', setupDone: true })

    expect(await screen.findByText(/第一题：工作记忆容量大约是多少/)).toBeTruthy()
    expect(screen.queryByTestId('pwa-freestyle-quiz-deck')).toBeNull()
    expect(screen.getByRole('button', { name: '做题配置' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '清除进度' })).toBeTruthy()
  })

  it('uses an isolated vertical scroll container for the config panel opened from More sheet', async () => {
    mockStandalonePwa(true)
    renderScopeQuizDialog({ presentation: 'dialog', setupDone: true })

    expect(await screen.findByTestId('pwa-freestyle-quiz-deck')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '更多操作' }))
    expect(screen.getByText('选择题答题方式')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '做题配置' }))

    const scroller = await screen.findByTestId('pwa-quiz-config-scroller')
    expect(scroller.className).toContain('qf-scroll-panel')
    expect(scroller.className).not.toContain('qf-card-surface')
    expect(screen.queryByTestId('pwa-quiz-swipe-stage')).toBeNull()
  })

  it('renders R1 remediation inside the same PWA swipe stage with track switcher and next CTA', async () => {
    mockStandalonePwa(true)
    renderScopeQuizDialog({ presentation: 'dialog', setupDone: true })

    // Answer wrong on question #1 to surface weak unit + track switcher
    const wrongOption = await screen.findByRole('button', { name: /100 组块/ })
    fireEvent.click(wrongOption)

    const trackBar = await screen.findByTestId('pwa-track-switcher')
    expect(trackBar).toBeTruthy()
    fireEvent.click(screen.getByTestId('pwa-remediation-toggle'))

    // Import 2 R1 AI questions
    const textarea = await screen.findByPlaceholderText(/粘贴外部 AI 返回的 JSON 数组/)
    fireEvent.change(textarea, {
      target: {
        value: JSON.stringify([
          {
            palace_id: 1,
            derived_from_question_id: 501,
            remediation_tier: 'L2_discriminate',
            remediation_round: 1,
            question_type: 'single_choice',
            stem: 'R1-1：短时记忆的组块上限？',
            options: [
              { key: 'A', text: '7±2' },
              { key: 'B', text: '70±2' },
            ],
            answer: ['A'],
            explanation: '组块理论核心结论。',
          },
          {
            palace_id: 1,
            derived_from_question_id: 502,
            remediation_tier: 'L2_discriminate',
            remediation_round: 1,
            question_type: 'single_choice',
            stem: 'R1-2：海马体负责哪种巩固？',
            options: [
              { key: 'A', text: '陈述性记忆' },
              { key: 'B', text: '程序性反射' },
            ],
            answer: ['A'],
            explanation: '海马体主管陈述性记忆巩固。',
          },
        ]),
      },
    })

    fireEvent.click(screen.getByRole('button', { name: /开始补漏/ }))

    // Immediately enters the exact same PwaQuizSwipeStage with AI chip, 收录, and 下一题
    expect(await screen.findByTestId('pwa-quiz-swipe-stage')).toBeTruthy()
    expect(screen.getByTestId('pwa-track-r1')).toBeTruthy()
    expect(screen.getByTestId('pwa-ai-remediation-chip')).toBeTruthy()
    expect(screen.getByRole('button', { name: '收录' })).toBeTruthy()
    expect(screen.getByText(/R1-1：短时记忆的组块上限/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /7±2/ }))
    const nextBtn = await screen.findByRole('button', { name: '下一题' })
    fireEvent.click(nextBtn)

    await waitFor(() => {
      expect(screen.getByText(/R1-2：海马体负责哪种巩固/)).toBeTruthy()
    })
  })

it('shows the shared inline remediation card instead of a hidden blocked PWA main question', async () => {
  mockStandalonePwa(true)
  const item = parseExternalAiRemediationJson(JSON.stringify([{ stem: 'PWA 原地补漏测试题', type: 'true_false', answer: true }]), {
    roundNumber: 1, promptStrategy: 'adaptive_tiered', cards: [], bindingData: null,
    mainQuestions: [], fallbackPalaceId: 1,
  }).items[0]
  const entry = { item, state: {}, anchorAfterMainIndex: 0, sourceQuestionId: 501, roundNumber: 1 }
  const original = inlineRemediation.useInlineAiRemediation
  const spy = vi.spyOn(inlineRemediation, 'useInlineAiRemediation').mockImplementation((args) => ({
    ...original(args), activeEntry: entry, activeGroupEntries: [entry],
  }))
  try {
    renderScopeQuizDialog({ presentation: 'page', setupDone: true })
    expect(await screen.findByTestId('pwa-freestyle-quiz-deck')).toBeTruthy()
    expect(screen.getByTestId('inline-ai-remediation-card')).toBeTruthy()
    expect(screen.getByText('PWA 原地补漏测试题')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '删除本题' })).toBeNull()
  } finally {
    spy.mockRestore()
  }
})

it('filters mobile deck questions and counter by synced batch scope just like desktop', async () => {
  mockStandalonePwa(true)
  const twoPalaceQuestions: PalaceQuizQuestion[] = [
    { ...QUESTIONS[0], id: 501, palace_id: 1 },
    { ...QUESTIONS[1], id: 502, palace_id: 2 },
  ]
  ensureFreestyleOverlayQuizApiMock.mockResolvedValueOnce({
    round_id: 'round-pwa-batch',
    plan_version: 2,
    plan: {
      overlay_quiz: {
        question_ids: [501, 502],
        current_index: 0,
        completed_ids: [],
        states: {},
        quiz_scope: 'cross_palace_random',
        seed: 1,
        scope_signature: 'sig',
        limit_reached: false,
        candidate_count: 2,
        kind_counts: { objective: 2, subjective: 0 },
        scope_palaces: {
          palaces: [
            { palace_id: 1, title: '认知心理学', question_count: 1 },
            { palace_id: 2, title: '神经科学', question_count: 1 },
          ],
          total_palaces: 2,
          total_questions: 2,
        },
      },
    },
  } as never)
  getPalaceQuizQuestionsByIdsApiMock.mockResolvedValueOnce({ items: twoPalaceQuestions } as never)

  applyRemoteClientPreferences({
    freestyle_quiz_batch_scope: { 'round-pwa-batch': ['quiz-palace:2'] },
  })

  renderScopeQuizDialog({ presentation: 'page', setupDone: true, roundId: 'round-pwa-batch' })

  expect(await screen.findByTestId('pwa-freestyle-quiz-deck')).toBeTruthy()
  await waitFor(() => {
    expect(screen.getByText(/第二题：哪一个脑区与长时记忆巩固密切相关/)).toBeTruthy()
    expect(screen.getByText('0/1')).toBeTruthy()
  })
  expect(screen.queryByText('0/2')).toBeNull()
})

})
