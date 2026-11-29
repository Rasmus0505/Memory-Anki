import { render } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Route, Routes, MemoryRouter } from 'react-router-dom'
import { vi } from 'vitest'
import PalaceQuizPage, { type PalaceQuizAnswerWindowProps } from '@/modules/quiz/ui/palace-quiz/PalaceQuizPage'
import { reloadQuizPracticeProgressFromStorage } from '@/modules/quiz/domain/quiz-entity/model/quizSessionProgress'
import { FreestyleScopeQuizDialog } from '@/widgets/freestyle-scope-quiz'

export const getPalaceApiMock = vi.fn()
export const getPalacesGroupedApiMock = vi.fn()
export const getPalaceEditorApiMock = vi.fn()
export const getPalaceQuizQuestionsApiMock = vi.fn()
export const getPalaceQuizQuestionsByIdsApiMock = vi.fn()
export const batchCreateChapterQuizQuestionsApiMock = vi.fn()
export const batchCreatePalaceQuizQuestionsApiMock = vi.fn()
export const batchDeletePalaceQuizQuestionsApiMock = vi.fn()
export const recordPalaceQuizChoiceAttemptApiMock = vi.fn()
export const setPalaceQuizQuestionMarkedApiMock = vi.fn()
export const resetPalaceQuizQuestionAttemptsApiMock = vi.fn()
export const listQuestionNodeBindingsApiMock = vi.fn()
export const requestPalaceShortAnswerFeedbackApiMock = vi.fn()
export const deletePalaceQuizQuestionApiMock = vi.fn()
export const dispatchGlobalFeedbackMock = vi.fn()
export const emitReviewCelebrationMock = vi.fn()
export const getSubjectsApiMock = vi.fn()
export const getSubjectTreeApiMock = vi.fn()
export const promptForAiOptionsMock = vi.fn()
export const promptForScenarioAiOptionsMock = vi.fn()
export const mindMapFramePropsMock = vi.fn()

function collectMindMapNodes(root: any): Array<{ uid: string; text: string }> {
  if (!root) return []
  const nodes: Array<{ uid: string; text: string }> = []
  const walk = (node: any, fallbackUid: string) => {
    const uid = String(node?.data?.uid ?? node?.data?.memoryAnkiId ?? fallbackUid)
    const text = String(node?.data?.text ?? '')
    nodes.push({ uid, text })
    const children = Array.isArray(node?.children) ? node.children : []
    children.forEach((child, index) => walk(child, `${uid}-${index}`))
  }
  walk(root, 'root')
  return nodes
}

vi.mock('@/modules/content/domain/palace-entity/api', () => ({
  PALACE_CATALOG_INVALIDATED_EVENT: 'memory-anki:palace-catalog-invalidated',
  getPalaceApi: (...args: unknown[]) => getPalaceApiMock(...args),
  getPalacesGroupedApi: (...args: unknown[]) => getPalacesGroupedApiMock(...args),
  getPalaceEditorApi: (...args: unknown[]) => getPalaceEditorApiMock(...args),
}))

vi.mock('@/modules/content/ui/mindmap-editor', () => ({
  MindMapEditorSurface: (props: {
    editorState?: any
    readonly?: boolean
    focusRequestNodeUid?: string | null
    focusRequestNonce?: number
    onNodeClick?: (nodes: Array<{ uid: string; text: string }>) => void
    onNodeContextMenu?: (nodes: Array<{ uid: string; text: string }>) => void
    practiceModeActive?: boolean
    reviewFxSignal?: { type?: string } | null
    syncReason?: string | null
  }) => {
    mindMapFramePropsMock(props)
    const nodes = collectMindMapNodes(props.editorState?.editor_doc?.root)
    const docRootUid = String(props.editorState?.editor_doc?.root?.data?.uid ?? '')
    return (
      <div
        data-testid="memory-lookup-mindmap"
        data-readonly={props.readonly ? 'true' : 'false'}
        data-doc-root-uid={docRootUid}
        data-root-uid={props.focusRequestNodeUid || ''}
        data-focus-nonce={String(props.focusRequestNonce ?? 0)}
        data-practice-mode={props.practiceModeActive ? 'true' : 'false'}
        data-review-fx={props.reviewFxSignal?.type || ''}
        data-sync-reason={props.syncReason || ''}
      >
        {nodes.map((node) => (
          <span
            key={node.uid}
            data-testid={`memory-node-${node.uid}`}
            onClick={() => props.onNodeClick?.([{ uid: node.uid, text: node.text }])}
            onContextMenu={(event) => {
              event.preventDefault()
              props.onNodeContextMenu?.([{ uid: node.uid, text: node.text }])
            }}
          >
            {node.text}
          </span>
        ))}
      </div>
    )
  },
}))

vi.mock('@/modules/settings/domain/ai-runtime-entity', () => ({
  useAiRunConfigDialog: () => ({
    promptForAiOptions: (...args: unknown[]) => promptForAiOptionsMock(...args),
    promptForScenarioAiOptions: (...args: unknown[]) => promptForScenarioAiOptionsMock(...args),
    aiRunConfigDialog: null,
  }),
}))

vi.mock('@/modules/quiz/domain/quiz-entity/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/modules/quiz/domain/quiz-entity/api')>()
  return {
    ...actual,
    getPalaceQuizQuestionsApi: (...args: unknown[]) => getPalaceQuizQuestionsApiMock(...args),
    getPalaceQuizQuestionsByIdsApi: (...args: unknown[]) => getPalaceQuizQuestionsByIdsApiMock(...args),
    createPalaceQuizQuestionApi: vi.fn(),
    batchCreateChapterQuizQuestionsApi: (...args: unknown[]) =>
      batchCreateChapterQuizQuestionsApiMock(...args),
    batchCreatePalaceQuizQuestionsApi: (...args: unknown[]) =>
      batchCreatePalaceQuizQuestionsApiMock(...args),
    batchDeletePalaceQuizQuestionsApi: (...args: unknown[]) =>
      batchDeletePalaceQuizQuestionsApiMock(...args),
    updatePalaceQuizQuestionApi: vi.fn(),
    deletePalaceQuizQuestionApi: (...args: unknown[]) => deletePalaceQuizQuestionApiMock(...args),
    recordPalaceQuizChoiceAttemptApi: (...args: unknown[]) =>
      recordPalaceQuizChoiceAttemptApiMock(...args),
    setPalaceQuizQuestionMarkedApi: (...args: unknown[]) =>
      setPalaceQuizQuestionMarkedApiMock(...args),
    resetPalaceQuizQuestionAttemptsApi: (...args: unknown[]) =>
      resetPalaceQuizQuestionAttemptsApiMock(...args),
    listQuestionNodeBindingsApi: (...args: unknown[]) =>
      listQuestionNodeBindingsApiMock(...args),
    listPalaceQuizNodeBindingsApi: vi.fn(async () => ({ items: [] })),
    listPalaceUnitPassStatesApi: vi.fn(async () => ({ items: [] })),
    requestPalaceShortAnswerFeedbackApi: (...args: unknown[]) =>
      requestPalaceShortAnswerFeedbackApiMock(...args),
  }
})

vi.mock('@/modules/content/domain/knowledge-entity/api', () => ({
  getSubjectsApi: (...args: unknown[]) => getSubjectsApiMock(...args),
  getSubjectTreeApi: (...args: unknown[]) => getSubjectTreeApiMock(...args),
}))

vi.mock('@/shared/feedback/globalFeedbackModel', () => ({
  dispatchGlobalFeedback: (...args: unknown[]) => dispatchGlobalFeedbackMock(...args),
}))

vi.mock('@/shared/components/celebration', async () => {
  const actual = await vi.importActual<typeof import('@/shared/components/celebration')>(
    '@/shared/components/celebration',
  )
  return {
    ...actual,
    emitReviewCelebration: (...args: unknown[]) => emitReviewCelebrationMock(...args),
  }
})

export const palaceResponse = {
  id: 1,
  title: '细胞生物学宫殿',
  primary_chapter_id: 1,
  primary_chapter: { id: 1, name: '第三章', subject_id: 2, parent_id: null },
  segments: [
    { id: 21, palace_id: 1, name: '细胞核学习组', display_name: '细胞核学习组', color: '#14b8a6', node_count: 1, sort_order: 0, is_virtual_default: false },
  ],
  chapters: [
    {
      id: 1,
      name: '第三章',
      subject_id: 2,
      parent_id: null,
      is_explicit: true,
      subject: { id: 2, name: '生物' },
    },
  ],
}

export const palaceLookupGroupedResponse = {
  groups: [],
  ungrouped: [],
  subjects: [
    {
      subject: { id: 2, name: '生物', color: '#22c55e' },
      chapter_groups: [
        {
          source_chapter: { id: 1, name: '第三章', subject_id: 2, parent_id: null },
          palaces: [
            {
              id: 1,
              title: '细胞生物学宫殿',
              resolved_title: '细胞生物学宫殿',
              description: '',
              mastered: false,
              created_at: '2026-06-12T00:00:00',
              next_review_at: null,
              has_due_review: false,
              current_review_schedule_id: null,
              review_stage_total: 0,
              review_stage_completed: 0,
              review_stage_progress: 0,
              stage_labels: [],
              review_stages: [],
              title_mode: 'sync',
              manual_title: '',
              grouping_mode: 'auto',
              manual_group_chapter_id: null,
              binding_status: 'ok',
              primary_chapter_id: 1,
              primary_chapter: { id: 1, name: '第三章', subject_id: 2, parent_id: null },
              resolved_subject: { id: 2, name: '生物', color: '#22c55e' },
              resolved_parent_chapter: null,
              group_id: null,
              group_sort_order: 0,
              chapters: palaceResponse.chapters,
              segments: palaceResponse.segments,
            },
            {
              id: 2,
              title: '遗传学宫殿',
              resolved_title: '遗传学宫殿',
              description: '',
              mastered: false,
              created_at: '2026-06-12T00:00:00',
              next_review_at: null,
              has_due_review: false,
              current_review_schedule_id: null,
              review_stage_total: 0,
              review_stage_completed: 0,
              review_stage_progress: 0,
              stage_labels: [],
              review_stages: [],
              title_mode: 'sync',
              manual_title: '',
              grouping_mode: 'auto',
              manual_group_chapter_id: null,
              binding_status: 'ok',
              primary_chapter_id: 2,
              primary_chapter: { id: 2, name: '第四章', subject_id: 2, parent_id: null },
              resolved_subject: { id: 2, name: '生物', color: '#22c55e' },
              resolved_parent_chapter: null,
              group_id: null,
              group_sort_order: 0,
              chapters: [{ ...palaceResponse.chapters[0], id: 2, name: '第四章' }],
              segments: [],
              mini_palaces: [],
            },
          ],
        },
      ],
      ungrouped_palaces: [],
    },
  ],
}

export function buildPalaceEditorResponse(palaceId = 1) {
  return {
    palace: {
      id: palaceId,
      title: palaceId === 1 ? '细胞生物学宫殿' : '遗传学宫殿',
    },
    editor_doc: {
      root: {
        data: {
          uid: `root-${palaceId}`,
          text: palaceId === 1 ? '细胞生物学宫殿' : '遗传学宫殿',
        },
        children: [
          {
            data: {
              uid: `child-${palaceId}`,
              text: palaceId === 1 ? '细胞核知识点' : '遗传因子知识点',
            },
            children: [
              {
                data: {
                  uid: `grandchild-${palaceId}`,
                  text: palaceId === 1 ? '染色体线索' : '分离定律线索',
                },
                children: [],
              },
            ],
          },
        ],
      },
    },
    editor_config: {},
    editor_local_config: {},
    lang: 'zh',
    editor_fingerprint: `palace-${palaceId}`,
  }
}

export const baseQuestions = [
  {
    id: 11,
    palace_id: 1,
    question_type: 'multiple_choice' as const,
    stem: '细胞的控制中心是？',
    options: [
      { id: 'A', text: '细胞膜' },
      { id: 'B', text: '细胞核' },
    ],
    answer_payload: { correct_option_id: 'B' },
    analysis: '细胞核控制细胞活动。',
    mini_palace_id: null,
    origin_question_id: null,
    mini_palace: null,
    source_meta: {
      source_kind: 'image_batch',
      page_numbers: null,
      image_names: ['question.png', 'answer.png'],
      extra_prompt: '只要本节的',
      secondary_review_enabled: false,
      ai_call_log_id: 'log-image-source',
      generated_at: '2026-06-12T00:00:00',
      generation_mode: 'image_batch',
    },
    sort_order: 1,
    correct_count: 2,
    incorrect_count: 1,
    attempt_count: 3,
    created_at: '2026-06-12T00:00:00',
    updated_at: '2026-06-12T00:00:00',
  },
  {
    id: 12,
    palace_id: 1,
    question_type: 'short_answer' as const,
    stem: '简述有丝分裂的意义。',
    options: [],
    answer_payload: { reference_answer: '保证遗传信息稳定传递。' },
    analysis: '核心在于遗传物质平均分配。',
    mini_palace_id: null,
    origin_question_id: null,
    mini_palace: null,
    source_meta: {
      source_kind: 'manual',
      page_numbers: null,
      image_names: null,
      extra_prompt: '',
      ai_call_log_id: null,
      generated_at: '2026-06-12T00:00:00',
      generation_mode: 'manual',
    },
    sort_order: 2,
    correct_count: 0,
    incorrect_count: 0,
    attempt_count: 0,
    created_at: '2026-06-12T00:00:00',
    updated_at: '2026-06-12T00:00:00',
  },
  {
    id: 13,
    palace_id: 1,
    question_type: 'multiple_choice' as const,
    stem: '细胞核的主要作用是什么？',
    options: [
      { id: 'A', text: '控制细胞活动' },
      { id: 'B', text: '提供能量' },
    ],
    answer_payload: { correct_option_id: 'A' },
    analysis: '细胞核储存遗传物质并控制细胞活动。',
    mini_palace_id: null,
    origin_question_id: 11,
    mini_palace: null,
    source_meta: {
      source_kind: 'manual',
      page_numbers: null,
      image_names: null,
      extra_prompt: '',
      ai_call_log_id: null,
      generated_at: '2026-06-12T00:00:00',
      generation_mode: 'manual',
    },
    segment_ids: [21],
    sort_order: 3,
    correct_count: 0,
    incorrect_count: 0,
    attempt_count: 0,
    created_at: '2026-06-12T00:00:00',
    updated_at: '2026-06-12T00:00:00',
  },
]

const TestAnswerWindow = (props: PalaceQuizAnswerWindowProps) => (
  <FreestyleScopeQuizDialog
    source="questions"
    open={props.open}
    onOpenChange={(open) => { if (!open) props.onClose() }}
    questionSet={{
      palaceId: props.palaceId,
      questionIds: props.questionIds,
      initialQuestionId: props.initialQuestionId,
      onQuestionNavigate: props.onQuestionNavigate,
      onQuestionDeleted: props.onQuestionDeleted,
    }}
  />
)

export function renderPage(
  initialEntry = '/palaces/1/quiz',
  routePath = '/palaces/:id/quiz',
) {
  // 真实 AppProviders 在根部挂了 QueryClientProvider；宫殿目录查询需要它.
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path={routePath} element={<PalaceQuizPage AnswerWindow={TestAnswerWindow} />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

export function setupPalaceQuizPageTest() {
  vi.clearAllMocks()
  vi.stubGlobal('confirm', vi.fn(() => true))
  window.localStorage.clear()
  // The shared 做题 ledger also lives in module memory; clearing storage alone
  // would leak the previous test's answered questions into the next one.
  reloadQuizPracticeProgressFromStorage()
  getPalaceApiMock.mockResolvedValue(palaceResponse)
  getPalacesGroupedApiMock.mockResolvedValue(palaceLookupGroupedResponse)
  getPalaceEditorApiMock.mockImplementation(async (palaceId: number) =>
    buildPalaceEditorResponse(palaceId),
  )
  getPalaceQuizQuestionsApiMock.mockResolvedValue({ items: baseQuestions })
  getPalaceQuizQuestionsByIdsApiMock.mockImplementation(async (ids: number[]) => ({
    items: baseQuestions.filter((question) => ids.includes(question.id)),
  }))
  listQuestionNodeBindingsApiMock.mockResolvedValue({ items: [], item_count: 0, question_id: 0 })
  batchCreateChapterQuizQuestionsApiMock.mockResolvedValue({ items: [] })
  batchCreatePalaceQuizQuestionsApiMock.mockResolvedValue({ items: [] })
  batchDeletePalaceQuizQuestionsApiMock.mockResolvedValue({ ok: true, deleted_count: 0 })
  deletePalaceQuizQuestionApiMock.mockResolvedValue({ ok: true })
  getSubjectsApiMock.mockResolvedValue([{ id: 2, name: '生物' }])
  getSubjectTreeApiMock.mockResolvedValue({
    subject: { id: 2, name: '生物' },
    chapters: [
      {
        id: 1,
        name: '第三章',
        subject_id: 2,
        parent_id: null,
        children: [
          {
            id: 101,
            name: '第二节',
            subject_id: 2,
            parent_id: 1,
            children: [],
          },
        ],
      },
      // Palace 2's primary chapter: the directory tree places a palace under its
      // chapter, so the chapter tree and `/palaces/grouped` must agree.
      {
        id: 2,
        name: '第四章',
        subject_id: 2,
        parent_id: null,
        children: [],
      },
    ],
  })
  promptForAiOptionsMock.mockResolvedValue({})
  promptForScenarioAiOptionsMock.mockImplementation(
    (request: { entries?: Array<{ scenarioKey: string }> }) =>
      Object.fromEntries((request.entries || []).map((entry) => [entry.scenarioKey, {}])),
  )
  setPalaceQuizQuestionMarkedApiMock.mockResolvedValue({
    item: baseQuestions[0],
  })
  recordPalaceQuizChoiceAttemptApiMock.mockResolvedValue({
    question: {
      ...baseQuestions[0],
      correct_count: 3,
      incorrect_count: 1,
      attempt_count: 4,
    },
    selected_option_id: 'B',
    is_correct: true,
  })
  resetPalaceQuizQuestionAttemptsApiMock.mockResolvedValue({ ok: true, reset_count: 1 })
  requestPalaceShortAnswerFeedbackApiMock.mockResolvedValue({
    question_id: 12,
    feedback_text: '你的答案方向是对的，还可以补充遗传稳定性。',
    ai_call_log_id: 'log-12',
  })
}
