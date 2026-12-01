import { memo, useMemo, useState } from 'react'
import { ChevronRight, Flag } from 'lucide-react'
import { cn } from '@/shared/lib/utils'
import type { QuizFlowPalace, QuizFlowSession, QuizFlowUnit } from '../model/types'
import type { BatchKey } from '../model/visibleOrder'

const RATING_LABEL: Record<number, string> = { 1: '忘记', 2: '困难', 3: '记得', 4: '轻松' }

function Check({ state, onToggle, label }: { state: 'on' | 'off' | 'mixed'; onToggle: () => void; label: string }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={state === 'mixed' ? 'mixed' : state === 'on'}
      aria-label={label}
      onClick={(event) => {
        event.stopPropagation()
        onToggle()
      }}
      className={cn(
        'flex size-4 shrink-0 items-center justify-center rounded-[5px] border transition',
        state === 'off' ? 'border-qf-border-strong hover:border-qf-amber' : 'border-qf-amber bg-qf-amber text-qf-ink-on-accent',
      )}
    >
      {state === 'on' ? <span className="text-[10px] leading-none">✓</span> : state === 'mixed' ? <span className="h-0.5 w-2 rounded bg-current" /> : null}
    </button>
  )
}

function Meter({ done, total, wrong }: { done: number; total: number; wrong: number }) {
  if (!total) return <span className="text-[11px] text-qf-faint">无题</span>
  return (
    <span className="flex items-center gap-1.5 text-[11px] tabular-nums text-qf-muted">
      {wrong ? <span className="text-qf-bad">错{wrong}</span> : null}
      <span>{done}/{total}</span>
    </span>
  )
}

function keysOf(palace: QuizFlowPalace): BatchKey[] {
  return palace.units.length ? palace.units.map((u) => `u:${u.unit_id}`) : [`p:${palace.palace_id}`]
}

export interface RailActions {
  onToggleBatch: (keys: BatchKey[], on: boolean) => void
  onClearBatch: () => void
  onMastered: (unit: QuizFlowUnit) => void
  onDefer: (unit: QuizFlowUnit) => void
  onSkipPalace: (palace: QuizFlowPalace) => void
  onFocusPalace: (palace: QuizFlowPalace) => void
  onFocusUnit: (unit: QuizFlowUnit) => void
  onSettle: () => void
}

const UnitRow = memo(function UnitRow({
  unit, selected, deferred, manual, actions,
}: { unit: QuizFlowUnit; selected: boolean; deferred: boolean; manual?: number; actions: RailActions }) {
  const rating = manual ?? unit.synced_rating ?? null
  return (
    <div tabIndex={0} className="group/unit flex items-center gap-2 outline-none rounded-lg py-1 pl-7 pr-2 hover:bg-qf-glass-hover">
      <Check state={selected ? 'on' : 'off'} onToggle={() => actions.onToggleBatch([`u:${unit.unit_id}`], !selected)} label={`选择单元 ${unit.title}`} />
      <button type="button" onClick={() => actions.onFocusUnit(unit)} className={cn('min-w-0 flex-1 truncate py-0.5 text-left text-[12.5px]', deferred ? 'text-qf-faint line-through decoration-qf-faint/50' : 'text-qf-ink-soft')}>{unit.title}</button>
      {rating ? (
        <span className="rounded-full bg-qf-glass px-1.5 text-[10px] text-qf-amber" title="已写入排期">{RATING_LABEL[rating]}</span>
      ) : null}
      <span className="group-hover/unit:hidden group-focus-within/unit:hidden"><Meter done={unit.answered} total={unit.question_ids.length} wrong={unit.wrong} /></span>
      <span className="hidden gap-1 group-hover/unit:flex group-focus-within/unit:flex">
        <button type="button" onClick={() => actions.onMastered(unit)} className="rounded-md px-1.5 py-0.5 text-[11px] text-qf-ok hover:bg-qf-glass">标掌握</button>
        <button type="button" onClick={() => actions.onDefer(unit)} className="rounded-md px-1.5 py-0.5 text-[11px] text-qf-muted hover:bg-qf-glass">{deferred ? '取消后补' : '留后补'}</button>
      </span>
    </div>
  )
})

export const ChapterRail = memo(function ChapterRail({
  session, batchKeys, deferredUnitIds, manualRatings, activePalaceId, actions,
}: {
  session: QuizFlowSession
  batchKeys: readonly BatchKey[]
  deferredUnitIds: readonly string[]
  manualRatings: Readonly<Record<string, number>>
  activePalaceId: number | null
  actions: RailActions
}) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const selected = useMemo(() => new Set(batchKeys), [batchKeys])
  const deferred = useMemo(() => new Set(deferredUnitIds), [deferredUnitIds])
  const stateOf = (keys: BatchKey[]) => {
    const hits = keys.filter((k) => selected.has(k)).length
    return hits === 0 ? 'off' : hits === keys.length ? 'on' : 'mixed'
  }
  const toggle = (id: string) => setCollapsed((current) => {
    const next = new Set(current)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })
  const totals = useMemo(() => {
    let units = 0
    let done = 0
    for (const unit of session.map.units) {
      units += 1
      if (unit.ready || unit.synced_rating) done += 1
    }
    return { units, done }
  }, [session.map.units])

  return (
    <aside data-testid="quiz-flow-rail" className="flex min-h-0 w-full flex-col gap-2">
      <div className="flex items-baseline justify-between px-1">
        <span className="text-sm font-semibold text-qf-ink">章节地图</span>
        <span className="text-xs tabular-nums text-qf-muted">{totals.done}/{totals.units} 单元</span>
      </div>
      {batchKeys.length ? (
        <div data-testid="quiz-flow-scope" className="mx-1 flex items-center gap-2 rounded-xl border border-qf-amber/40 bg-qf-amber/10 px-2.5 py-1.5">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-qf-amber">只做勾选的范围</p>
            <p className="text-[11px] leading-snug text-qf-muted">预习、真题、补漏都只看这里勾选的</p>
          </div>
          <button type="button" onClick={actions.onClearBatch} className="shrink-0 rounded-lg px-2 py-1 text-xs text-qf-ink hover:bg-qf-glass-hover">做全部</button>
        </div>
      ) : (
        <p className="mx-1 text-[11px] leading-snug text-qf-faint">勾选宫殿或单元 = 只做这些；预习、真题、补漏会一起跟着变</p>
      )}
      <div className="min-h-0 flex-1 space-y-1 overflow-y-auto pr-1">
        {session.map.subjects.map((subject) => {
          const subjectKeys = subject.chapters.flatMap((c) => c.palaces.flatMap(keysOf))
          const sid = `s:${subject.subject_id ?? 0}`
          return (
            <section key={sid}>
              <div className="flex items-center gap-2 rounded-lg px-1 py-1.5 hover:bg-qf-glass-hover">
                <Check state={stateOf(subjectKeys)} onToggle={() => actions.onToggleBatch(subjectKeys, stateOf(subjectKeys) !== 'on')} label={`选择学科 ${subject.name}`} />
                <button type="button" onClick={() => toggle(sid)} className="flex min-w-0 flex-1 items-center gap-1.5 text-left">
                  <ChevronRight className={cn('size-3.5 text-qf-faint transition', !collapsed.has(sid) && 'rotate-90')} />
                  <span className="size-2 rounded-full" style={{ background: subject.color }} />
                  <span className="truncate text-[13px] font-semibold text-qf-ink">{subject.name}</span>
                </button>
              </div>
              {collapsed.has(sid) ? null : subject.chapters.flatMap((chapter) => chapter.palaces).map((palace) => {
                const pkeys = keysOf(palace)
                const single = palace.units.length <= 1
                return (
                  <div key={palace.palace_id} className={cn('rounded-xl', palace.palace_id === activePalaceId && 'bg-qf-glass')}>
                    <div tabIndex={0} className="group/palace flex items-center gap-2 outline-none rounded-lg py-1 pl-4 pr-2 hover:bg-qf-glass-hover">
                      <Check state={stateOf(pkeys)} onToggle={() => actions.onToggleBatch(pkeys, stateOf(pkeys) !== 'on')} label={`选择 ${palace.title}`} />
                      <button type="button" onClick={() => actions.onFocusPalace(palace)} className={cn('min-w-0 flex-1 truncate text-left text-[12.5px]', palace.skipped ? 'text-qf-faint line-through' : 'text-qf-ink-soft')}>
                        {palace.sprint ? <span className="mr-1 text-[10px] text-qf-sky">新</span> : null}
                        {single && palace.units[0] ? palace.units[0].title : palace.title}
                      </button>
                      <span className="group-hover/palace:hidden group-focus-within/palace:hidden"><Meter done={palace.answered} total={palace.question_ids.length} wrong={palace.wrong} /></span>
                      <span className="hidden gap-1 group-hover/palace:flex group-focus-within/palace:flex">
                        {single && palace.units[0] ? (
                          <button type="button" onClick={() => actions.onMastered(palace.units[0])} className="rounded-md px-1.5 py-0.5 text-[11px] text-qf-ok hover:bg-qf-glass">标掌握</button>
                        ) : null}
                        <button type="button" onClick={() => actions.onSkipPalace(palace)} className="rounded-md px-1.5 py-0.5 text-[11px] text-qf-muted hover:bg-qf-glass">{palace.skipped ? '恢复' : '跳过本轮'}</button>
                      </span>
                    </div>
                    {single ? null : palace.units.map((unit) => (
                      <UnitRow key={unit.unit_id} unit={unit} selected={selected.has(`u:${unit.unit_id}`)} deferred={deferred.has(unit.unit_id)} manual={manualRatings[unit.unit_id]} actions={actions} />
                    ))}
                  </div>
                )
              })}
            </section>
          )
        })}
      </div>
      <button
        type="button"
        onClick={actions.onSettle}
        className="flex items-center justify-center gap-2 rounded-xl bg-qf-ok/90 px-3 py-2.5 text-sm font-semibold text-qf-ink-on-accent shadow-[0_6px_18px_-6px_var(--color-qf-ok-shade)] transition hover:-translate-y-px"
      >
        <Flag className="size-4" /> 结算本轮
      </button>
    </aside>
  )
})
