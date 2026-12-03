import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, SlidersHorizontal, X } from 'lucide-react'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import { cn } from '@/shared/lib/utils'
import type { QuizFlowProgress, QuizFlowSession } from '../model/types'
import { questionOutcome } from '../model/visibleOrder'

type Filter = 'all' | 'open' | 'bad'

interface Cell {
  id: number
  index: number
  tone: 'ok' | 'bad' | 'open'
}

interface Group {
  palaceId: number
  title: string
  total: number
  done: number
  wrong: number
  cells: Cell[]
}

/**
 * 题单：顶部是「做题配置」（改了立即生效，题单跟着变），下面是按宫殿分组的题号格子，
 * 题号和题卡上的「第几题」一致。打开时停在当前题；点哪格就跳到哪题。
 * 手机铺满屏幕；电脑（drawer）从右侧划出。
 */
export function QuestionListSheet({
  session, progress, visible, current, questions, resumeAt, firstOpenAt, onJump, onClose,
  config, configSummary = [], configOpen = false, variant = 'phone',
}: {
  config?: ReactNode
  configSummary?: readonly string[]
  configOpen?: boolean
  variant?: 'phone' | 'drawer'

  session: QuizFlowSession
  progress: QuizFlowProgress
  visible: readonly number[]
  current: number
  questions: ReadonlyMap<number, PalaceQuizQuestion>
  resumeAt: number | null
  firstOpenAt: number | null
  onJump: (index: number) => void
  onClose: () => void
}) {
  const [filter, setFilter] = useState<Filter>('all')
  const [showConfig, setShowConfig] = useState(configOpen)
  const currentRef = useRef<HTMLButtonElement | null>(null)
  const bodyRef = useRef<HTMLDivElement | null>(null)

  const titles = useMemo(() => {
    const map = new Map<number, string>()
    session.map.subjects.forEach((s) => s.chapters.forEach((c) => c.palaces.forEach((p) => map.set(p.palace_id, p.title))))
    return map
  }, [session])

  // 题序可能在宫殿之间穿插：按宫殿第一次出现的顺序归组，格子上保留全局题号。
  const { groups, counts } = useMemo(() => {
    const byPalace = new Map<number, Group>()
    const totals = { all: visible.length, open: 0, bad: 0 }
    visible.forEach((id, index) => {
      const palaceId = session.question_palace_ids[id] ?? questions.get(id)?.palace_id ?? 0
      let group = byPalace.get(palaceId)
      if (!group) {
        group = { palaceId, title: titles.get(palaceId) ?? '其他题目', total: 0, done: 0, wrong: 0, cells: [] }
        byPalace.set(palaceId, group)
      }
      const tone = questionOutcome(progress, id)
      group.total += 1
      if (tone === 'open') totals.open += 1
      else group.done += 1
      if (tone === 'bad') {
        group.wrong += 1
        totals.bad += 1
      }
      group.cells.push({ id, index, tone })
    })
    return { groups: [...byPalace.values()], counts: totals }
  }, [progress, questions, session.question_palace_ids, titles, visible])

  const shown = useMemo(() => (filter === 'all'
    ? groups
    : groups
      .map((group) => ({ ...group, cells: group.cells.filter((cell) => cell.tone === filter) }))
      .filter((group) => group.cells.length)), [filter, groups])

  useEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0
    const node = currentRef.current
    if (node && typeof node.scrollIntoView === 'function') node.scrollIntoView({ block: 'center' })
  }, [filter])

  const filters: { key: Filter; label: string }[] = [
    { key: 'all', label: '全部' },
    { key: 'open', label: '未做' },
    { key: 'bad', label: '错题' },
  ]

  const drawer = variant === 'drawer'
  const sheet = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="题单"
      onClick={(event) => event.stopPropagation()}
      className={cn(
        'flex flex-col bg-qf-sheet text-qf-ink',
        drawer ? 'qf-m-drawer h-full w-full max-w-[520px] border-l border-qf-border shadow-[-20px_0_60px_-20px_var(--color-qf-shadow)]' : 'qf-phone-layer qf-m-sheet fixed inset-0 z-[120]',
      )}
      style={{ paddingTop: 'var(--safe-top)' }}
    >
      {/* 右侧留出位置给全局悬浮录制按钮 */}
      <header className="flex shrink-0 items-center gap-1.5 py-2 pl-2 pr-12">
        <button type="button" aria-label="关闭题单" onClick={onClose} className="flex size-9 shrink-0 items-center justify-center rounded-xl text-qf-muted">
          <X className="size-5" />
        </button>
        {filters.map((item) => (
          <button
            key={item.key}
            type="button"
            aria-pressed={filter === item.key}
            onClick={() => setFilter(item.key)}
            className={cn('h-8 rounded-full px-3 text-xs font-semibold tabular-nums', filter === item.key ? 'bg-qf-elevated text-qf-ink' : 'text-qf-muted')}
          >
            {item.label} {counts[item.key]}
          </button>
        ))}
      </header>

      {config ? (
        <section className="mx-3 mb-2 shrink-0 rounded-2xl border border-qf-border bg-qf-glass">
          <button
            type="button"
            aria-expanded={showConfig}
            onClick={() => setShowConfig((value) => !value)}
            className="flex w-full items-center gap-2 px-3 py-2.5 text-left"
          >
            <SlidersHorizontal className="size-4 shrink-0 text-qf-amber" />
            <span className="shrink-0 text-[13px] font-semibold">做题配置</span>
            <span className="min-w-0 flex-1 truncate text-[11px] text-qf-muted">{showConfig ? '改了立即生效' : configSummary.join(' · ')}</span>
            <ChevronDown className={cn('size-4 shrink-0 text-qf-muted transition', showConfig && 'rotate-180')} />
          </button>
          {showConfig ? <div className="max-h-[62vh] overflow-y-auto overscroll-contain border-t border-qf-border px-3 pb-4 pt-3">{config}</div> : null}
        </section>
      ) : null}
      <div ref={bodyRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-3">
        {shown.map((group) => (
          <section key={group.palaceId}>
            <h3 className="sticky top-0 z-10 flex items-baseline gap-2 bg-qf-sheet py-2 text-[13px] font-semibold">
              <span className="min-w-0 flex-1 truncate">{group.title}</span>
              {group.wrong ? <span className="text-[11px] tabular-nums text-qf-bad">错 {group.wrong}</span> : null}
              <span className="text-[11px] tabular-nums text-qf-muted">{group.done}/{group.total}</span>
            </h3>
            <div className={cn('grid gap-1.5 pb-2', drawer ? 'grid-cols-8' : 'grid-cols-6')}>
              {group.cells.map((cell) => (
                <button
                  key={cell.id}
                  ref={cell.index === current ? currentRef : undefined}
                  type="button"
                  aria-label={`第 ${cell.index + 1} 题${cell.tone === 'ok' ? '（已答·对）' : cell.tone === 'bad' ? '（已答·错）' : ''}`}
                  aria-current={cell.index === current ? 'true' : undefined}
                  onClick={() => onJump(cell.index)}
                  className={cn(
                    'flex h-11 items-center justify-center rounded-xl text-[13px] font-semibold tabular-nums active:scale-95',
                    cell.tone === 'ok' && 'bg-qf-ok/25 text-qf-ok',
                    cell.tone === 'bad' && 'bg-qf-bad/30 text-qf-bad',
                    cell.tone === 'open' && 'bg-qf-glass text-qf-ink-soft',
                    questions.get(cell.id)?.marked && 'ring-1 ring-qf-rose',
                    cell.index === current && 'outline outline-2 outline-offset-1 outline-qf-amber',
                  )}
                >
                  {cell.index + 1}
                </button>
              ))}
            </div>
          </section>
        ))}
        {shown.length ? null : (
          <p className="py-10 text-center text-sm text-qf-muted">{filter === 'open' ? '都做完了' : filter === 'bad' ? '还没有错题' : '这个范围里没有题'}</p>
        )}
      </div>

      <footer className="flex shrink-0 gap-2 border-t border-qf-border px-3 pt-2" style={{ paddingBottom: 'max(var(--safe-bottom), 10px)' }}>
        {firstOpenAt != null && firstOpenAt !== resumeAt ? (
          <button type="button" onClick={() => onJump(firstOpenAt)} className="h-11 flex-1 rounded-xl border border-qf-border-strong text-sm font-semibold text-qf-ink-soft">
            最早漏做 · 第 {firstOpenAt + 1} 题
          </button>
        ) : null}
        <button
          type="button"
          disabled={resumeAt == null}
          onClick={() => resumeAt != null && onJump(resumeAt)}
          className="h-11 flex-1 rounded-xl bg-qf-amber text-sm font-semibold text-qf-ink-on-accent disabled:bg-qf-glass disabled:text-qf-faint"
        >
          {resumeAt == null ? '没有未做的题' : `接着做 · 第 ${resumeAt + 1} 题`}
        </button>
      </footer>
    </div>
  )
  if (!drawer) return sheet
  return (
    <div className="qf-m-scrim fixed inset-0 z-[120] flex justify-end bg-qf-scrim" onClick={onClose} role="presentation">
      {sheet}
    </div>
  )
}
