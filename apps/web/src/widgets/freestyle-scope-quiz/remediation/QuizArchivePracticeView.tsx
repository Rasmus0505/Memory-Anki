import { useCallback, useMemo, useRef, useState } from 'react'
import { ArrowLeft, CheckCircle2, ChevronLeft, ChevronRight, Copy, Sparkles } from 'lucide-react'
import {
  QuizQuestionInteraction,
  getQuestionTypeLabel,
  type QuizRuntimeState,
} from '@/modules/quiz/public'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import { Badge } from '@/shared/components/ui/badge'
import { Button } from '@/shared/components/ui/button'
import { Textarea } from '@/shared/components/ui/textarea'
import { toast } from '@/shared/feedback/toast'
import { cn } from '@/shared/lib/utils'
import { AttackPackConfigDialog } from '@/widgets/quiz-wrong-export/AttackPackConfigDialog'
import { useExportWrongQuestions } from '@/widgets/quiz-wrong-export/useExportWrongQuestions'
import { isAttackSourceComplete } from '@/widgets/quiz-wrong-export/attackPackBatch'
import { useRemediationSession } from './useRemediationSession'

export function QuizArchivePracticeView({
  title,
  sessionId,
  questions,
  initialMode = 'retry',
  openPackOnMount = false,
  onBack,
  onQuestionPassed,
  onAiRemediationAllPassed,
}: {
  title: string
  sessionId?: string
  questions: readonly PalaceQuizQuestion[]
  initialMode?: 'retry' | 'ai'
  /** Open the attack-pack config right away (history 「AI 攻坚」 entry). */
  openPackOnMount?: boolean
  onBack: () => void
  onQuestionPassed: (questionId: number) => void
  onAiRemediationAllPassed?: (passedSourceIds: number[]) => void
}) {
  const [tab, setTab] = useState<'retry' | 'ai'>(initialMode)
  const [retryIndex, setRetryIndex] = useState(0)
  const [retryStates, setRetryStates] = useState<Record<number, QuizRuntimeState>>({})
  const [passedIds, setPassedIds] = useState<Set<number>>(() => new Set())

  const [aiJsonText, setAiJsonText] = useState('')
  const roundId = useMemo(
    () => `archive-practice:${sessionId ?? questions.map((question) => question.id).sort((a, b) => a - b).join(',')}`,
    [questions, sessionId],
  )
  const session = useRemediationSession({
    roundId,
    cards: [],
    bindingData: null,
    mainQuestions: questions,
    fallbackPalaceId: questions[0]?.palace_id ?? null,
  })
  const aiItems = useMemo(() => session.currentRound?.items ?? [], [session.currentRound])
  const aiStates = session.allStates
  const aiIndex = session.activeIndex
  const setAiIndex = session.setActiveIndex
  const notifiedRoots = useRef(new Set<number>())
  const retryPassed = useRef(new Set<number>())
  const [packConfigOpen, setPackConfigOpen] = useState(() => Boolean(openPackOnMount) && questions.length > 0)
  const { exporting, exportWrongQuestions } = useExportWrongQuestions()

  const currentRetry = questions[retryIndex] ?? questions[0] ?? null
  const currentAi = aiItems[aiIndex] ?? aiItems[0] ?? null

  const handleRetryStateChange = useCallback(
    (questionId: number, updater: (current: QuizRuntimeState) => QuizRuntimeState) => {
      const current = retryStates[questionId] ?? {}
      const next = updater(current)
      setRetryStates((prev) => ({ ...prev, [questionId]: next }))
      if (next.resolved && next.correct === true && !retryPassed.current.has(questionId)) {
        retryPassed.current.add(questionId)
        setPassedIds((prev) => new Set([...prev, questionId]))
        onQuestionPassed(questionId)
        toast.success('重练通过，已消号')
      }
    },
    [onQuestionPassed, retryStates],
  )

  const handleCopyPromptForAi = useCallback(() => {
    if (questions.length === 0) return
    setPackConfigOpen(true)
  }, [questions.length])

  const handleImportAiJson = useCallback(() => {
    const res = session.parseDraftText(aiJsonText)
    if (res.items.length === 0) {
      toast.error(res.errors[0]?.message || '未能识别出有效题目 JSON')
      return
    }
    session.importParsedItems(res.items)
    setAiJsonText('')
    toast.success(`已导入 ${res.items.length} 道 AI 攻坚新题`)
  }, [aiJsonText, session])

  const handleAiStateChange = useCallback(
    (questionId: number, updater: (current: QuizRuntimeState) => QuizRuntimeState) => {
      const next = updater(session.allStates[questionId] ?? {})
      session.updateRemediationState(questionId, () => next)
      const nextStates = { ...session.allStates, [questionId]: next }
      const passedSourceIds = questions
        .filter((question) => !notifiedRoots.current.has(question.id)
          && !isAttackSourceComplete(question.id, session.allItems, session.allStates)
          && isAttackSourceComplete(question.id, session.allItems, nextStates))
        .map((question) => question.id)
      if (passedSourceIds.length > 0) {
        passedSourceIds.forEach((id) => notifiedRoots.current.add(id))
        onAiRemediationAllPassed?.(passedSourceIds)
        toast.success(`AI 攻坚通过，${passedSourceIds.length} 道关联错题已消号`)
      }
    },
    [questions, session, onAiRemediationAllPassed],
  )

  const aiPassedCount = useMemo(
    () => aiItems.filter((item) => aiStates[item.id]?.resolved && aiStates[item.id]?.correct === true).length,
    [aiItems, aiStates],
  )

  return (
    <div className="space-y-4">
      <div className="space-y-2.5 border-b border-border/60 pb-3">
        <div className="flex min-w-0 items-center gap-2">
          <Button type="button" size="sm" variant="ghost" className="-ml-2 shrink-0" onClick={onBack}>
            <ArrowLeft className="size-4" />
            返回
          </Button>
          <span className="min-w-0 truncate text-sm font-semibold" title={title}>{title}</span>
        </div>
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted/50 p-1" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'retry'}
            onClick={() => setTab('retry')}
            className={cn(
              'min-h-9 truncate rounded-lg px-2 text-xs font-medium transition-colors',
              tab === 'retry' ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            原题重练 {passedIds.size}/{questions.length}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'ai'}
            onClick={() => setTab('ai')}
            className={cn(
              'inline-flex min-h-9 items-center justify-center gap-1 truncate rounded-lg px-2 text-xs font-medium transition-colors',
              tab === 'ai' ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <Sparkles className="size-3.5 shrink-0" />
            AI 攻坚新题{aiItems.length > 0 ? ` ${aiPassedCount}/${aiItems.length}` : ''}
          </button>
        </div>
      </div>

      {tab === 'retry' ? (
        currentRetry ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <div className="flex items-center gap-2">
                <Badge variant="outline">{getQuestionTypeLabel(currentRetry.question_type)}</Badge>
                <span className="font-mono">
                  {retryIndex + 1} / {questions.length}
                </span>
                {passedIds.has(currentRetry.id) ? (
                  <Badge variant="success" className="gap-1">
                    <CheckCircle2 className="size-3" />
                    已消号
                  </Badge>
                ) : null}
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={retryIndex <= 0}
                  onClick={() => setRetryIndex((i) => Math.max(0, i - 1))}
                >
                  <ChevronLeft className="size-4" />
                  上一题
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={retryIndex >= questions.length - 1}
                  onClick={() => setRetryIndex((i) => Math.min(questions.length - 1, i + 1))}
                >
                  下一题
                  <ChevronRight className="size-4" />
                </Button>
              </div>
            </div>

            <div className="rounded-xl border border-border/70 bg-background/80 p-4">
              <div className="mb-3 whitespace-pre-wrap text-sm font-medium leading-relaxed">
                {currentRetry.stem}
              </div>
              <QuizQuestionInteraction
                question={currentRetry}
                state={retryStates[currentRetry.id]}
                onStateChange={(updater) => handleRetryStateChange(currentRetry.id, updater)}
              />
            </div>
          </div>
        ) : (
          <div className="py-8 text-center text-sm text-muted-foreground">没有可重练的错题</div>
        )
      ) : (
        <div className="space-y-3">
          <div className="space-y-2.5">
              <Button
                type="button"
                variant="outline"
                className="w-full justify-center"
                disabled={exporting != null || questions.length === 0}
                onClick={handleCopyPromptForAi}
              >
                <Copy className="size-4" />
                {session.batchLocked ? '复制本批攻坚包' : '复制下一批攻坚包'}
              </Button>
              <Textarea
                rows={7}
                value={aiJsonText}
                onChange={(e) => setAiJsonText(e.target.value)}
                placeholder="粘贴外部 AI 返回的 JSON"
                className="font-mono text-xs"
              />
              <Button
                type="button"
                className="w-full"
                disabled={!aiJsonText.trim()}
                onClick={handleImportAiJson}
              >
                导入新题
              </Button>
          </div>
          {session.rounds.length > 1 ? (
            <div className="flex flex-wrap gap-2">
              {session.rounds.map((round) => (
                <Button key={round.roundNumber} type="button" size="sm"
                  variant={session.activeRoundNumber === round.roundNumber ? 'default' : 'outline'}
                  onClick={() => session.setActiveRoundNumber(round.roundNumber)}>
                  第 {round.roundNumber} 轮
                </Button>
              ))}
            </div>
          ) : null}
          {currentAi ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <div className="flex items-center gap-2">
                  <Badge variant="outline">{getQuestionTypeLabel(currentAi.question_type)}</Badge>
                  <span className="font-mono">
                    {aiIndex + 1} / {aiItems.length}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={aiIndex <= 0}
                    onClick={() => setAiIndex(Math.max(0, aiIndex - 1))}
                  >
                    <ChevronLeft className="size-4" />
                    上一题
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={aiIndex >= aiItems.length - 1}
                    onClick={() => setAiIndex(Math.min(aiItems.length - 1, aiIndex + 1))}
                  >
                    下一题
                    <ChevronRight className="size-4" />
                  </Button>
                </div>
              </div>

              <div className="rounded-xl border border-primary/30 bg-primary-soft/20 p-4">
                <div className="mb-3 whitespace-pre-wrap text-sm font-medium leading-relaxed">
                  {currentAi.stem}
                </div>
                <QuizQuestionInteraction
                  question={currentAi}
                  state={aiStates[currentAi.id]}
                  onStateChange={(updater) => handleAiStateChange(currentAi.id, updater)}
                />
              </div>
            </div>
          ) : null}
        </div>
      )}

      <AttackPackConfigDialog
        open={packConfigOpen}
        onOpenChange={setPackConfigOpen}
        questionCount={session.batchLocked ? session.attackBatch?.activeSourceIds.length ?? questions.length : questions.length}
        originalTotalCount={session.attackBatch?.questionIds.length ?? questions.length}
        remainingCount={session.attackBatch ? session.attackBatch.questionIds.length - session.attackBatch.exportedIds.length : questions.length}
        batchLocked={session.batchLocked}
            onReselectBatch={session.canReselectAttackBatch ? session.reselectAttackBatch : undefined}
        roundNumber={session.nextCopyRoundNumber}
        priorRoundWrongs={session.priorRoundWrongs}
        initialStrategy={session.promptStrategy}
        copying={exporting != null}
        unitDiagnoses={[
          {
            unitId: 'archive-wrong-pack',
            unitTitle: title,
            palaceId: questions[0]?.palace_id ?? 0,
            rating: 1,
            wrongCount: questions.length,
            questionIds: questions.map((q) => q.id),
          },
        ]}
        onConfirmCopy={async (cfg) => {
          const batch = session.prepareAttackBatch(questions, cfg)
          if (!batch) {
            toast.info('全部原题已完成攻坚')
            return false
          }
          const copied = await exportWrongQuestions(
            batch.questions, 'attack-pack', { ...retryStates, ...session.allStates },
            questions[0]?.palace_id ?? null, {
              strategy: cfg.strategy,
              roundNumber: session.nextCopyRoundNumber,
              packConfig: cfg,
              priorRoundWrongs: session.priorRoundWrongs,
              unitDiagnoses: [{
                unitId: 'archive-wrong-pack',
                unitTitle: title,
                palaceId: questions[0]?.palace_id ?? 0,
                rating: 1,
                wrongCount: batch.questions.length,
                questionIds: batch.questions.map((question) => question.id),
              }],
            },
          )
          if (copied) {
            session.setPromptStrategy(cfg.strategy)
            batch.commit()
          }
          return copied
        }}
      />
    </div>
  )
}
