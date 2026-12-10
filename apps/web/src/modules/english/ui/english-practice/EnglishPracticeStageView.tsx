import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, GripHorizontal, GripVertical, RotateCcw } from 'lucide-react'
import { Button } from '@/shared/components/ui/button'
import { cue } from '@/shared/fx'
import { cn } from '@/shared/lib/utils'
import { EnglishLookupPanel, useEnglishLookup } from '@/modules/english-lookup/public'
import {
  getEnglishPracticePassageApi,
  resetEnglishPracticePassageApi,
  saveEnglishPracticeStateApi,
} from '../../domain/english-entity/api'
import type {
  EnglishGradingMode,
  EnglishPassageAttempt,
  EnglishPracticePassage,
  EnglishQuestionMark,
  EnglishTextMark,
} from '../../domain/english-practice/types'
import { EnglishQuestionPane } from './EnglishQuestionPane'
import { InteractivePassageArticle } from './InteractivePassageArticle'
import { useRouteActiveRef } from '@/shared/routing/RouteResidency'
import { useUnfinishedWork } from '@/shared/navigation/unfinishedWork'
import { useBackOr } from '@/shared/navigation/appHistory'

/** 做得最靠后那题之后的第一道空题；后面没空题就回到最早漏掉的；全做完回第 1 题。 */
function resumeQuestionIndex(questions: readonly { id: string }[], answers: Record<string, string>) {
  let frontier = -1
  questions.forEach((q, index) => {
    if (answers[q.id]) frontier = index
  })
  const after = questions.findIndex((q, index) => index > frontier && !answers[q.id])
  return Math.max(0, after >= 0 ? after : questions.findIndex((q) => !answers[q.id]))
}

export default function EnglishPracticeStageView() {
  const backToList = useBackOr('/english/practice')
  const { passageId = '' } = useParams()
  const [passage, setPassage] = useState<EnglishPracticePassage | null>(null)
  const [attempt, setAttempt] = useState<EnglishPassageAttempt | null>(null)
  // 答了几题还没交卷：离开时提醒「进度已保存」，并让这一页常驻（答案已逐题存到服务器）。
  useUnfinishedWork(attempt && !attempt.graded && passage && Object.keys(attempt.answers).length > 0 ? `英语真题 · ${passage.title}` : null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const [activeIndex, setActiveIndex] = useState(0)

  const [mobileTopPct, setMobileTopPct] = useState(48)
  const [desktopLeftPct, setDesktopLeftPct] = useState(55)
  const splitContainerRef = useRef<HTMLDivElement | null>(null)
  const questionPaperRef = useRef<HTMLDivElement | null>(null)

  // Bumped on reload/reset so late saves and loads from the previous passage are dropped.
  const epochRef = useRef(0)
  const saveQueueRef = useRef(Promise.resolve())
  const sessionStartRef = useRef<number>(0)
  const baseElapsedRef = useRef<number>(0)
  const lookup = useEnglishLookup({ isActive: true })

  const loadPassage = useCallback(async () => {
    if (!passageId) return
    const epoch = epochRef.current
    setLoading(true)
    setError('')
    try {
      const data = await getEnglishPracticePassageApi(passageId)
      if (epoch !== epochRef.current) return
      // 没交卷就回到上次做到的地方，而不是永远从第 1 题开始。
      setActiveIndex(data.attempt.graded ? 0 : resumeQuestionIndex(data.passage.questions, data.attempt.answers))
      setPassage(data.passage)
      setAttempt(data.attempt)
      baseElapsedRef.current = data.attempt.elapsedMs || 0
      sessionStartRef.current = Date.now()
    } catch {
      if (epoch === epochRef.current) setError('篇目加载失败，请返回列表重试。')
    } finally {
      if (epoch === epochRef.current) setLoading(false)
    }
  }, [passageId])

  useEffect(() => {
    epochRef.current += 1
    void loadPassage()
    return () => { epochRef.current += 1 }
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
      const epoch = epochRef.current
      const save = saveQueueRef.current.then(async () => {
        if (epoch !== epochRef.current) return false
        try {
          await saveEnglishPracticeStateApi(passageId, patch)
          return true
        } catch {
          return false
        }
      })
      saveQueueRef.current = save.then(() => undefined)
      return save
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
      const isOptionCorrect = optionId.toUpperCase() === currentQuestion.answer.toUpperCase()

      if (attempt.gradingMode === 'immediate' && questionPaperRef.current) {
        cue(isOptionCorrect ? 'answer.correct' : 'answer.wrong', { paper: questionPaperRef.current })
      }

      const nextAttempt: EnglishPassageAttempt = {
        ...attempt,
        answers: nextAnswers,
        elapsedMs,
        graded: attempt.graded || shouldAutoGrade,
      }
      void persistAttempt(nextAttempt, { answers: nextAnswers, elapsedMs, graded: nextAttempt.graded })

      if (
        attempt.gradingMode === 'submit_all' && passage?.kind === 'cloze' && activeIndex < questions.length - 1
      ) { setActiveIndex((idx) => Math.min(questions.length - 1, idx + 1)) }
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

  const routeActiveRef = useRouteActiveRef()
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (!routeActiveRef.current) return // 页面在后台常驻时不响应键盘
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
        if (Object.keys(attempt.answers).length === questions.length && questions.length > 0) { handleSubmitAll() }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [routeActiveRef, attempt, currentQuestion, handleSelectOption, handleSubmitAll, questions.length])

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

  async function handleResetPassage() {
    if (!passageId) return
    epochRef.current += 1
    await saveQueueRef.current
    const res = await resetEnglishPracticePassageApi(passageId)
    setAttempt(res.attempt)
    baseElapsedRef.current = 0
    sessionStartRef.current = Date.now()
    setActiveIndex(0)
  }

  if (loading) {
    return (<div className="flex min-h-[60vh] items-center justify-center text-sm text-muted-foreground">正在打开篇目…</div>)
  }

  if (error || !passage || !attempt) {
    return (
      <div className="mx-auto flex max-w-xl flex-col items-center gap-3 py-16 text-center">
        <p className="text-sm text-destructive">{error || '篇目不存在'}</p>
        <Button asChild variant="outline"><Link to="/english/practice">返回英语刷题流</Link></Button>
      </div>
    )
  }

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-background" data-testid="english-practice-stage" >
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-card px-3 pb-2 pt-[calc(var(--safe-top)+0.5rem)] sm:px-4">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={backToList}
            className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-background text-muted-foreground hover:text-foreground"
            aria-label="返回" title="返回上一页"
          >
            <ArrowLeft className="size-4" />
          </button>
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

          {attempt.graded ? (
            <Button size="sm" variant="ghost" onClick={() => void handleResetPassage()} className="gap-1 text-xs">
              <RotateCcw className="size-3.5" />
              二刷
            </Button>
          ) : null}
        </div>
      </header>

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
              const nextQMarks = {...attempt.questionMarks, [currentQuestion.id]: updater(existing) }
              void persistAttempt({ ...attempt, questionMarks: nextQMarks }, { questionMarks: nextQMarks })
            }}
            onSubmitAll={handleSubmitAll}
          />
        </div>

      <EnglishLookupPanel lookup={lookup} />
    </div>
  )
}
