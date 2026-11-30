import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  ClipboardCopy,
  GripHorizontal,
  GripVertical,
  RotateCcw,
  Sparkles,
} from 'lucide-react'
import { Button } from '@/shared/components/ui/button'
import { cue } from '@/shared/fx'
import { cn } from '@/shared/lib/utils'
import { EnglishLookupPanel, useEnglishLookup } from '@/modules/english-lookup/public'
import {
  exportEnglishPracticeAiPackApi,
  getEnglishPracticePassageApi,
  importEnglishPracticeAiResponseApi,
  resetEnglishPracticePassageApi,
  saveEnglishPracticeStateApi,
  updateEnglishRemediationRoundApi,
} from '../../domain/english-entity/api'
import type {
  EnglishAiPackMode,
  EnglishGradingMode,
  EnglishPassageAttempt,
  EnglishPracticePassage,
  EnglishQuestionMark,
  EnglishTextMark,
} from '../../domain/english-practice/types'
import { EnglishAiWorkbenchDrawer } from './EnglishAiWorkbenchDrawer'
import { EnglishQuestionPane } from './EnglishQuestionPane'
import { EnglishRemediationStage } from './EnglishRemediationStage'
import { InteractivePassageArticle } from './InteractivePassageArticle'

async function copyToClipboard(text: string): Promise<boolean> {
  if (!text.trim()) return false
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Fallback below.
  }
  const area = document.createElement('textarea')
  area.value = text
  area.setAttribute('readonly', 'true')
  area.style.position = 'fixed'
  area.style.left = '-9999px'
  document.body.appendChild(area)
  area.select()
  const ok = document.execCommand('copy')
  area.remove()
  return ok
}

export default function EnglishPracticeStageView() {
  const { passageId = '' } = useParams()
  const [passage, setPassage] = useState<EnglishPracticePassage | null>(null)
  const [attempt, setAttempt] = useState<EnglishPassageAttempt | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const [activeIndex, setActiveIndex] = useState(0)
  const [viewMode, setViewMode] = useState<'passage' | 'remediation'>('passage')
  const [activeRoundId, setActiveRoundId] = useState<string | null>(null)

  const [mobileTopPct, setMobileTopPct] = useState(48)
  const [desktopLeftPct, setDesktopLeftPct] = useState(55)
  const splitContainerRef = useRef<HTMLDivElement | null>(null)
  const questionPaperRef = useRef<HTMLDivElement | null>(null)

  const [aiPanelOpen, setAiPanelOpen] = useState(false)
  const [aiMode, setAiMode] = useState<EnglishAiPackMode>('both')
  const [aiMaxDrills, setAiMaxDrills] = useState(4)
  const [aiCopied, setAiCopied] = useState('')
  const [aiPasteText, setAiPasteText] = useState('')
  const [aiStatusMsg, setAiStatusMsg] = useState('')
  const [aiBusy, setAiBusy] = useState(false)

  const sessionStartRef = useRef<number>(0)
  const baseElapsedRef = useRef<number>(0)
  const lookup = useEnglishLookup({ isActive: true })

  const loadPassage = useCallback(async () => {
    if (!passageId) return
    setLoading(true)
    setError('')
    try {
      const data = await getEnglishPracticePassageApi(passageId)
      setPassage(data.passage)
      setAttempt(data.attempt)
      baseElapsedRef.current = data.attempt.elapsedMs || 0
      sessionStartRef.current = Date.now()
      const latest = data.attempt.remediationRounds[data.attempt.remediationRounds.length - 1]
      if (latest) setActiveRoundId(latest.id)
    } catch {
      setError('篇目加载失败，请返回列表重试。')
    } finally {
      setLoading(false)
    }
  }, [passageId])

  useEffect(() => {
    void loadPassage()
  }, [loadPassage])

  const currentElapsedMs = useCallback(() => {
    if (!attempt) return 0
    if (attempt.graded) return attempt.elapsedMs
    const started = sessionStartRef.current
    return baseElapsedRef.current + (started > 0 ? Math.max(0, Date.now() - started) : 0)
  }, [attempt])

  const persistAttempt = useCallback(
    async (
      nextAttempt: EnglishPassageAttempt,
      patch: Partial<{
        gradingMode: EnglishGradingMode
        graded: boolean
        answers: Record<string, string>
        elapsedMs: number
        textMarks: EnglishTextMark[]
        questionMarks: Record<string, EnglishQuestionMark>
      }>,
    ) => {
      setAttempt(nextAttempt)
      if (!passageId) return
      try {
        const res = await saveEnglishPracticeStateApi(passageId, patch)
        setAttempt(res.attempt)
      } catch {
        // Keep optimistic local state.
      }
    },
    [passageId],
  )

  const questions = useMemo(() => passage?.questions ?? [], [passage])
  const currentQuestion = questions[activeIndex] ?? null

  const revealedQuestionIds = useMemo(() => {
    const set = new Set<string>()
    if (!attempt || !passage) return set
    if (attempt.graded) {
      for (const q of passage.questions) set.add(q.id)
      return set
    }
    if (attempt.gradingMode === 'immediate') {
      for (const q of passage.questions) {
        if (attempt.answers[q.id]) set.add(q.id)
      }
    }
    return set
  }, [attempt, passage])

  const handleSelectOption = useCallback(
    (optionId: string) => {
      if (!attempt || !currentQuestion) return
      const alreadyRevealed = revealedQuestionIds.has(currentQuestion.id)
      if (attempt.graded || (attempt.gradingMode === 'immediate' && alreadyRevealed)) return

      const nextAnswers = { ...attempt.answers, [currentQuestion.id]: optionId }
      const elapsedMs = currentElapsedMs()
      const allAnswered = questions.every((q) => Boolean(nextAnswers[q.id]))
      const shouldAutoGrade = attempt.gradingMode === 'immediate' && allAnswered

      if (attempt.gradingMode === 'immediate' && questionPaperRef.current) {
        const ok = optionId.toUpperCase() === currentQuestion.answer.toUpperCase()
        cue(ok ? 'answer.correct' : 'answer.wrong', { paper: questionPaperRef.current })
      }

      const nextAttempt: EnglishPassageAttempt = {
        ...attempt,
        answers: nextAnswers,
        elapsedMs,
        graded: attempt.graded || shouldAutoGrade,
      }
      void persistAttempt(nextAttempt, {
        answers: nextAnswers,
        elapsedMs,
        graded: nextAttempt.graded,
      })

      if (
        attempt.gradingMode === 'submit_all' &&
        passage?.kind === 'cloze' &&
        activeIndex < questions.length - 1
      ) {
        setActiveIndex((idx) => Math.min(questions.length - 1, idx + 1))
      }
    },
    [
      activeIndex,
      attempt,
      currentElapsedMs,
      currentQuestion,
      passage?.kind,
      persistAttempt,
      questions,
      revealedQuestionIds,
    ],
  )

  const handleSubmitAll = useCallback(() => {
    if (!attempt || attempt.graded) return
    const elapsedMs = currentElapsedMs()
    const nextAttempt: EnglishPassageAttempt = { ...attempt, graded: true, elapsedMs }
    cue('round.complete', {})
    void persistAttempt(nextAttempt, { graded: true, elapsedMs })
  }, [attempt, currentElapsedMs, persistAttempt])

  useEffect(() => {
    if (viewMode !== 'passage' || aiPanelOpen) return
    function onKeyDown(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA') return
      if (e.key === 'ArrowLeft') {
        e.preventDefault()
        setActiveIndex((i) => Math.max(0, i - 1))
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        setActiveIndex((i) => Math.min(Math.max(0, questions.length - 1), i + 1))
      } else if (['1', '2', '3', '4'].includes(e.key) && currentQuestion) {
        const opt = currentQuestion.options[Number(e.key) - 1]
        if (opt) handleSelectOption(opt.id)
      } else if (e.key === 'Enter' && attempt && !attempt.graded) {
        if (Object.keys(attempt.answers).length === questions.length && questions.length > 0) {
          handleSubmitAll()
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [aiPanelOpen, attempt, currentQuestion, handleSelectOption, handleSubmitAll, questions.length, viewMode])

  function startSplitDrag(axis: 'vertical' | 'horizontal', e: ReactPointerEvent<HTMLDivElement>) {
    e.preventDefault()
    const container = splitContainerRef.current
    if (!container) return
    const rect = container.getBoundingClientRect()

    function onMove(ev: PointerEvent) {
      if (axis === 'vertical') {
        const pct = ((ev.clientY - rect.top) / Math.max(1, rect.height)) * 100
        setMobileTopPct(Math.max(24, Math.min(76, Math.round(pct))))
      } else {
        const pct = ((ev.clientX - rect.left) / Math.max(1, rect.width)) * 100
        setDesktopLeftPct(Math.max(30, Math.min(74, Math.round(pct))))
      }
    }
    function onUp() {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  async function handleCopyAiPack() {
    if (!passageId) return
    setAiBusy(true)
    setAiStatusMsg('')
    try {
      const pack = await exportEnglishPracticeAiPackApi(passageId, {
        mode: aiMode,
        maxDrills: aiMaxDrills,
        onlyWrongOrMarked: true,
      })
      const ok = await copyToClipboard(pack.promptText)
      setAiCopied(ok ? `已复制（含 ${pack.wrongCount} 题 · ${pack.markCount} 处标黄）` : '复制失败')
    } catch (err) {
      setAiStatusMsg(err instanceof Error ? err.message : '生成攻坚包失败')
    } finally {
      setAiBusy(false)
    }
  }

  async function handleImportAiResponse() {
    if (!passageId || !aiPasteText.trim()) return
    setAiBusy(true)
    setAiStatusMsg('')
    try {
      const res = await importEnglishPracticeAiResponseApi(passageId, aiPasteText)
      setAttempt(res.attempt)
      setAiPasteText('')
      const { attachedMarkExplanations, attachedQuestionExplanations, drillCount, roundId } = res.imported
      setAiStatusMsg(
        `已回挂 ${attachedMarkExplanations + attachedQuestionExplanations} 条专属解析，导入 ${drillCount} 道补漏题`,
      )
      if (roundId && drillCount > 0) {
        setActiveRoundId(roundId)
        setAiPanelOpen(false)
        setViewMode('remediation')
      }
    } catch (err) {
      setAiStatusMsg(err instanceof Error ? err.message : '导入解析失败，请核对 JSON')
    } finally {
      setAiBusy(false)
    }
  }

  async function handleRecordDrillResult(drillId: string, isCorrect: boolean) {
    if (!passageId || !activeRoundId) return
    try {
      const res = await updateEnglishRemediationRoundApi(passageId, activeRoundId, {
        results: { [drillId]: isCorrect },
      })
      setAttempt(res.attempt)
    } catch {
      // Non-fatal.
    }
  }

  async function handleSkipOrMasterRound(opts: { skipped?: boolean; markMastered?: boolean }) {
    if (!passageId || !activeRoundId) return
    try {
      const res = await updateEnglishRemediationRoundApi(passageId, activeRoundId, opts)
      setAttempt(res.attempt)
    } finally {
      setViewMode('passage')
    }
  }

  async function handleResetPassage() {
    if (!passageId) return
    const res = await resetEnglishPracticePassageApi(passageId)
    setAttempt(res.attempt)
    baseElapsedRef.current = 0
    sessionStartRef.current = Date.now()
    setActiveIndex(0)
    setViewMode('passage')
  }

  if (loading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center text-sm text-muted-foreground">
        正在打开篇目…
      </div>
    )
  }

  if (error || !passage || !attempt) {
    return (
      <div className="mx-auto flex max-w-xl flex-col items-center gap-3 py-16 text-center">
        <p className="text-sm text-destructive">{error || '篇目不存在'}</p>
        <Button asChild variant="outline">
          <Link to="/english/practice">返回英语刷题流</Link>
        </Button>
      </div>
    )
  }

  const activeRound =
    attempt.remediationRounds.find((r) => r.id === activeRoundId) ??
    attempt.remediationRounds[attempt.remediationRounds.length - 1] ??
    null

  return (
    <div
      className="flex h-dvh flex-col overflow-hidden bg-background"
      data-testid="english-practice-stage"
    >
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-card px-3 py-2 sm:px-4">
        <div className="flex min-w-0 items-center gap-2">
          <Link
            to="/english/practice"
            className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-background text-muted-foreground hover:text-foreground"
            aria-label="返回列表"
          >
            <ArrowLeft className="size-4" />
          </Link>
          <div className="min-w-0 truncate text-sm font-semibold text-foreground">{passage.title}</div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex rounded-lg border border-border bg-muted p-0.5 text-xs">
            <button
              type="button"
              onClick={() => void persistAttempt({ ...attempt, gradingMode: 'submit_all' }, { gradingMode: 'submit_all' })}
              className={cn(
                'rounded-md px-2.5 py-1 font-medium transition-colors',
                attempt.gradingMode === 'submit_all'
                  ? 'bg-background text-foreground shadow-xs'
                  : 'text-muted-foreground',
              )}
            >
              统一批改
            </button>
            <button
              type="button"
              onClick={() => void persistAttempt({ ...attempt, gradingMode: 'immediate' }, { gradingMode: 'immediate' })}
              className={cn(
                'rounded-md px-2.5 py-1 font-medium transition-colors',
                attempt.gradingMode === 'immediate'
                  ? 'bg-background text-foreground shadow-xs'
                  : 'text-muted-foreground',
              )}
            >
              一题一解析
            </button>
          </div>

          {activeRound ? (
            <Button
              size="sm"
              variant={viewMode === 'remediation' ? 'default' : 'outline'}
              onClick={() => setViewMode((m) => (m === 'remediation' ? 'passage' : 'remediation'))}
              className="gap-1 text-xs"
            >
              <Sparkles className="size-3.5" />
              AI · R{activeRound.roundNumber}
            </Button>
          ) : null}

          <Button
            size="sm"
            variant="outline"
            onClick={() => setAiPanelOpen((v) => !v)}
            className="gap-1 text-xs"
            data-testid="english-practice-open-ai-panel"
          >
            <ClipboardCopy className="size-3.5" />
            外部 AI 攻坚
          </Button>

          {attempt.graded ? (
            <Button size="sm" variant="ghost" onClick={() => void handleResetPassage()} className="gap-1 text-xs">
              <RotateCcw className="size-3.5" />
              二刷
            </Button>
          ) : null}
        </div>
      </header>

      {aiPanelOpen ? (
        <EnglishAiWorkbenchDrawer
          mode={aiMode}
          maxDrills={aiMaxDrills}
          copiedLabel={aiCopied}
          pasteText={aiPasteText}
          statusMessage={aiStatusMsg}
          busy={aiBusy}
          onChangeMode={setAiMode}
          onChangeMaxDrills={setAiMaxDrills}
          onCopyPack={() => void handleCopyAiPack()}
          onChangePasteText={setAiPasteText}
          onImport={() => void handleImportAiResponse()}
          onClose={() => setAiPanelOpen(false)}
        />
      ) : null}

      {viewMode === 'remediation' && activeRound ? (
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          <EnglishRemediationStage
            round={activeRound}
            onRecordResult={(drillId, ok) => void handleRecordDrillResult(drillId, ok)}
            onRequestNextRound={() => {
              setViewMode('passage')
              setAiPanelOpen(true)
            }}
            onSkipRound={() => void handleSkipOrMasterRound({ skipped: true })}
            onMarkMastered={() => void handleSkipOrMasterRound({ markMastered: true })}
            onBackToPassage={() => setViewMode('passage')}
          />
        </div>
      ) : (
        <div ref={splitContainerRef} className="relative flex min-h-0 flex-1 flex-col lg:flex-row">
          <section
            style={{ flexBasis: 'var(--ep-pane-a)' }}
            className="min-h-0 min-w-0 shrink-0 overflow-hidden bg-card/40 max-lg:w-full lg:h-full"
            data-split-article
          >
            <style>{`
              [data-split-article] { --ep-pane-a: ${mobileTopPct}%; }
              @media (min-width: 1024px) {
                [data-split-article] { --ep-pane-a: ${desktopLeftPct}%; }
              }
            `}</style>
            <InteractivePassageArticle
              passage={passage}
              activeQuestionIndex={activeIndex}
              answers={attempt.answers}
              graded={attempt.graded}
              revealedQuestionIds={revealedQuestionIds}
              textMarks={attempt.textMarks}
              onSelectQuestionByBlankNumber={(num) => {
                const idx = questions.findIndex((q) => q.number === num)
                if (idx >= 0) setActiveIndex(idx)
              }}
              onChangeTextMarks={(nextMarks) =>
                void persistAttempt({ ...attempt, textMarks: nextMarks }, { textMarks: nextMarks })
              }
              onLookupWord={(word, event) => lookup.handleTokenClick(word, event)}
            />
          </section>

          <div
            role="separator"
            aria-label="拖动调整文章与题目比例"
            onPointerDown={(e) => startSplitDrag('vertical', e)}
            className="flex h-5 shrink-0 cursor-row-resize touch-none items-center justify-center border-y border-border/80 bg-muted/80 text-muted-foreground lg:hidden"
          >
            <GripHorizontal className="size-4" />
          </div>
          <div
            role="separator"
            aria-label="拖动调整文章与题目宽度"
            onPointerDown={(e) => startSplitDrag('horizontal', e)}
            className="hidden w-3 shrink-0 cursor-col-resize touch-none items-center justify-center border-x border-border/80 bg-muted/70 text-muted-foreground hover:bg-muted lg:flex"
          >
            <GripVertical className="size-3.5" />
          </div>

          <EnglishQuestionPane
            questions={questions}
            activeIndex={activeIndex}
            attempt={attempt}
            revealedQuestionIds={revealedQuestionIds}
            paperRef={questionPaperRef}
            onSelectIndex={setActiveIndex}
            onSelectOption={handleSelectOption}
            onUpdateQuestionMark={(updater) => {
              if (!currentQuestion) return
              const existing: EnglishQuestionMark = attempt.questionMarks[currentQuestion.id] || {
                reasons: [],
                note: '',
                uncertain: false,
              }
              const nextQMarks = {
                ...attempt.questionMarks,
                [currentQuestion.id]: updater(existing),
              }
              void persistAttempt(
                { ...attempt, questionMarks: nextQMarks },
                { questionMarks: nextQMarks },
              )
            }}
            onSubmitAll={handleSubmitAll}
            onOpenAiPanel={() => setAiPanelOpen(true)}
          />
        </div>
      )}

      <EnglishLookupPanel lookup={lookup} />
    </div>
  )
}
