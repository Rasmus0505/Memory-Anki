import { useQuizCoins, useQuizFeelSettings } from '@/modules/quiz/public'

/** 顶栏的金豆计数：彩蛋掉落的金豆飞到这里，数字一变就弹一下。只是装饰，不影响任何统计。 */
export function QuizFlowCoins({ compact = false }: { compact?: boolean }) {
  const coins = useQuizCoins()
  const { rewards } = useQuizFeelSettings()
  if (!rewards || coins <= 0) return null
  return (
    <span
      key={coins}
      title="金豆：答对时随机掉落的小彩蛋"
      className={`qfeel-pop inline-flex shrink-0 items-center gap-1 rounded-full bg-qf-amber/15 font-semibold tabular-nums text-qf-amber ${compact ? 'h-7 px-2 text-[11px]' : 'h-8 px-2.5 text-xs'}`}
    >
      <span aria-hidden="true" className="inline-block size-3 rounded-full qfeel-coin-dot" />
      {coins}
    </span>
  )
}
