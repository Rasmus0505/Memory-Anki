import { useEffect, useMemo, useState } from 'react'
import { Check, ChevronLeft, ChevronRight, Search, SquareCheckBig, X } from 'lucide-react'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import { cn } from '@/shared/lib/utils'
import { chainActions, RowMenu, Stone, stones, STATUS_TEXT, type ChainAction } from './ChainList'
import { isChainOpen, type ChainView } from './remediationModel'

type Scope = 'batch' | 'later' | 'done' | 'all'

const PAGE_SIZES = [10, 20, 50] as const

/** 状态 → 颜色（左侧色条 + 状态胶囊）。 */
function toneOf(status: ChainView['status']) {
  if (status === 'cleared' || status === 'mastered') return 'ok'
  if (status === 'failed' || status === 'maxed') return 'bad'
  if (status === 'answering' || status === 'needs_next') return 'amber'
  if (status === 'generating') return 'sky'
  if (status === 'deferred' || status === 'let_go') return 'muted'
  return 'base'
}
const BAR: Record<string, string> = { ok: 'bg-qf-ok', bad: 'bg-qf-bad', amber: 'bg-qf-amber', sky: 'bg-qf-sky', muted: 'bg-qf-border-strong', base: 'bg-qf-faint/60' }
const PILL: Record<string, string> = {
  ok: 'bg-qf-ok/15 text-qf-ok', bad: 'bg-qf-bad/15 text-qf-bad', amber: 'bg-qf-amber/15 text-qf-amber',
  sky: 'bg-qf-sky/15 text-qf-sky', muted: 'bg-qf-glass-hover text-qf-faint', base: 'bg-qf-glass-hover text-qf-muted',
}

/** 页码：首尾 + 当前前后各一页，中间用省略号。 */
function pageList(current: number, total: number): (number | '…')[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1)
  const set = new Set([1, total, current - 1, current, current + 1].filter((p) => p >= 1 && p <= total))
  const sorted = [...set].sort((a, b) => a - b)
  const out: (number | '…')[] = []
  sorted.forEach((page, index) => {
    if (index && page - sorted[index - 1] > 1) out.push('…')
    out.push(page)
  })
  return out
}

/**
 * 错题浏览器：顶部切「本批 / 后续 / 已处理 / 全部」，再按状态、宫殿筛选或搜题干；分页显示。
 * 每行一道错题：左侧状态色条，题干一行，下面是宫殿 · 单元 · 批次；右侧 R1→R5 进度和状态；悬停出处理按钮。
 */
export function ChainBrowser({
  chains,
  batchChains,
  batched,
  batchNumber,
  questionOf,
  unitTitle,
  palaceTitle,
  batchLabel,
  onDispose,
  selected,
  onToggleSelect,
  onToggle,
}: {
  chains: ChainView[]
  batchChains: ChainView[]
  batched: boolean
  batchNumber: number
  questionOf: (id: number) => PalaceQuizQuestion | undefined
  unitTitle: (unitId: string) => string
  palaceTitle: (palaceId: number) => string
  batchLabel?: (chain: ChainView) => string | null
  onDispose: (chain: ChainView, action: ChainAction) => void
  selected: ReadonlySet<number> | null
  /** 打开 / 关闭多选 */
  onToggleSelect: () => void
  onToggle: (rootIds: number[]) => void
}) {
  const inBatch = useMemo(() => new Set(batchChains.map((chain) => chain.rootId)), [batchChains])
  const scopes = useMemo(() => {
    const later = chains.filter((chain) => !inBatch.has(chain.rootId) && isChainOpen(chain))
    const done = chains.filter((chain) => !isChainOpen(chain))
    const list: { key: Scope; label: string; items: ChainView[] }[] = batched
      ? [
          { key: 'batch', label: `第 ${batchNumber} 批`, items: batchChains },
          { key: 'later', label: '后续批次', items: later },
          { key: 'done', label: '已处理', items: done },
          { key: 'all', label: '全部', items: chains },
        ]
      : [
          { key: 'batch', label: '待补', items: chains.filter(isChainOpen) },
          { key: 'done', label: '已处理', items: done },
          { key: 'all', label: '全部', items: chains },
        ]
    return list
  }, [batchChains, batchNumber, batched, chains, inBatch])

  const [scope, setScope] = useState<Scope>('batch')
  const [status, setStatus] = useState<ChainView['status'] | 'any'>('any')
  const [palace, setPalace] = useState<number | 'any'>('any')
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState<number>(PAGE_SIZES[0])

  // 当前分区空了（比如这一批补完）就自动跳到有题的分区。
  const scoped = scopes.find((item) => item.key === scope) ?? scopes[0]
  useEffect(() => {
    if (scoped.items.length) return
    const next = scopes.find((item) => item.items.length)
    if (next && next.key !== scope) setScope(next.key)
  }, [scope, scoped.items.length, scopes])

  const statusCounts = useMemo(() => {
    const counts = new Map<ChainView['status'], number>()
    scoped.items.forEach((chain) => counts.set(chain.status, (counts.get(chain.status) ?? 0) + 1))
    return [...counts.entries()]
  }, [scoped.items])
  const palaceCounts = useMemo(() => {
    const counts = new Map<number, number>()
    scoped.items.forEach((chain) => counts.set(chain.palaceId, (counts.get(chain.palaceId) ?? 0) + 1))
    return [...counts.entries()]
  }, [scoped.items])

  const needle = query.trim().toLowerCase()
  const filtered = useMemo(() => scoped.items.filter((chain) => {
    if (status !== 'any' && chain.status !== status) return false
    if (palace !== 'any' && chain.palaceId !== palace) return false
    if (!needle) return true
    const text = `${questionOf(chain.rootId)?.stem ?? ''} ${unitTitle(chain.unitId)} ${palaceTitle(chain.palaceId)}`.toLowerCase()
    return text.includes(needle)
  }), [needle, palace, palaceTitle, questionOf, scoped.items, status, unitTitle])

  // 换了筛选条件就回第 1 页；筛选项在新分区里不存在时清掉。
  useEffect(() => setPage(1), [scope, status, palace, needle, pageSize])
  useEffect(() => {
    if (status !== 'any' && !statusCounts.some(([key]) => key === status)) setStatus('any')
    if (palace !== 'any' && !palaceCounts.some(([key]) => key === palace)) setPalace('any')
  }, [palace, palaceCounts, status, statusCounts])

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const rows = filtered.slice((safePage - 1) * pageSize, safePage * pageSize)
  const filtering = status !== 'any' || palace !== 'any' || needle.length > 0
  const pageAllOn = selected != null && rows.length > 0 && rows.every((chain) => selected.has(chain.rootId))

  if (!chains.length) return null

  return (
    <section data-testid="remediation-chain-browser" className="rounded-3xl border border-qf-border bg-qf-sheet/60">
      {/* 分区 */}
      <div className="flex flex-wrap items-center gap-2 border-b border-qf-border/70 px-3 pb-2 pt-3">
        <div role="tablist" aria-label="错题分区" className="flex gap-1 rounded-xl bg-qf-glass p-1">
          {scopes.map((item) => (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={scoped.key === item.key}
              disabled={!item.items.length && item.key !== 'all'}
              onClick={() => setScope(item.key)}
              className={cn(
                'flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] transition disabled:opacity-35',
                scoped.key === item.key ? 'bg-qf-elevated font-semibold text-qf-ink shadow-[inset_0_1px_0_var(--color-qf-highlight)]' : 'text-qf-muted hover:text-qf-ink',
              )}
            >
              {item.label}
              <span className={cn('rounded-full px-1.5 text-[10.5px] tabular-nums', scoped.key === item.key ? 'bg-qf-amber/20 text-qf-amber' : 'bg-qf-glass-hover text-qf-faint')}>{item.items.length}</span>
            </button>
          ))}
        </div>
        <label className="ml-auto flex min-w-[180px] flex-1 items-center gap-1.5 rounded-xl border border-qf-border bg-qf-glass px-2.5 py-1.5 sm:max-w-[260px]">
          <Search className="size-3.5 shrink-0 text-qf-faint" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜题干 / 单元 / 宫殿"
            aria-label="搜索错题"
            className="min-w-0 flex-1 bg-transparent text-[13px] text-qf-ink outline-none placeholder:text-qf-faint"
          />
          {query ? <button type="button" aria-label="清空搜索" onClick={() => setQuery('')} className="text-qf-faint hover:text-qf-ink"><X className="size-3.5" /></button> : null}
        </label>
        <button
          type="button"
          aria-pressed={selected != null}
          onClick={onToggleSelect}
          className={cn('flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[13px] transition', selected ? 'bg-qf-elevated font-semibold text-qf-ink' : 'text-qf-muted hover:bg-qf-glass-hover hover:text-qf-ink')}
        >
          <SquareCheckBig className="size-4" /> {selected ? '完成' : '多选'}
        </button>
      </div>

      {/* 筛选 */}
      <div className="flex flex-wrap items-center gap-1.5 px-3 py-2">
        <span className="mr-1 text-[11px] text-qf-faint">状态</span>
        {[['any', '全部', scoped.items.length] as const, ...statusCounts.map(([key, count]) => [key, STATUS_TEXT[key], count] as const)].map(([key, label, count]) => (
          <button
            key={key}
            type="button"
            aria-pressed={status === key}
            onClick={() => setStatus(key)}
            className={cn(
              'rounded-full border px-2.5 py-0.5 text-[11.5px] transition',
              status === key ? 'border-qf-amber/60 bg-qf-amber/15 font-semibold text-qf-amber' : 'border-qf-border text-qf-muted hover:text-qf-ink',
            )}
          >
            {label} <span className="tabular-nums opacity-70">{count}</span>
          </button>
        ))}
        {palaceCounts.length > 1 ? (
          <select
            aria-label="按宫殿筛选"
            value={palace === 'any' ? '' : String(palace)}
            onChange={(event) => setPalace(event.target.value ? Number(event.target.value) : 'any')}
            className="ml-auto max-w-[220px] truncate rounded-lg border border-qf-border bg-qf-glass px-2 py-1 text-[12px] text-qf-ink"
          >
            <option value="">全部宫殿（{palaceCounts.length}）</option>
            {palaceCounts.map(([id, count]) => <option key={id} value={id}>{palaceTitle(id)} · {count}</option>)}
          </select>
        ) : null}
        {filtering ? (
          <button type="button" onClick={() => { setStatus('any'); setPalace('any'); setQuery('') }} className="rounded-lg px-2 py-0.5 text-[11.5px] text-qf-sky hover:bg-qf-glass-hover">清除筛选</button>
        ) : null}
      </div>

      {/* 列表 */}
      <div className="px-2">
        {selected ? (
          <button type="button" onClick={() => onToggle(pageAllOn ? rows.map((c) => c.rootId) : rows.filter((c) => !selected.has(c.rootId)).map((c) => c.rootId))} className="mb-1 flex items-center gap-2 rounded-lg px-2 py-1 text-[12px] text-qf-muted hover:bg-qf-glass-hover">
            <span className={cn('flex size-4 items-center justify-center rounded border', pageAllOn ? 'border-qf-amber bg-qf-amber text-qf-ink-on-accent' : 'border-qf-border-strong')}>{pageAllOn ? <Check className="size-3" /> : null}</span>
            {pageAllOn ? '取消勾选本页' : '勾选本页'}
          </button>
        ) : null}
        {rows.length ? (
          <ul className="space-y-1">
            {rows.map((chain) => {
              const stem = (questionOf(chain.rootId)?.stem ?? '读取题目…').replace(/\s+/g, ' ')
              const tone = toneOf(chain.status)
              const isOn = selected?.has(chain.rootId) ?? false
              const label = batchLabel?.(chain)
              return (
                <li
                  key={chain.rootId}
                  data-testid="remediation-chain-row"
                  tabIndex={0}
                  role={selected ? 'checkbox' : undefined}
                  aria-checked={selected ? isOn : undefined}
                  onClick={selected ? () => onToggle([chain.rootId]) : undefined}
                  onKeyDown={selected ? (event) => { if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); onToggle([chain.rootId]) } } : undefined}
                  className={cn(
                    'group relative flex items-center gap-3 overflow-hidden rounded-xl py-2 pl-4 pr-2 outline-none transition hover:bg-qf-glass-hover focus-visible:bg-qf-glass-hover',
                    selected && 'cursor-pointer',
                    isOn && 'bg-qf-amber/[0.08]',
                    !isChainOpen(chain) && 'opacity-70',
                  )}
                >
                  <span aria-hidden className={cn('absolute inset-y-2 left-1 w-[3px] rounded-full', BAR[tone])} />
                  {selected ? (
                    <span aria-hidden className={cn('flex size-4 shrink-0 items-center justify-center rounded border', isOn ? 'border-qf-amber bg-qf-amber text-qf-ink-on-accent' : 'border-qf-border-strong')}>{isOn ? <Check className="size-3" /> : null}</span>
                  ) : null}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13.5px] leading-snug text-qf-ink" title={stem}>{stem}</p>
                    <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[11px] text-qf-faint">
                      <span className="truncate font-medium text-qf-muted">{palaceTitle(chain.palaceId)}</span>
                      <span aria-hidden>·</span>
                      <span className="truncate">{unitTitle(chain.unitId)}</span>
                      {label ? <span className="shrink-0 rounded-full bg-qf-amber/15 px-1.5 text-[10px] font-semibold text-qf-amber">{label}</span> : null}
                    </p>
                  </div>
                  {chain.levels.length || chain.status === 'generating' ? (
                    <div className="hidden shrink-0 gap-1 min-[480px]:flex">
                      {stones(chain).map((stone) => <Stone key={stone.level} level={stone.level} state={stone.state} />)}
                    </div>
                  ) : null}
                  <span className={cn('shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium', PILL[tone])}>{STATUS_TEXT[chain.status]}</span>
                  {selected ? null : (
                    <>
                      <span className="hidden shrink-0 gap-0.5 [@media(hover:hover)]:group-hover:flex [@media(hover:hover)]:group-focus-within:flex">
                        {chainActions(chain).filter((item) => item.action !== 'import').map((item) => (
                          <button key={item.action} type="button" onClick={() => onDispose(chain, item.action)} title={item.hint} className={cn('rounded-md px-1.5 py-0.5 text-[11px] hover:bg-qf-glass', item.tone === 'ok' ? 'text-qf-ok' : item.tone === 'sky' ? 'text-qf-sky' : 'text-qf-muted')}>{item.label}</button>
                        ))}
                      </span>
                      <RowMenu chain={chain} onAction={(action) => onDispose(chain, action)} />
                    </>
                  )}
                </li>
              )
            })}
          </ul>
        ) : (
          <div className="flex flex-col items-center gap-1.5 py-8 text-center">
            <p className="text-[13px] text-qf-muted">{filtering ? '没有符合条件的错题' : '这里没有错题'}</p>
            {filtering ? <button type="button" onClick={() => { setStatus('any'); setPalace('any'); setQuery('') }} className="text-[12px] text-qf-sky hover:underline">清除筛选</button> : null}
          </div>
        )}
      </div>

      {/* 分页 */}
      {filtered.length > PAGE_SIZES[0] ? (
        <div className="flex flex-wrap items-center gap-2 border-t border-qf-border/70 px-3 py-2">
          <span className="text-[11.5px] tabular-nums text-qf-faint">
            第 {(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, filtered.length)} 道 / 共 {filtered.length} 道
          </span>
          <select aria-label="每页几道" value={pageSize} onChange={(event) => setPageSize(Number(event.target.value))} className="rounded-lg border border-qf-border bg-qf-glass px-1.5 py-0.5 text-[11.5px] text-qf-muted">
            {PAGE_SIZES.map((size) => <option key={size} value={size}>每页 {size}</option>)}
          </select>
          <nav aria-label="翻页" className="ml-auto flex items-center gap-0.5">
            <button type="button" aria-label="上一页" disabled={safePage <= 1} onClick={() => setPage(safePage - 1)} className="flex size-7 items-center justify-center rounded-lg text-qf-muted hover:bg-qf-glass-hover disabled:opacity-30"><ChevronLeft className="size-4" /></button>
            {pageList(safePage, totalPages).map((item, index) => (item === '…'
              ? <span key={`gap-${index}`} className="px-1 text-[12px] text-qf-faint">…</span>
              : (
                <button
                  key={item}
                  type="button"
                  aria-current={item === safePage ? 'page' : undefined}
                  onClick={() => setPage(item)}
                  className={cn('min-w-7 rounded-lg px-1.5 py-1 text-[12px] tabular-nums', item === safePage ? 'bg-qf-amber font-semibold text-qf-ink-on-accent' : 'text-qf-muted hover:bg-qf-glass-hover')}
                >{item}</button>
              )))}
            <button type="button" aria-label="下一页" disabled={safePage >= totalPages} onClick={() => setPage(safePage + 1)} className="flex size-7 items-center justify-center rounded-lg text-qf-muted hover:bg-qf-glass-hover disabled:opacity-30"><ChevronRight className="size-4" /></button>
          </nav>
        </div>
      ) : <div className="h-2" />}
    </section>
  )
}
