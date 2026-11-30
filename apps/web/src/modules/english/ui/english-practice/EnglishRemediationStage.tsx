import { useEffect, useRef, useState } from 'react'
import { CheckCircle2, LoaderCircle, Sparkles, XCircle } from 'lucide-react'
import { Button } from '@/shared/components/ui/button'
import { cue } from '@/shared/fx'
import {
  AI_REMEDIATION_MAX_AUTO_ROUND,
  useAiRemediationPrefs,
} from '@/shared/preferences/aiRemediationPrefs'
import { cn } from '@/shared/lib/utils'
import type {
  EnglishRemediationDrill,
  EnglishRemediationRound,
} from '../../domain/english-practice/types'
import { EnglishDrillBody } from './EnglishRemediationDrills'

interface EnglishRemediationStageProps {
  round: EnglishRemediationRound
  generatingNextRound?: boolean
  onRecordResult: (drillId: string, isCorrect: boolean) => void
  onRequestNextRound: () => void
  onSkipRound: () => void
  onMarkMastered: () => void
  onBackToPassage: () => void
}

function drillTypeLabel(type: EnglishRemediationDrill['type']): string {
  switch (type) {
    case 'span_select':
      return '句内点选'
    case 'matching':
      return '连线匹配'
    case 'categorization':
      return '分桶归类'
    case 'ordering':
      return '脉络排序'
    case 'statement_set':
      return '极速连判'
    case 'cloze_choice':
      return '词卡填空'
    default:
      return '微单选'
  }
}

export function EnglishRemediationStage({
  round,
  generatingNextRound = false,
  onRecordResult,
  onRequestNextRound,
  onSkipRound,
  onMarkMastered,
  onBackToPassage,
}: EnglishRemediationStageProps) {
  const [aiPrefs, updateAiPrefs] = useAiRemediationPrefs()
  const [currentIndex, setCurrentIndex] = useState(0)
  const cardRef = useRef<HTMLDivElement | null>(null)
  const autoEscalatedRoundIdRef = useRef<string | null>(null)
  const drills = round.drills
  const currentDrill = drills[currentIndex] ?? null

  const answeredCount = drills.filter((d) => round.results[d.id] !== undefined).length
  const passedCount = drills.filter((d) => round.results[d.id] === true).length
  const allDone = drills.length > 0 && answeredCount === drills.length
  const allPassed = drills.length > 0 && passedCount === drills.length

  useEffect(() => {
    setCurrentIndex(0)
  }, [round.id])

  useEffect(() => {
    if (!allDone || allPassed) {
      if (autoEscalatedRoundIdRef.current === round.id) {
        autoEscalatedRoundIdRef.current = null
      }
      return
    }
    if (
      aiPrefs.mode !== 'automatic'
      || aiPrefs.escalation !== 'until_all_correct'
      || round.roundNumber >= AI_REMEDIATION_MAX_AUTO_ROUND
      || generatingNextRound
      || round.passed || round.skipped
    ) {
      return
    }
    if (autoEscalatedRoundIdRef.current === round.id) return
    autoEscalatedRoundIdRef.current = round.id
    onRequestNextRound()
  }, [
    aiPrefs.escalation,
    aiPrefs.mode,
    allDone,
    allPassed,
    generatingNextRound,
    onRequestNextRound,
    round.id,
    round.roundNumber,
    round.passed,
    round.skipped,
  ])

  function emitResult(drillId: string, isCorrect: boolean) {
    if (cardRef.current) {
      cue(isCorrect ? 'answer.correct' : 'answer.wrong', { paper: cardRef.current })
    }
    onRecordResult(drillId, isCorrect)
    const nextAnswered = answeredCount + (round.results[drillId] === undefined ? 1 : 0)
    const nextPassed = passedCount + Number(isCorrect) - Number(round.results[drillId] === true)
    if (nextAnswered === drills.length && nextPassed === drills.length) {
      cue('round.complete', {})
    }
  }

  if (!currentDrill) {
    return (
      <div className="rounded-2xl border border-ai-border bg-ai-surface p-6 text-center">
        <p className="text-sm text-muted-foreground">本轮暂无补漏题。</p>
        <Button variant="outline" className="mt-3" onClick={onBackToPassage}>
          返回原文
        </Button>
      </div>
    )
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4" data-testid="english-remediation-stage">
      {/* Header rail */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-ai-border/70 bg-ai-surface px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-full bg-ai-accent px-2.5 py-0.5 text-xs font-semibold text-primary-foreground">
            <Sparkles className="size-3.5" />
            AI · {currentDrill.stage}
          </span>
          <span className="rounded-md bg-ai-accent-soft px-2 py-0.5 text-xs font-medium text-ai-accent">
            {drillTypeLabel(currentDrill.type)}
          </span>
          <span className="text-xs tabular-nums text-muted-foreground">
            {currentIndex + 1} / {drills.length}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          {drills.map((d, idx) => {
            const res = round.results[d.id]
            return (
              <button
                key={d.id}
                type="button"
                onClick={() => setCurrentIndex(idx)}
                className={cn(
                  'size-7 rounded-lg border text-xs font-medium tabular-nums transition-colors',
                  idx === currentIndex
                    ? 'border-ai-accent bg-ai-accent text-primary-foreground'
                    : res === true
                      ? 'border-success/40 bg-success-soft text-success-strong'
                      : res === false
                        ? 'border-destructive/40 bg-danger-soft text-danger-strong'
                        : 'border-border bg-background text-muted-foreground',
                )}
              >
                {idx + 1}
              </button>
            )
          })}
          {aiPrefs.mode === 'automatic' ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 gap-1 px-2 text-xs"
              onClick={() => updateAiPrefs({
                escalation: aiPrefs.escalation === 'confirm' ? 'until_all_correct' : 'confirm',
              })}
            >
              <Sparkles className="size-3" />
              {aiPrefs.escalation === 'confirm' ? '错题手动确认' : '自动直到全对'}
            </Button>
          ) : null}
          <Button variant="ghost" size="sm" onClick={onBackToPassage}>
            回原文
          </Button>
        </div>
      </div>

      {/* Active drill card */}
      <div ref={cardRef} className="rounded-2xl border border-ai-border/70 bg-card p-5 shadow-soft">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display text-lg font-semibold text-foreground">{currentDrill.title}</h3>
          <div className="flex gap-1">
            {currentDrill.targetLayers.map((layer) => (
              <span
                key={layer}
                className="rounded bg-ai-accent-soft px-1.5 py-0.5 font-mono text-[11px] font-medium text-ai-accent"
              >
                {layer}
              </span>
            ))}
          </div>
        </div>

        {currentDrill.prompt ? (
          <p className="mt-1.5 text-sm text-muted-foreground">{currentDrill.prompt}</p>
        ) : null}

        {currentDrill.passage ? (
          <blockquote className="mt-3 rounded-xl border border-border/70 bg-background p-4 text-[0.98rem] leading-7 text-foreground">
            {currentDrill.passage}
          </blockquote>
        ) : null}

        <div className="mt-4">
          <EnglishDrillBody
            key={`${round.id}-${currentDrill.id}`}
            drill={currentDrill}
            recordedResult={round.results[currentDrill.id]}
            onResolve={(ok) => emitResult(currentDrill.id, ok)}
          />
        </div>

        {round.results[currentDrill.id] !== undefined && currentDrill.explanation ? (
          <div
            className={cn(
              'mt-4 rounded-xl border px-3.5 py-2.5 text-sm',
              round.results[currentDrill.id]
                ? 'border-success/30 bg-success-soft/60 text-foreground'
                : 'border-destructive/30 bg-danger-soft/60 text-foreground',
            )}
          >
            {currentDrill.explanation}
          </div>
        ) : null}

        <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
          <Button
            variant="outline"
            size="sm"
            disabled={currentIndex === 0}
            onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
          >
            上一题
          </Button>
          {currentIndex < drills.length - 1 ? (
            <Button
              size="sm"
              onClick={() => setCurrentIndex((i) => Math.min(drills.length - 1, i + 1))}
            >
              下一题
            </Button>
          ) : null}
        </div>
      </div>

      {/* Round completion bar */}
      {allDone ? (
        <div
          className={cn(
            'flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 shadow-soft',
            allPassed ? 'border-success/40 bg-success-soft/70' : 'border-warning/40 bg-warning-soft/70',
          )}
          data-testid="english-remediation-summary"
        >
          <div className="flex items-center gap-2 text-sm font-medium text-foreground">
            {allPassed ? (
              <>
                <CheckCircle2 className="size-5 text-success-strong" />
                <span>本轮 {passedCount}/{drills.length} 全对 · 已当天翻盘并沉淀卡点回访</span>
              </>
            ) : (
              <>
                <XCircle className="size-5 text-warning-strong" />
                <span>本轮通过 {passedCount}/{drills.length} · 还有未过卡点</span>
              </>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {allPassed ? (
              <Button size="sm" onClick={onBackToPassage}>
                回到原文收工
              </Button>
            ) : (
              <>
                <Button size="sm" disabled={generatingNextRound} onClick={onRequestNextRound} className="gap-1">
                  {generatingNextRound ? (
                    <>
                      <LoaderCircle className="size-3.5 animate-spin" />
                      正在生成 R{round.roundNumber + 1}…
                    </>
                  ) : (
                    `继续下一轮 R${round.roundNumber + 1}`
                  )}
                </Button>
                <Button variant="outline" size="sm" onClick={onSkipRound}>
                  放过本批
                </Button>
                <Button variant="ghost" size="sm" onClick={onMarkMastered}>
                  标已掌握
                </Button>
              </>
            )}
          </div>
        </div>
      ) : null}
    </div>
  )
}
