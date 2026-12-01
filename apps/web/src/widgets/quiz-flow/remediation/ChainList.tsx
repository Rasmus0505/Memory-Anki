import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import { cn } from '@/shared/lib/utils'
import { MAX_LEVEL, type ChainView } from './remediationModel'

const STATUS_TEXT: Record<ChainView['status'], string> = {
  needs_generation: '待出题',
  generating: 'AI 出题中',
  answering: '待你作答',
  needs_next: '待出下一级',
  cleared: '已击碎',
  maxed: 'R5 未过',
  failed: '出题失败',
  open: '进行中',
  let_go: '不补了',
  deferred: '先跳过',
  mastered: '已掌握',
}

function Stone({ state, level }: { state: 'ok' | 'bad' | 'pending' | 'empty' | 'busy'; level: number }) {
  return (
    <span
      title={`R${level}`}
      className={cn(
        'flex size-5 items-center justify-center rounded-full text-[9px] font-bold',
        state === 'ok' && 'bg-qf-ok/80 text-qf-ink-on-accent',
        state === 'bad' && 'bg-qf-bad/80 text-qf-ink-on-accent',
        state === 'pending' && 'border border-qf-amber text-qf-amber',
        state === 'busy' && 'animate-pulse border border-qf-sky text-qf-sky',
        state === 'empty' && 'border border-qf-border text-qf-faint',
      )}
    >
      {level}
    </span>
  )
}

function stones(chain: ChainView) {
  const result: { level: number; state: 'ok' | 'bad' | 'pending' | 'empty' | 'busy' }[] = []
  for (let level = 1; level <= MAX_LEVEL; level += 1) {
    const found = chain.levels.find((item) => item.level === level)
    if (found) {
      result.push({ level, state: found.answered < found.ids.length ? 'pending' : found.wrongIds.length ? 'bad' : 'ok' })
    } else if (chain.status === 'generating' && level === chain.nextLevel) {
      result.push({ level, state: 'busy' })
    } else {
      result.push({ level, state: 'empty' })
    }
  }
  return result
}

/**
 * 错题按宫殿分组：组头写清「哪座宫殿 · 第几批 · 几道」，每道错题一行：题干、所在单元、R1→R5 进度、
 * 现在的状态；悬停才出现处理按钮。
 */
export function ChainList({
  chains,
  questionOf,
  unitTitle,
  palaceTitle,
  batchLabel,
  onDispose,
  title,
  hint,
  muted = false,
}: {
  chains: ChainView[]
  questionOf: (id: number) => PalaceQuizQuestion | undefined
  unitTitle: (unitId: string) => string
  palaceTitle: (palaceId: number) => string
  /** 这条链属于哪一批（分批补漏时），没有就不显示 */
  batchLabel?: (chain: ChainView) => string | null
  onDispose: (chain: ChainView, action: 'deferred' | 'let_go' | 'mastered' | 'open') => void
  title: string
  hint?: string
  muted?: boolean
}) {
  if (!chains.length) return null
  const groups = new Map<number, ChainView[]>()
  for (const chain of chains) groups.set(chain.palaceId, [...(groups.get(chain.palaceId) ?? []), chain])
  return (
    <section className={cn('space-y-2', muted && 'opacity-80')}>
      <div className="flex items-baseline gap-2 px-1">
        <h3 className="text-xs font-semibold text-qf-ink-soft">{title}</h3>
        <span className="text-[11px] tabular-nums text-qf-faint">{chains.length} 道错题 · {groups.size} 座宫殿</span>
        {hint ? <span className="ml-auto truncate text-[11px] text-qf-faint">{hint}</span> : null}
      </div>
      {[...groups.entries()].map(([palaceId, list]) => {
        const batches = [...new Set(list.map((chain) => batchLabel?.(chain)).filter((label): label is string => Boolean(label)))]
        return (
          <div key={palaceId} data-testid="remediation-palace-group" className="overflow-hidden rounded-2xl border border-qf-border bg-qf-glass">
            <div className="flex items-center gap-2 border-b border-qf-border/70 px-3 py-1.5">
              <span className="size-1.5 shrink-0 rounded-full bg-qf-bad" />
              <span className="min-w-0 truncate text-[12.5px] font-semibold text-qf-ink">{palaceTitle(palaceId)}</span>
              {batches.map((label) => (
                <span key={label} className="shrink-0 rounded-full bg-qf-amber/15 px-1.5 py-px text-[10.5px] font-semibold text-qf-amber">{label}</span>
              ))}
              <span className="ml-auto shrink-0 text-[11px] tabular-nums text-qf-faint">{list.length} 道</span>
            </div>
            {list.map((chain) => {
              const stem = questionOf(chain.rootId)?.stem ?? '读取题目…'
              const parked = chain.status === 'deferred' || chain.status === 'let_go' || chain.status === 'mastered'
              return (
                <div key={chain.rootId} tabIndex={0} className="group flex items-center gap-3 px-3 py-2 outline-none hover:bg-qf-glass-hover focus-visible:bg-qf-glass-hover">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] text-qf-ink">{stem.replace(/\s+/g, ' ')}</p>
                    <p className="truncate text-[11px] text-qf-faint">{unitTitle(chain.unitId)}</p>
                  </div>
                  <div className="flex gap-1">
                    {stones(chain).map((stone) => <Stone key={stone.level} level={stone.level} state={stone.state} />)}
                  </div>
                  <span className={cn('w-[72px] text-right text-[11px]', chain.status === 'cleared' || chain.status === 'mastered' ? 'text-qf-ok' : chain.status === 'failed' || chain.status === 'maxed' ? 'text-qf-bad' : 'text-qf-muted')}>
                    {STATUS_TEXT[chain.status]}
                  </span>
                  <span className="hidden gap-1 group-hover:flex group-focus-within:flex">
                    {parked ? (
                      <button type="button" onClick={() => onDispose(chain, 'open')} className="rounded-md px-1.5 py-0.5 text-[11px] text-qf-sky hover:bg-qf-glass">恢复</button>
                    ) : (
                      <>
                        <button type="button" onClick={() => onDispose(chain, 'deferred')} className="rounded-md px-1.5 py-0.5 text-[11px] text-qf-muted hover:bg-qf-glass" title="挪到最后，稍后再补">先跳过</button>
                        <button type="button" onClick={() => onDispose(chain, 'let_go')} className="rounded-md px-1.5 py-0.5 text-[11px] text-qf-muted hover:bg-qf-glass" title="不再出补漏题，评分保持不变">不补了</button>
                        <button type="button" onClick={() => onDispose(chain, 'mastered')} className="rounded-md px-1.5 py-0.5 text-[11px] text-qf-ok hover:bg-qf-glass" title="记为已掌握，单元记为记得">会了</button>
                      </>
                    )}
                  </span>
                </div>
              )
            })}
          </div>
        )
      })}
    </section>
  )
}
