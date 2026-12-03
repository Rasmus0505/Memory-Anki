import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, ArrowRight, Clock, CloudOff, LayoutGrid, LoaderCircle, X } from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import { getPalaceEditorApi } from '@/modules/content/public'
import { FreestyleUnitReviewFlipPanel } from '@/modules/practice/ui/freestyle/components/FreestyleUnitReviewFlipPanel'
import { NumberStrip, type StripTone } from '@/modules/quiz-flow/public'
import type { FreestyleReviewUnitCard, MindMapEditorState } from '@/shared/api/contracts'
import { openAppNav } from '@/shared/lib/appNav'
import { isKeyboardShortcutSuspended } from '@/shared/keyboard/keyboardTargets'
import { coerceEditorDoc } from '@/shared/lib/mindmap-split-marks/splitMarks'
import { useFreestyleDisplayPrefs } from '@/modules/practice/ui/freestyle/hooks/useFreestyleDisplayPrefs'
import { isDayRecapPending, markDayRecapShown } from '@/modules/practice/ui/freestyle/model/freestyleDayRecap'
import { CardFlowFinish, CardFlowGate } from './CardFlowPanels'
import { CardRatingBar } from './CardRatingBar'
import { getCardOverviewApi, type CardFocusRequest, type CardItem, type CardOverview, type CardUnit } from './cardFlowApi'
import { useCardFlow } from './useCardFlow'

const KIND: Record<CardItem['kind'], string> = { source: '', step: '复查', retry: '重练' }

function clock(iso: string | null) {
  if (!iso) return ''
  const d = new Date(iso)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function toCard(unit: CardUnit, item: CardItem): FreestyleReviewUnitCard {
  return {
    id: `review_unit:${unit.unit_id}:o${item.occurrence}`,
    type: 'mindmap_branch',
    content_type: 'mindmap_branch',
    unit_id: unit.unit_id,
    unit_revision: 0,
    palace_id: unit.palace_id,
    palace_title: unit.palace_title,
    anchor_uid: unit.anchor_uid,
    context_path: [{ uid: unit.anchor_uid, text: unit.title }],
    node_uids: unit.node_uids,
    node_count: unit.node_uids.length,
    occurrence_kind: item.kind === 'source' ? 'source' : 'retry',
  }
}

const editorCache = new Map<number, Promise<MindMapEditorState | null>>()

function loadEditor(palaceId: number) {
  let cached = editorCache.get(palaceId)
  if (!cached) {
    cached = getPalaceEditorApi(palaceId).then((response) => {
      const doc = coerceEditorDoc(response.editor_doc as Parameters<typeof coerceEditorDoc>[0])
      return doc ? ({ editor_doc: doc, editor_config: {}, editor_local_config: {}, lang: 'zh' } as MindMapEditorState) : null
    })
    editorCache.set(palaceId, cached)
  }
  return cached
}

/**
 * 随心刷卡（新）：一次一张导图卡，翻卡看答案，1–4 评分（按钮写清下次什么时候见）。
 * 评分立刻翻到下一张，后台送达；「忘记」的卡按时间回到队尾。
 */
export function CardFlowWorkspace({ focus = {} }: { focus?: CardFocusRequest }) {
  const flow = useCardFlow(focus)
  const { session, index, visible } = flow
  const [editors, setEditors] = useState<Record<number, MindMapEditorState | null>>({})
  const prefs = useFreestyleDisplayPrefs()
  // 和旧版随心同一个设置：默认不自动翻；开了也只在「记得 / 轻松」后翻——忘记、困难留在这张卡上
  const autoAdvanceFor = (rating: number) => prefs.autoAdvance && rating >= 3
  const navigate = useNavigate()
  const focusEntry = Boolean(focus.palaceIds?.length || focus.chapterId)
  // 每次进来先看概览（从宫殿/章节直达时跳过——那是明确要刷那几个宫殿）
  const [gateOpen, setGateOpen] = useState(!focusEntry)
  const [recapPending] = useState(() => isDayRecapPending(window.localStorage, new Date()))
  const [overview, setOverview] = useState<CardOverview | null>(null)
  const [dismissedFor, setDismissedFor] = useState<string | null>(null)
  const item = session && visible.includes(index) ? session.queue[index] : undefined
  const unit = item ? session?.units[item.unit_id] : undefined

  // 当前与接下来两张卡所在宫殿的导图提前读好，翻卡不等网络。
  useEffect(() => {
    if (!session) return
    const ids = new Set<number>()
    const at = Math.max(0, visible.indexOf(index))
    for (const i of visible.slice(at, at + 3)) {
      const u = session.units[session.queue[i].unit_id]
      if (u) ids.add(u.palace_id)
    }
    for (const id of ids) {
      if (id in editors) continue
      void loadEditor(id).then((state) => setEditors((current) => ({ ...current, [id]: state })))
    }
  }, [editors, index, session, visible])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      // 导图编辑器打开、或焦点在输入框里时，快捷键让路。
      if (isKeyboardShortcutSuspended() || target?.closest('input, textarea, [contenteditable="true"]')) return
      if (['1', '2', '3', '4'].includes(event.key)) {
        event.preventDefault()
        const rating = Number(event.key)
        flow.rate(rating, { autoAdvance: prefs.autoAdvance && rating >= 3 })
      } else if (event.key === ' ' && !target?.closest('button, [role="button"], a')) {
        event.preventDefault()
        flow.step(1)
      } else if (event.key === 'ArrowRight') {
        flow.step(1)
      } else if (event.key === 'ArrowLeft') {
        flow.step(-1)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [flow, prefs.autoAdvance])

  useEffect(() => {
    if (!gateOpen) return
    void getCardOverviewApi().then(setOverview).catch(() => undefined)
  }, [gateOpen])

  const allDone = useMemo(
    () => Boolean(session && visible.length && visible.every((i) => ['rated', 'waiting'].includes(session.queue[i].status))),
    [session, visible],
  )
  // 刷完那一刻重读小结（评分已送达后的数字）
  useEffect(() => {
    if (!allDone || flow.pendingCount) return
    void getCardOverviewApi().then(setOverview).catch(() => undefined)
  }, [allDone, flow.pendingCount])
  const finishKey = session ? `${session.round.round_id}:${session.queue.filter((c) => c.status !== 'unrated').length}:${session.queue.length}` : ''
  const showFinish = allDone && !flow.focus && dismissedFor !== finishKey

  const rated = useMemo(
    () => (session ? visible.filter((i) => session.queue[i].status === 'rated').length : 0),
    [session, visible],
  )

  const startStudy = () => {
    if (recapPending) markDayRecapShown(window.localStorage, new Date())
    setGateOpen(false)
  }

  if (flow.error) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 bg-qf-bg text-qf-muted">
        <p>{flow.error}</p>
        <button type="button" onClick={() => void flow.load()} className="rounded-xl bg-qf-amber px-4 py-2 text-sm font-semibold text-qf-ink-on-accent">重试</button>
      </div>
    )
  }
  if (!session) return <div className="flex h-full items-center justify-center bg-qf-bg text-qf-muted"><LoaderCircle className="size-5 animate-spin" /></div>

  const toneOf = (position: number): StripTone => {
    const card = session.queue[visible[position]]
    if (card.status !== 'rated') return 'open'
    return card.rating === 1 ? 'bad' : 'ok'
  }
  const editorState = unit ? editors[unit.palace_id] : undefined
  const shown = visible.map((i) => session.queue[i])
  const done = shown.length > 0 && shown.every((card) => card.status === 'rated' || card.status === 'waiting')
  const waitingNext = shown.filter((card) => card.status === 'waiting').sort((a, b) => (a.available_at ?? '').localeCompare(b.available_at ?? ''))[0]

  return (
    <div className="relative flex h-full min-h-0 flex-col gap-2 bg-qf-bg px-3 pb-[max(var(--safe-bottom),0.75rem)] pt-[calc(var(--safe-top)+0.5rem)] text-qf-ink lg:px-6">
      {gateOpen ? <CardFlowGate overview={overview} showYesterday={recapPending} onStart={startStudy} /> : null}
      <header className="flex flex-wrap items-center gap-2 pr-12 lg:pr-0">
        <button type="button" aria-label="切换页面" onClick={openAppNav} className="-ml-1 flex size-9 items-center justify-center rounded-xl text-qf-muted md:hidden">
          <LayoutGrid className="size-5" />
        </button>
        <h1 className="font-serif text-lg font-semibold text-qf-ink-strong">思维导图</h1>
        <span className="text-xs tabular-nums text-qf-muted">已评 {rated} / {visible.length}</span>
        {flow.focus ? (
          <button
            type="button"
            onClick={flow.clearFocus}
            title="取消，回到整轮"
            className="flex max-w-[50vw] items-center gap-1 rounded-full bg-qf-sky/15 px-2.5 py-1 text-[11px] text-qf-sky hover:bg-qf-sky/25"
          >
            <span className="truncate">只看 {flow.focus.titles.join('、')}</span>
            <X className="size-3 shrink-0" />
          </button>
        ) : null}
        <span className="flex-1" />
        <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-qf-muted" title="开着时只在「记得 / 轻松」后自动翻；忘记、困难留在这张卡上">
          <input
            type="checkbox"
            checked={prefs.autoAdvance}
            onChange={(event) => prefs.updateAutoAdvance(event.target.checked)}
            className="size-3.5 accent-[var(--color-qf-amber)]"
          />
          <span className="hidden sm:inline">评完</span>自动翻
        </label>
        {flow.pendingCount ? (
          <span className="flex items-center gap-1 text-[11px] text-qf-bad"><CloudOff className="size-3.5" /> {flow.pendingCount} 条待送达</span>
        ) : null}
        <Link to="/freestyle/quiz" className="rounded-xl border border-qf-border px-3 py-1.5 text-xs text-qf-ink-soft hover:bg-qf-glass-hover">去刷题</Link>
      </header>
      <NumberStrip
        count={visible.length}
        current={Math.max(0, visible.indexOf(index))}
        toneOf={toneOf}
        markedOf={(position) => session.queue[visible[position]].kind !== 'source'}
        onJump={(position) => flow.setIndex(visible[position])}
      />
      {flow.focus && flow.focus.outside_count > 0 ? (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-qf-sky/30 bg-qf-sky/10 px-4 py-2 text-sm">
          <span className="text-qf-ink-soft">
            {visible.length ? '这里只有今天到期的卡；' : '今天这里没有到期的卡；'}
            还有 <b className="text-qf-sky">{flow.focus.outside_count}</b> 张没到期
          </span>
          <button
            type="button"
            disabled={flow.addingEarly}
            onClick={() => void flow.addEarly()}
            className="rounded-xl bg-qf-sky px-3 py-1 text-xs font-semibold text-qf-ink-on-accent disabled:opacity-50"
          >
            {flow.addingEarly ? '加入中…' : '提前复习这些'}
          </button>
          <span className="text-[11px] text-qf-muted">评分照常改排期，没评的不受影响</span>
        </div>
      ) : null}
      {done && !showFinish ? (
        <div className="rounded-2xl border border-qf-ok/40 bg-qf-ok/10 px-4 py-2 text-sm">
          <span className="font-semibold text-qf-ok">{flow.focus ? '这几个宫殿的卡都评完了' : '这一轮的卡都评完了'}</span>
          {waitingNext ? <span className="ml-2 text-qf-muted">还有重练在等时间，最早 {clock(waitingNext.available_at)} 回来</span> : null}
        </div>
      ) : null}
      <main className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-[22px] border border-qf-border bg-qf-sheet">
        {showFinish ? (
          <CardFlowFinish
            summary={overview?.round ?? null}
            onWait={() => setDismissedFor(finishKey)}
            onSettle={() => navigate('/freestyle/quiz?settle=1')}
          />
        ) : item && unit ? (
          <>
            <div className="flex shrink-0 items-center gap-2 px-4 py-2.5 text-xs text-qf-muted">
              {KIND[item.kind] ? <span className="rounded-full bg-qf-violet/20 px-2 py-0.5 font-semibold text-qf-violet">{KIND[item.kind]} · 第 {item.occurrence} 次</span> : null}
              <span className="truncate">{unit.subject_name} · {unit.palace_title}</span>
            </div>
            {item.status === 'waiting' ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 text-qf-muted">
                <Clock className="size-6" />
                <p>这张{KIND[item.kind]}卡 {clock(item.available_at)} 再来，间隔开记得更牢</p>
                <button type="button" onClick={() => flow.step(1)} className="text-sm text-qf-sky">先看下一张</button>
              </div>
            ) : editorState ? (
              <div className="min-h-0 flex-1">
                <FreestyleUnitReviewFlipPanel
                  key={`${unit.unit_id}:${item.occurrence}:${session.round.round_id}`}
                  card={toCard(unit, item)}
                  session={{ palace_id: unit.palace_id, title: unit.palace_title } as never}
                  unit={{
                    anchor_uid: unit.anchor_uid,
                    id: unit.unit_id,
                    node_uids: unit.node_uids,
                    stage_index: unit.stage_index ?? 0,
                    interval_days: unit.interval_days ?? 0,
                    due_date: unit.due_date ?? null,
                    due: unit.due ?? false,
                  } as never}
                  roundId={session.round.round_id}
                  onScheduleAdjusted={() => void flow.load({ keepIndex: true })}
                  onUnitsReconciled={() => flow.load({ keepIndex: true })}
                  editorState={editorState}
                  freestyleFlipMode={prefs.flipMode}
                  onFreestyleFlipModeChange={prefs.updateFlipMode}
                  preferredZoom={prefs.mindmapZoom}
                  onUserZoomChange={prefs.updateMindmapZoom}
                  active
                  fullscreen={false}
                  onToggleFullscreen={() => undefined}
                />
              </div>
            ) : (
              <div className="flex flex-1 items-center justify-center text-qf-muted"><LoaderCircle className="size-5 animate-spin" /></div>
            )}
          </>
        ) : (
          <div className="flex flex-1 items-center justify-center text-sm text-qf-muted">
            {flow.focus ? '这几个宫殿今天没有要复习的卡。' : '今天没有要复习的卡。'}
          </div>
        )}
      </main>
      {item && !showFinish && item.status === 'rated' ? (
        <button
          type="button"
          onClick={() => flow.step(1)}
          className="flex h-10 items-center justify-center gap-1 rounded-2xl border border-qf-border text-sm text-qf-ink-soft sm:hidden"
        >
          下一张 <ArrowRight className="size-4" />
        </button>
      ) : null}
      {item && !showFinish ? (
        <div className="flex items-center gap-2">
          <button type="button" aria-label="上一张" onClick={() => flow.step(-1)} className="hidden size-11 shrink-0 items-center justify-center rounded-2xl border border-qf-border text-qf-muted sm:flex"><ArrowLeft className="size-4" /></button>
          <div className="min-w-0 flex-1">
            <CardRatingBar
              previews={session.previews[item.unit_id]}
              current={item.status === 'rated' ? item.rating : null}
              disabled={item.status === 'waiting'}
              onRate={(rating) => flow.rate(rating, { autoAdvance: autoAdvanceFor(rating) })}
            />
          </div>
          <button type="button" aria-label="下一张" onClick={() => flow.step(1)} className="hidden size-11 shrink-0 items-center justify-center rounded-2xl border border-qf-border text-qf-muted sm:flex"><ArrowRight className="size-4" /></button>
        </div>
      ) : null}
    </div>
  )
}
