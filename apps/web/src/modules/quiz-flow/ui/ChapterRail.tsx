import { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { ChevronRight, ChevronsRight, Crosshair, Flag, MoreHorizontal } from 'lucide-react'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/shared/components/ui/context-menu'
import { cn } from '@/shared/lib/utils'
import type { QuizFlowChapter, QuizFlowPalace, QuizFlowSession, QuizFlowUnit } from '../model/types'
import type { BatchKey } from '../model/visibleOrder'
import { EMPTY_TALLY, aggregateTallies, palaceTally, unitTally, type Tally } from './railProgress'
import { RAIL_FILTERS, foldLabel, groupSettled, railFilterPref, rowStatus, rowVisible, type RailFilter, type RowStatus } from './railFilter'
import { railMenuEntries, type RailMenuActions, type RailTarget } from './railMenu'

const RATING_LABEL: Record<number, string> = { 1: '忘记', 2: '困难', 3: '记得', 4: '轻松' }

type CheckState = 'on' | 'off' | 'mixed'

function Check({ state, onToggle, label }: { state: CheckState; onToggle: () => void; label: string }) {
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

/**
 * 进度状态一览：
 * - 无题 / 本轮跳过 / 已结算：一个淡字；
 * - 未做完：错题数（陶红）+ 细进度条 + `已答/总数`；
 * - 做完无错：苔绿 ✓ + 满条；
 * - 做完、错题还没补完：赭黄 ✓ +「错N」；错题都补完了：「已补N」淡绿，算干净。
 */
function Progress({ tally, skipped = false, settled = false }: { tally: Tally; skipped?: boolean; settled?: boolean }) {
  if (!tally.total) return <span className="text-[11px] text-qf-faint">无题</span>
  if (settled) return <span className="flex items-center gap-1 text-[11px] text-qf-ok/80">已结算 <span className="font-semibold">✓</span></span>
  if (skipped) return <span className="text-[11px] text-qf-faint">本轮跳过</span>
  const finished = tally.done
  const ratio = finished ? 100 : Math.round((tally.answered / tally.total) * 100)
  const openWrong = tally.openWrong > 0
  const barTone = finished ? (openWrong ? 'bg-qf-amber' : 'bg-qf-ok') : 'bg-qf-amber/70'
  return (
    <span className="flex items-center gap-1.5 text-[11px] tabular-nums text-qf-muted">
      {openWrong ? (
        <span className="text-qf-bad" title={tally.openWrong < tally.wrong ? `错 ${tally.wrong}，已补 ${tally.wrong - tally.openWrong}` : undefined}>错{tally.openWrong}</span>
      ) : tally.wrong ? (
        <span className="text-qf-ok/70" title={`错 ${tally.wrong} 道，补漏都补完了`}>已补{tally.wrong}</span>
      ) : null}
      <span aria-hidden="true" className="h-[3px] w-10 overflow-hidden rounded-full bg-qf-glass">
        <span className={cn('block h-full rounded-full transition-[width] duration-200', barTone)} style={{ width: `${ratio}%` }} />
      </span>
      {finished ? (
        <span aria-label="已做完" className={cn('w-3 text-center text-[12px] font-semibold leading-none', openWrong ? 'text-qf-amber' : 'text-qf-ok')}>✓</span>
      ) : (
        <span className="min-w-[2.5em] text-right">{tally.answered}/{tally.total}</span>
      )}
    </span>
  )
}

/** ⋯：把自己当成一次右键，菜单就出现在按钮下面（右键、长按、⋯ 共用同一个菜单）。 */
function MoreButton({ label }: { label: string }) {
  return (
    <button
      type="button"
      aria-label={`${label} 的更多操作`}
      onClick={(event) => {
        event.stopPropagation()
        const rect = event.currentTarget.getBoundingClientRect()
        event.currentTarget.dispatchEvent(new MouseEvent('contextmenu', {
          bubbles: true, cancelable: true, button: 2, clientX: rect.left, clientY: rect.bottom + 2,
        }))
      }}
      className="flex size-5 shrink-0 items-center justify-center rounded-md text-qf-faint opacity-0 transition hover:bg-qf-glass-hover hover:text-qf-ink focus-visible:opacity-100 group-hover/row:opacity-100 [@media(hover:none)]:opacity-60"
    >
      <MoreHorizontal className="size-3.5" />
    </button>
  )
}

function FoldRow({ open, label, onToggle, indent }: { open: boolean; label: string; onToggle: () => void; indent: string }) {
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={onToggle}
      className={cn('flex w-full items-center gap-1 rounded-lg py-1 pr-2 text-left text-[11px] text-qf-faint transition hover:bg-qf-glass-hover hover:text-qf-muted', indent)}
    >
      <ChevronRight className={cn('size-3 transition', open && 'rotate-90')} />
      <span className="text-qf-ok/80">✓</span>
      <span>{open ? `收起 · ${label}` : label}</span>
    </button>
  )
}

function keysOf(palace: QuizFlowPalace): BatchKey[] {
  return palace.units.length ? palace.units.map((u) => `u:${u.unit_id}`) : [`p:${palace.palace_id}`]
}

function countIn(ids: readonly number[], set: ReadonlySet<number>) {
  let n = 0
  for (const id of ids) if (set.has(id)) n += 1
  return n
}

export interface RailActions extends RailMenuActions {
  onClearBatch: () => void
  onSettle: () => void
}

function useRailFilter(): [RailFilter, (value: RailFilter) => void] {
  const value = useSyncExternalStore(railFilterPref.subscribe, railFilterPref.read, railFilterPref.read)
  return [value, railFilterPref.write]
}

export const ChapterRail = memo(function ChapterRail({
  session, batchKeys, deferredUnitIds, manualRatings, settledKeys, openWrongIds, activePalaceId, actions, onCollapse,
}: {
  session: QuizFlowSession
  batchKeys: readonly BatchKey[]
  deferredUnitIds: readonly string[]
  manualRatings: Readonly<Record<string, number>>
  /** 本轮已提前结算的范围 */
  settledKeys: readonly BatchKey[]
  /** 补漏还没补完的错题（主线题号） */
  openWrongIds: ReadonlySet<number>
  activePalaceId: number | null
  actions: RailActions
  /** 电脑端：给一个收起按钮，收成窄条以让出做题区宽度 */
  onCollapse?: () => void
}) {
  const [filter, setFilter] = useRailFilter()
  /** 学科 / 章节的手动展开状态；没点过的按筛选自动决定。换筛选就重来。 */
  const [openOverride, setOpenOverride] = useState<Map<string, boolean>>(new Map())
  /** 「已做完 N」这几行谁被点开了 */
  const [openFolds, setOpenFolds] = useState<Set<string>>(new Set())
  const [menuTarget, setMenuTarget] = useState<RailTarget | null>(null)
  const pendingTarget = useRef<(() => RailTarget) | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)

  const selected = useMemo(() => new Set(batchKeys), [batchKeys])
  const deferred = useMemo(() => new Set(deferredUnitIds), [deferredUnitIds])
  const settledSet = useMemo(() => new Set(settledKeys), [settledKeys])
  const stateOf = (keys: BatchKey[]): CheckState => {
    const hits = keys.filter((k) => selected.has(k)).length
    return hits === 0 ? 'off' : hits === keys.length ? 'on' : 'mixed'
  }
  const ratingOf = useCallback((unit: QuizFlowUnit) => manualRatings[unit.unit_id] ?? unit.synced_rating ?? null, [manualRatings])
  const unitSettled = useCallback((unit: QuizFlowUnit) => settledSet.has(`u:${unit.unit_id}`) || settledSet.has(`p:${unit.palace_id}`), [settledSet])
  const palaceSettled = useCallback(
    (palace: QuizFlowPalace) => settledSet.has(`p:${palace.palace_id}`) || (palace.units.length > 0 && palace.units.every(unitSettled)),
    [settledSet, unitSettled],
  )
  const tallyOfUnit = useCallback(
    (unit: QuizFlowUnit) => unitTally(unit, ratingOf(unit) != null || unitSettled(unit), Math.min(unit.wrong, countIn(unit.question_ids, openWrongIds))),
    [openWrongIds, ratingOf, unitSettled],
  )

  // 每个宫殿只算一次；学科 / 章节 / 总计都从这里聚合，保证口径一致。
  const palaceTallies = useMemo(() => {
    const map = new Map<number, Tally>()
    for (const subject of session.map.subjects) {
      for (const chapter of subject.chapters) {
        for (const palace of chapter.palaces) {
          const tally = palaceTally(
            palace,
            (unit) => ratingOf(unit) != null || unitSettled(unit),
            Math.min(palace.wrong, countIn(palace.question_ids, openWrongIds)),
          )
          map.set(palace.palace_id, palaceSettled(palace) && tally.total ? { ...tally, done: true, unitsDone: tally.units } : tally)
        }
      }
    }
    return map
  }, [session.map.subjects, ratingOf, unitSettled, palaceSettled, openWrongIds])
  const tallyOfPalace = (palace: QuizFlowPalace) => palaceTallies.get(palace.palace_id) ?? EMPTY_TALLY
  const tallyOf = (palaces: QuizFlowPalace[]) => aggregateTallies(palaces.map(tallyOfPalace))
  const totals = useMemo(() => aggregateTallies([...palaceTallies.values()]), [palaceTallies])
  const statusOfPalace = (palace: QuizFlowPalace): RowStatus => rowStatus(tallyOfPalace(palace), palace.skipped, palaceSettled(palace))
  const groupIsSettled = (palaces: QuizFlowPalace[]) => palaces.length > 0 && palaces.every((p) => !p.question_ids.length || palaceSettled(p))

  const changeFilter = (value: RailFilter) => {
    setFilter(value)
    setOpenOverride(new Map())
    setOpenFolds(new Set())
  }
  const toggleGroup = (id: string, currentlyOpen: boolean) => setOpenOverride((current) => new Map(current).set(id, !currentlyOpen))
  const toggleFold = (id: string) => setOpenFolds((current) => {
    const next = new Set(current)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })

  // 做题时地图跟着走：当前宫殿滚出视野才滚，不抢视线。
  const scrollToActive = useCallback((block: ScrollLogicalPosition) => {
    if (activePalaceId == null) return
    const row = listRef.current?.querySelector<HTMLElement>(`[data-palace-id="${activePalaceId}"]`)
    row?.scrollIntoView({ block, behavior: block === 'nearest' ? 'auto' : 'smooth' })
  }, [activePalaceId])
  useEffect(() => {
    scrollToActive('nearest')
  }, [scrollToActive])
  const locate = () => {
    // 当前宫殿可能被收在「已做完」里：把它一路上的折叠都打开，再滚过去。
    for (const subject of session.map.subjects) {
      for (const chapter of subject.chapters) {
        if (!chapter.palaces.some((p) => p.palace_id === activePalaceId)) continue
        const sid = `s:${subject.subject_id ?? 0}`
        const cid = `c:${subject.subject_id ?? 0}:${chapter.chapter_id ?? 'none'}`
        setOpenOverride((current) => new Map(current).set(sid, true).set(cid, true))
        setOpenFolds((current) => new Set([...current, 'fs', `fc:${sid}`, `fp:${cid}`]))
      }
    }
    window.requestAnimationFrame(() => scrollToActive('center'))
  }

  /** 每一行登记「如果在我身上打开菜单，目标是谁」；菜单真正打开时才取。 */
  const menuHandlers = (target: () => RailTarget) => ({
    onPointerDown: () => { pendingTarget.current = target },
    onContextMenu: () => { pendingTarget.current = target },
  })

  const unitTarget = (palace: QuizFlowPalace, unit: QuizFlowUnit): RailTarget => ({
    kind: 'unit',
    title: unit.title,
    keys: [`u:${unit.unit_id}`],
    questionIds: unit.question_ids,
    palaces: [],
    palace,
    unit,
    tally: tallyOfUnit(unit),
    check: selected.has(`u:${unit.unit_id}`) ? 'on' : 'off',
    deferred: deferred.has(unit.unit_id),
    settled: unitSettled(unit),
    batchSize: batchKeys.length,
  })
  const palaceTarget = (palace: QuizFlowPalace, title: string): RailTarget => ({
    kind: 'palace',
    title,
    keys: keysOf(palace),
    questionIds: palace.question_ids,
    palaces: [palace],
    palace,
    tally: tallyOfPalace(palace),
    check: stateOf(keysOf(palace)),
    settled: palaceSettled(palace),
    batchSize: batchKeys.length,
  })
  const groupTarget = (kind: 'subject' | 'chapter', title: string, palaces: QuizFlowPalace[]): RailTarget => {
    const keys = palaces.flatMap(keysOf)
    return {
      kind,
      title,
      keys,
      questionIds: palaces.flatMap((p) => p.question_ids),
      palaces: palaces.filter((p) => p.question_ids.length > 0),
      tally: tallyOf(palaces),
      check: stateOf(keys),
      settled: groupIsSettled(palaces),
      batchSize: batchKeys.length,
    }
  }

  const renderUnit = (palace: QuizFlowPalace, unit: QuizFlowUnit) => {
    const rating = ratingOf(unit)
    const isSelected = selected.has(`u:${unit.unit_id}`)
    const isDeferred = deferred.has(unit.unit_id)
    const settled = unitSettled(unit)
    return (
      <div
        key={unit.unit_id}
        {...menuHandlers(() => unitTarget(palace, unit))}
        className="group/row flex items-center gap-2 rounded-lg py-1 pl-7 pr-1 hover:bg-qf-glass-hover"
      >
        <Check state={isSelected ? 'on' : 'off'} onToggle={() => actions.onToggleBatch([`u:${unit.unit_id}`], !isSelected)} label={`选择单元 ${unit.title}`} />
        <button
          type="button"
          onClick={() => actions.onFocusQuestions(unit.question_ids)}
          className={cn('min-w-0 flex-1 truncate py-0.5 text-left text-[12.5px]', isDeferred || settled ? 'text-qf-faint' : 'text-qf-ink-soft')}
        >
          {unit.title}
        </button>
        {isDeferred && !settled ? <span className="shrink-0 rounded-full bg-qf-glass px-1.5 text-[10px] text-qf-muted" title="题目挪到最后做">后补</span> : null}
        {rating && !settled ? <span className="shrink-0 rounded-full bg-qf-glass px-1.5 text-[10px] text-qf-amber" title="已写入排期">{RATING_LABEL[rating]}</span> : null}
        <Progress tally={tallyOfUnit(unit)} settled={settled} />
        <MoreButton label={unit.title} />
      </div>
    )
  }

  /**
   * 宫殿一行（+ 它的单元）。`merged`：这一章只有这一座宫殿，章节行和宫殿行合成一行，
   * 用章节的缩进、两者里更完整的那个标题。
   */
  const renderPalace = (palace: QuizFlowPalace, unitFilter: RailFilter, merged?: { chapterName: string }) => {
    const pkeys = keysOf(palace)
    const single = palace.units.length <= 1
    const active = palace.palace_id === activePalaceId
    const own = single && palace.units[0] ? palace.units[0].title : palace.title
    const title = merged && merged.chapterName.length > own.length ? merged.chapterName : own
    const settled = palaceSettled(palace)
    const soloRating = single && palace.units[0] ? ratingOf(palace.units[0]) : null
    const units = single ? [] : palace.units.map((unit) => {
      const status = rowStatus(tallyOfUnit(unit), false, unitSettled(unit))
      return { unit, status, show: rowVisible(unitFilter, status, false) }
    })
    const shownUnits = units.filter((u) => u.show)
    const hiddenUnits = units.filter((u) => !u.show)
    const unitFoldId = `fu:${palace.palace_id}`
    const unitFoldOpen = openFolds.has(unitFoldId)
    return (
      <div
        key={palace.palace_id}
        data-palace-id={palace.palace_id}
        className={cn('relative rounded-xl', active && 'bg-qf-glass before:absolute before:bottom-2 before:left-0 before:top-2 before:w-[3px] before:rounded-full before:bg-qf-amber')}
      >
        <div {...menuHandlers(() => palaceTarget(palace, title))} className="group/row flex items-center gap-2 rounded-lg py-1 pl-4 pr-1 hover:bg-qf-glass-hover">
          <Check state={stateOf(pkeys)} onToggle={() => actions.onToggleBatch(pkeys, stateOf(pkeys) !== 'on')} label={`选择 ${title}`} />
          <button
            type="button"
            title={merged && merged.chapterName !== own ? `${merged.chapterName}\n${own}` : undefined}
            onClick={() => actions.onFocusQuestions(palace.question_ids)}
            className={cn(
              'min-w-0 flex-1 truncate text-left',
              merged ? 'text-[12px] font-medium' : 'text-[12.5px]',
              palace.skipped ? 'text-qf-faint line-through decoration-qf-faint/50' : settled ? 'text-qf-faint' : active ? 'text-qf-ink' : 'text-qf-ink-soft',
            )}
          >
            {palace.sprint ? <span className="mr-1 text-[10px] text-qf-sky">新</span> : null}
            {title}
          </button>
          {soloRating && !settled ? (
            <span className="shrink-0 rounded-full bg-qf-glass px-1.5 text-[10px] text-qf-amber" title="已写入排期">{RATING_LABEL[soloRating]}</span>
          ) : null}
          <Progress tally={tallyOfPalace(palace)} skipped={palace.skipped} settled={settled} />
          <MoreButton label={title} />
        </div>
        {shownUnits.map(({ unit }) => renderUnit(palace, unit))}
        {hiddenUnits.length && unitFilter === 'todo' ? (
          <>
            <FoldRow indent="pl-7" open={unitFoldOpen} label={foldLabel(hiddenUnits.map((u) => u.status)).replace(/(\d+)/g, '$1 个单元')} onToggle={() => toggleFold(unitFoldId)} />
            {unitFoldOpen ? hiddenUnits.map(({ unit }) => renderUnit(palace, unit)) : null}
          </>
        ) : null}
      </div>
    )
  }

  const renderChapter = (subjectId: number | null, chapter: QuizFlowChapter) => {
    const cid = `c:${subjectId ?? 0}:${chapter.chapter_id ?? 'none'}`
    const rows = chapter.palaces.map((palace) => {
      const status = statusOfPalace(palace)
      return { palace, status, show: rowVisible(filter, status, false) }
    })
    const chapterSettled = groupSettled(filter, rows.map((r) => r.status), false)
    if (chapterSettled && filter === 'wrong') return null
    const settledForFold = chapterSettled && filter === 'todo'

    // 一章只有一座宫殿：不再「章节一行 + 宫殿一行」，直接合成一行。
    if (chapter.name && chapter.palaces.length === 1) {
      const palace = chapter.palaces[0]
      return { settled: settledForFold, node: <div key={cid}>{renderPalace(palace, settledForFold ? 'all' : filter, { chapterName: chapter.name })}</div> }
    }

    const foldId = `fp:${cid}`
    const foldOpen = openFolds.has(foldId)
    const hidden = rows.filter((r) => !r.show)
    const body = (
      <>
        {rows.filter((r) => r.show).map((r) => renderPalace(r.palace, filter))}
        {hidden.length && filter === 'todo' ? (
          <>
            <FoldRow indent="pl-4" open={foldOpen} label={foldLabel(hidden.map((r) => r.status))} onToggle={() => toggleFold(foldId)} />
            {foldOpen ? hidden.map((r) => renderPalace(r.palace, 'all')) : null}
          </>
        ) : null}
      </>
    )
    if (!chapter.name) return { settled: chapterSettled, node: <div key={cid}>{body}</div> }
    const chapterOpen = openOverride.get(cid) ?? !chapterSettled
    const chapterKeys = chapter.palaces.flatMap(keysOf)
    const settled = groupIsSettled(chapter.palaces)
    return {
      settled: settledForFold,
      node: (
        <div key={cid}>
          <div {...menuHandlers(() => groupTarget('chapter', chapter.name, chapter.palaces))} className="group/row flex items-center gap-2 rounded-lg py-1 pl-4 pr-1 hover:bg-qf-glass-hover">
            <Check state={stateOf(chapterKeys)} onToggle={() => actions.onToggleBatch(chapterKeys, stateOf(chapterKeys) !== 'on')} label={`选择章节 ${chapter.name}`} />
            <button type="button" aria-expanded={chapterOpen} onClick={() => toggleGroup(cid, chapterOpen)} className="flex min-w-0 flex-1 items-center gap-1 text-left">
              <ChevronRight className={cn('size-3 shrink-0 text-qf-faint transition', chapterOpen && 'rotate-90')} />
              <span className={cn('truncate text-[12px] font-medium', settled ? 'text-qf-faint' : 'text-qf-ink-soft')}>{chapter.name}</span>
            </button>
            <Progress tally={tallyOf(chapter.palaces)} settled={settled} />
            <MoreButton label={chapter.name} />
          </div>
          {chapterOpen ? <div className="pl-3">{body}</div> : null}
        </div>
      ),
    }
  }

  const subjects = session.map.subjects.map((subject) => {
    const sid = `s:${subject.subject_id ?? 0}`
    const subjectPalaces = subject.chapters.flatMap((c) => c.palaces)
    const subjectSettled = groupSettled(filter, subjectPalaces.map(statusOfPalace), false)
    if (subjectSettled && filter === 'wrong') return null
    const subjectOpen = openOverride.get(sid) ?? !subjectSettled
    const subjectKeys = subjectPalaces.flatMap(keysOf)
    const chapters = subjectOpen ? subject.chapters.map((chapter) => renderChapter(subject.subject_id, chapter)).filter((c) => c != null) : []
    // 待做：整章都做完的不逐行列出，收成一行「已做完 N 章」。
    const doneChapters = chapters.filter((c) => c.settled)
    const chapterFoldId = `fc:${sid}`
    const chapterFoldOpen = openFolds.has(chapterFoldId)
    const settled = groupIsSettled(subjectPalaces)
    const node = (
      <section key={sid}>
        <div {...menuHandlers(() => groupTarget('subject', subject.name, subjectPalaces))} className="group/row flex items-center gap-2 rounded-lg py-1.5 pl-1 pr-1 hover:bg-qf-glass-hover">
          <Check state={stateOf(subjectKeys)} onToggle={() => actions.onToggleBatch(subjectKeys, stateOf(subjectKeys) !== 'on')} label={`选择学科 ${subject.name}`} />
          <button type="button" aria-expanded={subjectOpen} onClick={() => toggleGroup(sid, subjectOpen)} className="flex min-w-0 flex-1 items-center gap-1.5 text-left">
            <ChevronRight className={cn('size-3.5 shrink-0 text-qf-faint transition', subjectOpen && 'rotate-90')} />
            <span className="size-2 shrink-0 rounded-full" style={{ background: subject.color }} />
            <span className={cn('truncate text-[13px] font-semibold', settled ? 'text-qf-muted' : 'text-qf-ink')}>{subject.name}</span>
          </button>
          <Progress tally={tallyOf(subjectPalaces)} settled={settled} />
          <MoreButton label={subject.name} />
        </div>
        {chapters.filter((c) => !c.settled).map((c) => c.node)}
        {doneChapters.length ? (
          <>
            <FoldRow indent="pl-4" open={chapterFoldOpen} label={`已做完 ${doneChapters.length} 章`} onToggle={() => toggleFold(chapterFoldId)} />
            {chapterFoldOpen ? doneChapters.map((c) => c.node) : null}
          </>
        ) : null}
      </section>
    )
    return { settled: subjectSettled && filter === 'todo', node }
  }).filter((s) => s != null)
  const openSubjects = subjects.filter((s) => !s.settled)
  const doneSubjects = subjects.filter((s) => s.settled)
  const subjectFoldOpen = openFolds.has('fs')

  const remaining = Math.max(0, totals.units - totals.unitsDone)
  const chipCount: Record<RailFilter, string> = { todo: remaining ? String(remaining) : '', wrong: totals.openWrong ? String(totals.openWrong) : '', all: '' }
  const menuEntries = menuTarget ? railMenuEntries(menuTarget, actions) : []

  let empty: ReactNode = null
  if (!openSubjects.length) {
    empty = filter === 'wrong' ? '没有待补的错题' : '全部做完了，可以结算本轮'
  }

  return (
    <aside data-testid="quiz-flow-rail" className="flex min-h-0 w-full flex-col gap-2">
      <div className="flex items-center gap-1 px-1">
        <span className="text-sm font-semibold text-qf-ink">章节地图</span>
        {activePalaceId != null ? (
          <button type="button" onClick={locate} aria-label="定位到正在做的宫殿" title="定位到正在做的宫殿" className="flex size-6 items-center justify-center rounded-md text-qf-faint transition hover:bg-qf-glass-hover hover:text-qf-amber">
            <Crosshair className="size-3.5" />
          </button>
        ) : null}
        <span className="flex-1" />
        <span className={cn('text-xs tabular-nums', totals.done && totals.units ? 'text-qf-ok' : 'text-qf-muted')}>
          {totals.unitsDone}/{totals.units} 单元
        </span>
        {onCollapse ? (
          <button type="button" onClick={onCollapse} aria-label="收起章节地图" title="收起章节地图" className="ml-1 flex size-6 items-center justify-center rounded-md text-qf-faint transition hover:bg-qf-glass-hover hover:text-qf-ink">
            <ChevronsRight className="size-3.5" />
          </button>
        ) : null}
      </div>
      <div role="radiogroup" aria-label="章节地图筛选" className="mx-1 flex gap-0.5 rounded-xl bg-qf-glass p-0.5">
        {RAIL_FILTERS.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={filter === option.value}
            onClick={() => changeFilter(option.value)}
            className={cn(
              'flex flex-1 items-center justify-center gap-1 rounded-[10px] py-1 text-xs transition',
              filter === option.value ? 'bg-qf-elevated font-semibold text-qf-ink shadow-[0_2px_8px_-4px_var(--color-qf-shadow)]' : 'text-qf-muted hover:text-qf-ink',
            )}
          >
            {option.label}
            {chipCount[option.value] ? (
              <span className={cn('tabular-nums text-[11px]', option.value === 'wrong' ? 'text-qf-bad' : 'text-qf-faint')}>{chipCount[option.value]}</span>
            ) : null}
          </button>
        ))}
      </div>
      {batchKeys.length ? (
        <div data-testid="quiz-flow-scope" className="mx-1 flex items-center gap-1 rounded-xl border border-qf-amber/40 bg-qf-amber/10 py-1.5 pl-2.5 pr-1.5">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-qf-amber">只做勾选的范围</p>
            <p className="text-[11px] leading-snug text-qf-muted">预习、真题、补漏都只看这里勾选的</p>
          </div>
          <button type="button" onClick={() => actions.onSettleScope(null, '勾选范围')} className="shrink-0 rounded-lg px-2 py-1 text-xs font-semibold text-qf-ok hover:bg-qf-glass-hover">结算</button>
          <button type="button" onClick={actions.onClearBatch} className="shrink-0 rounded-lg px-2 py-1 text-xs text-qf-ink hover:bg-qf-glass-hover">做全部</button>
        </div>
      ) : (
        <p className="mx-1 text-[11px] leading-snug text-qf-faint">勾选 = 只做这些；右键或 ⋯ 看宫殿、重做错题、结算这一块</p>
      )}
      <ContextMenu
        modal={false}
        onOpenChange={(open) => {
          if (open) setMenuTarget(pendingTarget.current?.() ?? null)
          pendingTarget.current = null
        }}
      >
        <ContextMenuTrigger asChild>
          <div
            ref={listRef}
            onPointerDownCapture={() => { pendingTarget.current = null }}
            onContextMenu={(event) => {
              // 空白处右键：不弹菜单，也不弹浏览器自己的。
              if (!pendingTarget.current) event.preventDefault()
            }}
            className="min-h-0 flex-1 space-y-0.5 overflow-y-auto pr-1"
          >
            {empty ? (
              <div className="flex flex-col items-center gap-2 px-4 py-8 text-center text-xs text-qf-muted">
                <span className="text-2xl text-qf-ok">✓</span>
                <span>{empty}</span>
                {filter !== 'all' ? <button type="button" onClick={() => changeFilter('all')} className="rounded-lg px-2 py-1 text-qf-amber hover:bg-qf-glass-hover">看全部</button> : null}
              </div>
            ) : null}
            {openSubjects.map((s) => s.node)}
            {doneSubjects.length ? (
              <>
                <FoldRow indent="pl-1" open={subjectFoldOpen} label={`已做完 ${doneSubjects.length} 科`} onToggle={() => toggleFold('fs')} />
                {subjectFoldOpen ? doneSubjects.map((s) => s.node) : null}
              </>
            ) : null}
          </div>
        </ContextMenuTrigger>
        {menuTarget ? (
          <ContextMenuContent className="min-w-[12rem] max-w-[16rem] rounded-xl border-qf-border-strong bg-qf-sheet p-1.5 text-qf-ink shadow-[0_24px_60px_-20px_var(--color-qf-shadow)]">
            <ContextMenuLabel className="truncate px-2 pb-1 pt-0.5 text-[11px] font-normal text-qf-faint">{menuTarget.title}</ContextMenuLabel>
            {menuEntries.map((entry) => (entry.type === 'separator' ? (
              <ContextMenuSeparator key={entry.id} className="bg-qf-border" />
            ) : (
              <ContextMenuItem
                key={entry.id}
                disabled={entry.disabled}
                onSelect={entry.run}
                className={cn(
                  'rounded-lg text-[13px] focus:bg-qf-glass-hover focus:text-qf-ink',
                  entry.tone === 'ok' ? 'text-qf-ok' : entry.tone === 'muted' ? 'text-qf-ink-soft' : 'text-qf-ink',
                )}
              >
                {entry.label}
                {entry.hint ? <span className="ml-auto pl-3 text-[11px] text-qf-faint">{entry.hint}</span> : null}
              </ContextMenuItem>
            )))}
          </ContextMenuContent>
        ) : null}
      </ContextMenu>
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
