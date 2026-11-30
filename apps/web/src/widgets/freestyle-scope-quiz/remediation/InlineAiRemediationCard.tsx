import { CheckCircle2, LoaderCircle, Sparkles, TriangleAlert } from 'lucide-react'
import { QuizQuestionAnswerSurface, type QuizRuntimeState } from '@/modules/quiz/public'
import { Button } from '@/shared/components/ui/button'
import {
  type AiRemediationPrefs,
} from '@/shared/preferences/aiRemediationPrefs'
import { QuizAiCardFrame, QuizAiMetaHeader, QuizAiTrapNote } from './QuizAiCardChrome'
import type { RemediationQuestionItem } from './remediationJsonParser'
import type {
  InlineAiBlockingState,
  InlineAiEntry,
  InlineAiPendingConfirmation,
} from './useInlineAiRemediation'

export function InlineAiBlockingBanner({
  state,
  onSkipToBackground,
  onRetry,
}: {
  state: InlineAiBlockingState
  onSkipToBackground: () => void
  onRetry?: () => void
}) {
  return (
    <div
      data-testid="inline-ai-blocking-banner"
      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-ai-border bg-ai-surface px-3.5 py-2.5 text-xs"
    >
      <div className="flex items-center gap-2 font-medium text-foreground">
        {state.error ? (
          <>
            <TriangleAlert className="size-4 text-destructive" />
            <span className="text-destructive">{state.error}</span>
          </>
        ) : (
          <>
            <LoaderCircle className="size-4 animate-spin text-ai-accent" />
            <span>正在生成 R{state.roundNumber} 补漏题…</span>
          </>
        )}
      </div>
      <div className="flex gap-1.5">
      {state.error && onRetry ? <Button type="button" size="sm" className="h-7 text-xs" onClick={onRetry}>重试生成</Button> : null}
      <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={onSkipToBackground}>
        先做下一题
      </Button>
      </div>
    </div>
  )
}

export function InlineAiRemediationSurface({
  entry,
  groupEntries,
  pendingConfirmation,
  aiPrefs,
  onToggleEscalation,
  fontScalePercent,
  comboScopeKey,
  collectingId,
  onUpdateState,
  onCollectItem,
  onSelectEntry,
  onContinueNextRound,
  onMarkDone,
  onBackToMain,
}: {
  entry: InlineAiEntry
  groupEntries: readonly InlineAiEntry[]
  pendingConfirmation: InlineAiPendingConfirmation | null
  aiPrefs: AiRemediationPrefs
  onToggleEscalation: () => void
  fontScalePercent: number
  comboScopeKey: string
  collectingId: number | null
  onUpdateState: (questionId: number, updater: (prev: QuizRuntimeState) => QuizRuntimeState) => void
  onCollectItem: (item: RemediationQuestionItem) => void
  onSelectEntry: (questionId: number) => void
  onContinueNextRound: () => void
  onMarkDone: () => void
  onBackToMain: () => void
}) {
  const currentIdx = groupEntries.findIndex((e) => e.item.id === entry.item.id)
  const allDone = groupEntries.length > 0 && groupEntries.every((e) => Boolean(e.state.resolved))
  const allPassed = allDone && groupEntries.every((e) => e.state.correct !== false)
  const hasNextInGroup = currentIdx >= 0 && currentIdx < groupEntries.length - 1

  return (
    <div data-testid="inline-ai-remediation-card" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-ai-border/70 bg-ai-surface px-3 py-2 text-xs">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-full bg-ai-accent px-2 py-0.5 font-semibold text-primary-foreground">
            <Sparkles className="size-3" />
            AI 补漏 · R{entry.roundNumber}
          </span>
          {groupEntries.length > 1 ? (
            <div className="flex items-center gap-1">
              {groupEntries.map((g, idx) => (
                <button
                  key={g.item.id}
                  type="button"
                  onClick={() => onSelectEntry(g.item.id)}
                  className={`size-6 rounded-md border font-mono text-[11px] ${
                    g.item.id === entry.item.id
                      ? 'border-ai-accent bg-ai-accent text-primary-foreground'
                      : g.state.resolved
                        ? g.state.correct === false
                          ? 'border-destructive/40 bg-danger-soft text-danger-strong'
                          : 'border-success/40 bg-success-soft text-success-strong'
                        : 'border-border bg-background text-muted-foreground'
                  }`}
                >
                  {idx + 1}
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 px-2 text-xs"
            onClick={onToggleEscalation}
          >
            {aiPrefs.escalation === 'confirm' ? '错题手动确认' : '自动直到全对'}
          </Button>
          <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={onBackToMain}>
            返回主线
          </Button>
        </div>
      </div>

      {pendingConfirmation ? (
        <div
          data-testid="inline-ai-escalation-confirm"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-mark/40 bg-mark-soft px-3.5 py-2.5 text-xs font-medium text-mark"
        >
          <span className="flex items-center gap-1.5">
            <TriangleAlert className="size-4" />
            R{pendingConfirmation.roundNumber} 仍有 {pendingConfirmation.wrongItems.length} 题未通
          </span>
          <div className="flex items-center gap-1.5">
            <Button type="button" size="sm" className="h-7 px-2.5 text-xs" onClick={onContinueNextRound}>
              继续生成 R{pendingConfirmation.roundNumber + 1}
            </Button>
            <Button type="button" size="sm" variant="outline" className="h-7 px-2.5 text-xs text-foreground" onClick={onMarkDone}>
              直接记为完成
            </Button>
          </div>
        </div>
      ) : allPassed ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-success/45 bg-success-soft px-3.5 py-2.5 text-xs font-medium text-success-strong">
          <span className="flex items-center gap-1.5">
            <CheckCircle2 className="size-4" />
            R{entry.roundNumber} 补漏全通
          </span>
          <Button type="button" size="sm" className="h-7 px-2.5 text-xs" onClick={onBackToMain}>
            继续主线
          </Button>
        </div>
      ) : null}

      <QuizAiCardFrame isAi>
        <QuizAiMetaHeader
          question={entry.item}
          isTemp
          isCollected={entry.item.remediationMeta.savedQuestionId != null}
          collecting={collectingId === entry.item.id}
          onCollect={() => onCollectItem(entry.item)}
        />
        <QuizQuestionAnswerSurface
          question={entry.item}
          state={entry.state}
          fontScalePercent={fontScalePercent}
          onStateChange={(updater) => onUpdateState(entry.item.id, updater)}
          onChoiceResolve={(optionId, isCorrect) => {
            const selectedIds = Array.isArray(optionId) ? optionId : [optionId]
            onUpdateState(entry.item.id, (prev) => ({
              ...prev,
              selectedOptionId: selectedIds[0],
              selectedOptionIds: selectedIds,
              resolved: true,
              correct: isCorrect,
            }))
          }}
          onShortAnswerSubmit={() => {
            onUpdateState(entry.item.id, (prev) => ({
              ...prev,
              shortAnswerSubmitted: true,
              resolved: true,
              correct: true,
            }))
          }}
          comboScopeKey={comboScopeKey}
        />
        <QuizAiTrapNote question={entry.item} answered={Boolean(entry.state.resolved)} />
      </QuizAiCardFrame>

      {hasNextInGroup && entry.state.resolved ? (
        <div className="flex justify-end">
          <Button
            type="button"
            size="sm"
            onClick={() => onSelectEntry(groupEntries[currentIdx + 1].item.id)}
          >
            下一道补漏题
          </Button>
        </div>
      ) : null}
    </div>
  )
}
