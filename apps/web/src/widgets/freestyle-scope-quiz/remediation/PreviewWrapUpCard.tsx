import { ArrowRight, CheckCircle2, Eye, PlusCircle, RotateCcw, SkipForward } from 'lucide-react'
import type { QuizRuntimeState } from '@/modules/quiz/public'
import { Button } from '@/shared/components/ui/button'
import { cn } from '@/shared/lib/utils'
import type { UnitPreviewCoverage } from './previewModel'
import type { RemediationQuestionItem } from './remediationJsonParser'

export interface PreviewWrapUpStats {
  total: number
  wrong: number
  coveredNodes: number
  totalNodes: number
  uncoveredNodes: number
}

export function summarizePreviewWrapUp(
  items: readonly RemediationQuestionItem[],
  states: Readonly<Record<number, QuizRuntimeState | undefined>>,
  unitIds: readonly string[],
  coverage: ReadonlyMap<string, UnitPreviewCoverage>,
): PreviewWrapUpStats {
  const wrong = items.filter((item) => states[item.id]?.resolved && states[item.id]?.correct === false).length
  let coveredNodes = 0
  let totalNodes = 0
  let uncoveredNodes = 0
  for (const uid of unitIds) {
    const cov = coverage.get(uid)
    if (!cov) continue
    coveredNodes += cov.coveredNodes
    totalNodes += cov.totalNodes
    uncoveredNodes += cov.uncoveredList.length
  }
  return { total: items.length, wrong, coveredNodes, totalNodes, uncoveredNodes }
}

/**
 * 预习做完后原地给出小结，不自动跳走：
 * 主按钮进本节真题（从真题跳来的就回刚才那题），其余是再练错题、补齐考点、预习下一节、留下回看。
 */
export function PreviewWrapUpCard({
  title,
  stats,
  returnToAnchor,
  nextSectionTitle,
  onEnterExam,
  onRetryWrong,
  onFillGaps,
  onNextSection,
  onStay,
  className,
}: {
  title: string
  stats: PreviewWrapUpStats
  returnToAnchor: boolean
  nextSectionTitle?: string | null
  onEnterExam?: () => void
  onRetryWrong?: () => void
  onFillGaps?: () => void
  onNextSection?: () => void
  onStay: () => void
  className?: string
}) {
  const perfect = stats.wrong === 0
  return (
    <section
      data-testid="preview-wrap-up"
      aria-label="预习小结"
      className={cn('ma-stamp-pop rounded-2xl border border-preview-border bg-preview-surface p-4 shadow-[var(--shadow-qf-clay-raised)]', className)}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="flex items-center gap-1.5 text-[15px] font-semibold">
            <CheckCircle2 className={cn('size-4 shrink-0', perfect ? 'text-success' : 'text-preview-accent')} />
            <span className="truncate">{title || '本节预习'}</span>
          </h3>
          <p className="mt-1 font-mono text-xs tabular-nums text-muted-foreground">
            {stats.total} 题 · {perfect ? '全对' : `错 ${stats.wrong}`}
            {stats.totalNodes > 0 ? ` · 覆盖 ${stats.coveredNodes}/${stats.totalNodes} 点` : ''}
          </p>
        </div>
      </div>

      {onEnterExam ? (
        <Button type="button" className="mt-3 w-full justify-between" onClick={onEnterExam}>
          {returnToAnchor ? '回到刚才真题' : '进入本节真题'}
          <ArrowRight className="size-4" />
        </Button>
      ) : null}

      <div className="mt-2 grid grid-cols-2 gap-2">
        {onRetryWrong && stats.wrong > 0 ? (
          <Button type="button" variant="outline" size="sm" onClick={onRetryWrong}>
            <RotateCcw className="size-3.5" />
            再练错题 {stats.wrong}
          </Button>
        ) : null}
        {onFillGaps && stats.uncoveredNodes > 0 ? (
          <Button type="button" variant="outline" size="sm" onClick={onFillGaps}>
            <PlusCircle className="size-3.5" />
            补齐 {stats.uncoveredNodes} 点
          </Button>
        ) : null}
        {onNextSection && nextSectionTitle ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="col-span-2 justify-start"
            title={`预习下一节：${nextSectionTitle}`}
            onClick={onNextSection}
          >
            <SkipForward className="size-3.5" />
            <span className="truncate">预习下一节 · {nextSectionTitle}</span>
          </Button>
        ) : null}
        <Button type="button" variant="ghost" size="sm" className="col-span-2 text-muted-foreground" onClick={onStay}>
          <Eye className="size-3.5" />
          留在这里回看
        </Button>
      </div>
    </section>
  )
}
