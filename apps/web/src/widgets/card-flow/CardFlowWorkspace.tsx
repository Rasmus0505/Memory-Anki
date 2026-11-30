import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, ArrowRight, Clock, CloudOff, LoaderCircle } from 'lucide-react'
import { Link } from 'react-router-dom'
import { getPalaceEditorApi } from '@/modules/content/public'
import { FreestyleUnitReviewFlipPanel } from '@/modules/practice/ui/freestyle/components/FreestyleUnitReviewFlipPanel'
import { NumberStrip, type StripTone } from '@/modules/quiz-flow/public'
import type { FreestyleReviewUnitCard, MindMapEditorState } from '@/shared/api/contracts'
import { isKeyboardShortcutSuspended } from '@/shared/keyboard/keyboardTargets'
import { coerceEditorDoc } from '@/shared/lib/mindmap-split-marks/splitMarks'
import { CardRatingBar } from './CardRatingBar'
import type { CardItem, CardUnit } from './cardFlowApi'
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
export function CardFlowWorkspace() {
  const flow = useCardFlow()
  const { session, index } = flow
  const [editors, setEditors] = useState<Record<number, MindMapEditorState | null>>({})
  const [autoAdvance] = useState(true)
  const item = session?.queue[index]
  const unit = item ? session?.units[item.unit_id] : undefined

  // 当前与接下来两张卡所在宫殿的导图提前读好，翻卡不等网络。
  useEffect(() => {
    if (!session) return
    const ids = new Set<number>()
    for (const card of session.queue.slice(index, index + 3)) {
      const u = session.units[card.unit_id]
      if (u) ids.add(u.palace_id)
    }
    for (const id of ids) {
      if (id in editors) continue
      void loadEditor(id).then((state) => setEditors((current) => ({ ...current, [id]: state })))
    }
  }, [editors, index, session])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      // 导图编辑器打开、或焦点在输入框里时，快捷键让路。
      if (isKeyboardShortcutSuspended() || target?.closest('input, textarea, [contenteditable="true"]')) return
      if (['1', '2', '3', '4'].includes(event.key)) {
        event.preventDefault()
        flow.rate(Number(event.key), { autoAdvance })
      } else if (event.key === 'ArrowRight') {
        flow.setIndex((i) => Math.min((session?.queue.length ?? 1) - 1, i + 1))
      } else if (event.key === 'ArrowLeft') {
        flow.setIndex((i) => Math.max(0, i - 1))
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [autoAdvance, flow, session?.queue.length])

  const rated = useMemo(() => session?.queue.filter((card) => card.status === 'rated').length ?? 0, [session])

  if (flow.error) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 bg-qf-bg text-qf-muted">
        <p>{flow.error}</p>
        <button type="button" onClick={() => void flow.load()} className="rounded-xl bg-qf-amber px-4 py-2 text-sm font-semibold text-qf-ink-on-accent">重试</button>
      </div>
    )
  }
  if (!session) return <div className="flex h-full items-center justify-center bg-qf-bg text-qf-muted"><LoaderCircle className="size-5 animate-spin" /></div>

  const toneOf = (i: number): StripTone => {
    const card = session.queue[i]
    if (card.status !== 'rated') return 'open'
    return card.rating === 1 ? 'bad' : 'ok'
  }
  const editorState = unit ? editors[unit.palace_id] : undefined
  const done = session.queue.length > 0 && session.queue.every((card) => card.status === 'rated' || card.status === 'waiting')
  const waitingNext = session.queue.filter((card) => card.status === 'waiting').sort((a, b) => (a.available_at ?? '').localeCompare(b.available_at ?? ''))[0]

  return (
    <div className="flex h-full min-h-0 flex-col gap-2 bg-qf-bg px-3 py-3 text-qf-ink lg:px-6">
      <header className="flex flex-wrap items-center gap-2 pr-12 lg:pr-0">
        <h1 className="font-serif text-lg font-semibold text-qf-ink-strong">随心</h1>
        <span className="text-xs tabular-nums text-qf-muted">已评 {rated} / {session.queue.length}</span>
        <span className="flex-1" />
        {flow.pendingCount ? (
          <span className="flex items-center gap-1 text-[11px] text-qf-bad"><CloudOff className="size-3.5" /> {flow.pendingCount} 条待送达</span>
        ) : null}
        <Link to="/freestyle/quiz" className="rounded-xl border border-qf-border px-3 py-1.5 text-xs text-qf-ink-soft hover:bg-qf-glass-hover">去刷题</Link>
      </header>
      <NumberStrip count={session.queue.length} current={index} toneOf={toneOf} markedOf={(i) => session.queue[i].kind !== 'source'} onJump={flow.setIndex} />
      {done ? (
        <div className="rounded-2xl border border-qf-ok/40 bg-qf-ok/10 px-4 py-2 text-sm">
          <span className="font-semibold text-qf-ok">这一轮的卡都评完了</span>
          {waitingNext ? <span className="ml-2 text-qf-muted">还有重练在等时间，最早 {clock(waitingNext.available_at)} 回来</span> : null}
        </div>
      ) : null}
      <main className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-[22px] border border-qf-border bg-qf-sheet">
        {item && unit ? (
          <>
            <div className="flex items-center gap-2 px-4 pt-3 text-xs text-qf-muted">
              {KIND[item.kind] ? <span className="rounded-full bg-qf-violet/20 px-2 py-0.5 font-semibold text-qf-violet">{KIND[item.kind]} · 第 {item.occurrence} 次</span> : null}
              <span className="truncate">{unit.subject_name} · {unit.palace_title}</span>
            </div>
            {item.status === 'waiting' ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 text-qf-muted">
                <Clock className="size-6" />
                <p>这张{KIND[item.kind]}卡 {clock(item.available_at)} 再来，间隔开记得更牢</p>
                <button type="button" onClick={() => flow.setIndex((i) => Math.min(session.queue.length - 1, i + 1))} className="text-sm text-qf-sky">先看下一张</button>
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
          <div className="flex flex-1 items-center justify-center text-sm text-qf-muted">今天没有要复习的卡。</div>
        )}
      </main>
      {item ? (
        <div className="flex items-center gap-2">
          <button type="button" aria-label="上一张" onClick={() => flow.setIndex((i) => Math.max(0, i - 1))} className="hidden size-11 shrink-0 items-center justify-center rounded-2xl border border-qf-border text-qf-muted sm:flex"><ArrowLeft className="size-4" /></button>
          <div className="min-w-0 flex-1">
            <CardRatingBar
              previews={session.previews[item.unit_id]}
              current={item.status === 'rated' ? item.rating : null}
              disabled={item.status === 'waiting'}
              onRate={(rating) => flow.rate(rating, { autoAdvance })}
            />
          </div>
          <button type="button" aria-label="下一张" onClick={() => flow.setIndex((i) => Math.min(session.queue.length - 1, i + 1))} className="hidden size-11 shrink-0 items-center justify-center rounded-2xl border border-qf-border text-qf-muted sm:flex"><ArrowRight className="size-4" /></button>
        </div>
      ) : null}
    </div>
  )
}
