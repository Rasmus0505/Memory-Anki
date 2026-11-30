import { Flag, PanelRightOpen } from 'lucide-react'
import { Button } from '@/shared/components/ui/button'

/** 右栏收起后的窄条：展开、通关进度、待攻坚数、结束本轮。 */
export function QuizLedgerCollapsedRail({
  passedTotal,
  totalUnits,
  weakUnits,
  disabled,
  onExpand,
  onOpenEndRound,
}: {
  passedTotal: number
  totalUnits: number
  weakUnits: number
  disabled?: boolean
  onExpand: () => void
  onOpenEndRound?: () => void
}) {
  return (
    <aside
      data-testid="quiz-palace-ledger-rail"
      className="hidden lg:flex w-11 shrink-0 flex-col items-center justify-between border-l border-border/70 bg-card/45 py-2.5 px-1"
    >
      <div className="flex flex-col items-center gap-2">
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="size-8"
          aria-label="展开本轮面板"
          title="展开本轮面板"
          onClick={onExpand}
        >
          <PanelRightOpen className="size-4" />
        </Button>
        {totalUnits > 0 ? (
          <span className="font-mono text-[10.5px] font-medium tabular-nums text-muted-foreground">
            {passedTotal}/{totalUnits}
          </span>
        ) : null}
        {weakUnits > 0 ? (
          <span
            className="inline-flex size-5 items-center justify-center rounded-full bg-mark-soft font-mono text-[10px] font-semibold text-mark"
            title={`待攻坚 ${weakUnits}`}
          >
            {weakUnits}
          </span>
        ) : null}
      </div>
      {onOpenEndRound ? (
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="size-8 text-muted-foreground hover:text-foreground"
          aria-label="结束本轮"
          title="结束本轮"
          disabled={disabled}
          onClick={onOpenEndRound}
        >
          <Flag className="size-4" />
        </Button>
      ) : null}
    </aside>
  )
}
