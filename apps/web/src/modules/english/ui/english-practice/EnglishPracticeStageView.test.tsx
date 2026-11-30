import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { DEFAULT_AI_REMEDIATION_PREFS, writeAiRemediationPrefs } from '@/shared/preferences/aiRemediationPrefs'
import EnglishPracticeStageView from './EnglishPracticeStageView'

const mocks = vi.hoisted(() => ({ get: vi.fn(), save: vi.fn(), generate: vi.fn(), reset: vi.fn() }))
vi.mock('../../domain/english-entity/api', () => ({
  getEnglishPracticePassageApi: mocks.get, saveEnglishPracticeStateApi: mocks.save,
  generateEnglishPracticeAiApi: mocks.generate, resetEnglishPracticePassageApi: mocks.reset,
  exportEnglishPracticeAiPackApi: vi.fn(), importEnglishPracticeAiResponseApi: vi.fn(),
  updateEnglishRemediationRoundApi: vi.fn(),
}))
vi.mock('@/modules/settings/public', () => ({ useSavedQuizAiConfig: () => ({ config: { options: {} } }) }))
vi.mock('@/modules/english-lookup/public', () => ({ useEnglishLookup: () => ({}), EnglishLookupPanel: () => null }))
vi.mock('@/shared/fx', () => ({ cue: vi.fn() }))
vi.mock('./InteractivePassageArticle', () => ({ InteractivePassageArticle: () => null }))
vi.mock('./EnglishAiWorkbenchDrawer', () => ({ EnglishAiWorkbenchDrawer: () => null }))
vi.mock('./EnglishQuestionPane', () => ({ EnglishQuestionPane: (props: {
  attempt: { answers: Record<string, string> }; activeIndex: number;
  onSelectOption: (id: string) => void; onSelectIndex: (index: number) => void;
}) => <div>
  <span data-testid="answers">{JSON.stringify(props.attempt.answers)}</span>
  <button onClick={() => props.onSelectOption('B')}>answer wrong</button>
  <button onClick={() => props.onSelectIndex(1)}>next question</button>
</div> }))
vi.mock('./EnglishRemediationStage', () => ({ EnglishRemediationStage: () => <div>remediation view</div> }))

function detail() {
  return {
    passage: {
      id: 'p1', title: 'Reading', kind: 'reading', paragraphs: [],
      questions: [1, 2].map((n) => ({ id: `q${n}`, answer: 'A', options: [] })),
    },
    attempt: {
      passageId: 'p1', answers: {}, textMarks: [], questionMarks: {},
      remediationRounds: [], attemptHistory: [], elapsedMs: 0,
      gradingMode: 'immediate', graded: false, mastered: false,
    },
  }
}
function mount() {
  return render(<MemoryRouter initialEntries={['/english/practice/p1']}><Routes>
    <Route path="/english/practice/:passageId" element={<EnglishPracticeStageView />} />
  </Routes></MemoryRouter>)
}

beforeEach(() => {
  vi.clearAllMocks()
  writeAiRemediationPrefs({ ...DEFAULT_AI_REMEDIATION_PREFS, mode: 'automatic' })
  mocks.get.mockResolvedValue(detail())
  mocks.save.mockResolvedValue(detail())
})

describe('English AI request lifecycle', () => {
  it('serializes consecutive wrong answers without losing current answers to an old AI response', async () => {
    let finish!: (value: unknown) => void
    mocks.generate.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    mocks.generate.mockResolvedValue({ ...detail(), imported: { drillCount: 0, attachedMarkExplanations: 0, attachedQuestionExplanations: 0 } })
    mount()
    fireEvent.click(await screen.findByText('answer wrong'))
    await waitFor(() => expect(mocks.generate).toHaveBeenCalledTimes(1))
    fireEvent.click(screen.getByText('next question'))
    fireEvent.click(screen.getByText('answer wrong'))
    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(2))
    expect(mocks.generate).toHaveBeenCalledTimes(1)
    await act(async () => finish({ ...detail(), imported: { drillCount: 0, attachedMarkExplanations: 0, attachedQuestionExplanations: 0 } }))
    await waitFor(() => expect(mocks.generate).toHaveBeenCalledTimes(2))
    expect(mocks.generate.mock.calls[0][1].questionIds).toEqual(['q1'])
    expect(mocks.generate.mock.calls[1][1].questionIds).toEqual(['q2'])
    expect(screen.getByTestId('answers').textContent).toContain('"q1":"B"')
    expect(screen.getByTestId('answers').textContent).toContain('"q2":"B"')
  })

  it('allows leaving the blocking wait without switching view on completion', async () => {
    writeAiRemediationPrefs({ triggerTiming: 'blocking' })
    let finish!: (value: unknown) => void
    mocks.generate.mockImplementation(() => new Promise((resolve) => { finish = resolve }))
    mount()
    fireEvent.click(await screen.findByText('answer wrong'))
    fireEvent.click(await screen.findByText('先做下一题'))
    const response = detail()
    await act(async () => finish({
      ...response, attempt: { ...response.attempt, remediationRounds: [{ id: 'r1', roundNumber: 1 }] },
      imported: { roundId: 'r1', drillCount: 1, attachedMarkExplanations: 0, attachedQuestionExplanations: 0 },
    }))
    expect(screen.queryByText('remediation view')).toBeNull()
    expect(screen.getByText('answer wrong')).toBeTruthy()
  })
})
