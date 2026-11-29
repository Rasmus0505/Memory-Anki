import { History, Settings2 } from 'lucide-react'
import { Button } from '@/shared/components/ui/button'

/** Keep desktop and phone empty states connected to the same practice flows. */
export function QuizEmptyStateActions({
  onOpenHistory,
  onOpenConfig,
  onSettleAndStartNextRound,
  onOpenPalaceRangeConfig,
}: {
  onOpenHistory?: () => void
  onOpenConfig: () => void
  onSettleAndStartNextRound?: () => void
  onOpenPalaceRangeConfig?: () => void
}) {
  return (
    <div className="flex max-w-lg flex-wrap items-center justify-center gap-2">
      {onOpenHistory ? (
        <Button type="button" size="sm" onClick={onOpenHistory}>
          <History className="size-3.5" />
          历史记录与错题
        </Button>
      ) : null}
      <Button type="button" variant="outline" size="sm" onClick={onOpenConfig}>
        <Settings2 className="size-3.5" />
        调整做题设置
      </Button>
      {onSettleAndStartNextRound ? (
        <Button type="button" variant="outline" size="sm" onClick={onSettleAndStartNextRound}>
          结算并开下一轮
        </Button>
      ) : null}
      {onOpenPalaceRangeConfig ? (
        <Button type="button" variant="outline" size="sm" onClick={onOpenPalaceRangeConfig}>
          调整宫殿与章节范围
        </Button>
      ) : null}
    </div>
  )
}
