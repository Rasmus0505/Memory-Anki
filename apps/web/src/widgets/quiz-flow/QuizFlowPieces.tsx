import { useEffect, useRef, useState } from 'react'
import { LoaderCircle } from 'lucide-react'
import { cn } from '@/shared/lib/utils'
import { PalaceMemoryLookupDialog } from '@/widgets/palace-memory-lookup'
import { questionIdsInKeys } from '@/modules/quiz-flow/public'
import { QuizFlowHistorySheet } from './QuizFlowHistorySheet'
import { RemediationQuestionView } from './remediation/RemediationQuestionView'
import { RangeSettleDialog } from './RangeSettleDialog'
import { SettleDialog } from './SettleDialog'
import { SettlementShow } from './SettlementShow'
import type { QuizFlowWorkspaceModel } from './useQuizFlowWorkspace'

const shortDay = (day: string) => day.slice(5).replace('-', '/')

/** onlyWhenBehind: the chip stays silent while the sprint is on track and only appears to warn. */
export function SprintPaceChip({ vm, onlyWhenBehind = false }: { vm: QuizFlowWorkspaceModel; onlyWhenBehind?: boolean }) {
  const pace = vm.session?.sprint
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    if (!open) return
    const close = (event: PointerEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false)
    }
    window.addEventListener('pointerdown', close)
    return () => window.removeEventListener('pointerdown', close)
  }, [open])
  if (!pace || !pace.total_questions) return null
  const done = pace.remaining_questions === 0 || Boolean(pace.ended)
  if (onlyWhenBehind && !open && (done || pace.on_track)) return null
  const tone = done || pace.on_track ? 'text-qf-ok' : 'text-qf-amber'
  return (
    <div ref={ref} className="relative shrink-0">
      <button
        type="button"
        aria-label={`新宫殿冲刺：${done ? '已学完' : pace.on_track ? '能按时学完' : '按现在速度来不及'}`}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className={cn('flex h-8 items-center gap-1 rounded-full bg-qf-glass px-2.5 text-xs font-semibold tabular-nums', tone)}
      >
        <span aria-hidden className={cn('size-1.5 rounded-full', done || pace.on_track ? 'bg-qf-ok' : 'bg-qf-amber')} />
        {shortDay(pace.target_date)}
      </button>
      {open ? (
        <div role="dialog" aria-label="新宫殿冲刺进度" className="absolute right-0 top-10 z-50 w-[260px] rounded-2xl border border-qf-border-strong bg-qf-sheet p-3 text-[13px] leading-relaxed text-qf-ink-soft shadow-[0_24px_60px_-20px_var(--color-qf-shadow)]">
          <p className={cn('font-semibold', tone)}>
            {pace.ended ? `新学已结束（还有 ${pace.remaining_questions} 题没学），现在只复习` : done ? '新宫殿全部学完了' : pace.on_track ? `能在 ${shortDay(pace.target_date)} 前学完` : `按现在的速度，${shortDay(pace.target_date)} 前学不完`}
          </p>
          {done ? null : (
            <>
              <p className="mt-1">还剩 <b className="text-qf-ink">{pace.remaining_questions}</b> 题 · {pace.days_left} 天，每天要做 <b className="text-qf-ink">{pace.need_per_day}</b> 题</p>
              <p>
                {pace.recent_window_days
                  ? `近 ${pace.recent_window_days} 天平均每天新学 ${pace.recent_per_day} 题${pace.projected_finish ? `，照这样 ${pace.projected_finish} 学完` : ''}`
                  : '今天刚开始，明天起显示实际速度'}
              </p>
            </>
          )}
          <p className="mt-1.5 text-[11.5px] text-qf-faint">已学 {pace.learned_questions} / {pace.total_questions} 题（每道题做过一次算学过）。没学完的每天自动重新平均分到剩下的日子；复习按 FSRS 到期安排，不算在这里。</p>
        </div>
      ) : null}
    </div>
  )
}

/** 有范围被「结算」掉时常驻一行：说明为什么题少了，并给出一键放回。 */
export function SettledStrip({ vm }: { vm: QuizFlowWorkspaceModel }) {
  const scopes = vm.settledScopes
  if (!scopes.length) return null
  return (
    <div className="flex items-center gap-2 rounded-xl border border-qf-border bg-qf-glass px-3 py-1.5 text-xs text-qf-muted">
      <span className="min-w-0 flex-1 truncate">已结算、本轮不再出题：<span className="text-qf-ink-soft">{scopes.map((scope) => scope.title).join('、')}</span></span>
      <button type="button" onClick={vm.restoreAllSettled} className="shrink-0 rounded-lg px-2 py-1 font-semibold text-qf-sky hover:bg-qf-glass-hover">全部放回</button>
    </div>
  )
}

/** 「答错当场等」模式下，AI 正在为这道错题出题时的提示条。 */
export function InlineWaitBanner({ vm }: { vm: QuizFlowWorkspaceModel }) {
  const { currentId, currentState, remediation } = vm
  const waiting = currentId != null && currentState?.resolved && currentState.correct === false
    && remediation.doc.mode === 'ai' && remediation.doc.trigger === 'inline' && remediation.doc.placement === 'insert'
    && remediation.chains.find((chain) => chain.rootId === currentId)?.status === 'generating'
  if (!waiting) return null
  return (
    <div className="qf-m-banner flex items-center gap-2 rounded-2xl border border-qf-sky/40 bg-qf-sky/10 px-4 py-2 text-sm text-qf-ink">
      <LoaderCircle className="size-4 animate-spin text-qf-sky" />
      <span className="flex-1">AI 正在为这道错题出 R1 补漏题，出好后点「下一题」先做它</span>
      <button type="button" onClick={() => vm.goTo(vm.position + 1)} className="rounded-lg px-2 py-1 text-xs text-qf-muted hover:bg-qf-glass">不等了</button>
    </div>
  )
}

export function BatchDoneBanner({ vm }: { vm: QuizFlowWorkspaceModel }) {
  if (!vm.batchDone || !vm.progress) return null
  const wrong = vm.visible.filter((id) => vm.progress?.states[id]?.correct === false).length
  return (
    <div className="qf-m-banner flex flex-wrap items-center gap-2 rounded-2xl border border-qf-ok/40 bg-qf-ok/10 px-4 py-2 text-sm">
      <span className="font-semibold text-qf-ok">勾选范围的真题做完了</span>
      <span className="text-qf-muted">错 {wrong} 题</span>
      <span className="flex-1" />
      {wrong ? <button type="button" onClick={() => vm.setStage('remediation')} className="rounded-lg px-3 py-1 text-qf-bad hover:bg-qf-glass">去补漏</button> : null}
      <button type="button" onClick={vm.railActions.onClearBatch} className="rounded-lg px-3 py-1 text-qf-ink hover:bg-qf-glass">做全部题目</button>
    </div>
  )
}

export function InterludeCard({ vm }: { vm: QuizFlowWorkspaceModel }) {
  const item = vm.interludeItem
  if (!item) return null
  const parent = item.parentId < 0 ? vm.remediation.doc.questions[item.parentId]?.question : vm.snapshot.questions.get(item.parentId)
  return (
    <RemediationQuestionView
      item={item}
      inserted
      parentStem={parent?.stem ?? ''}
      context={[vm.remediation.palaceTitle(item.palaceId), item.batchNumber != null ? `第 ${item.batchNumber} 批` : null].filter(Boolean).join(' · ')}
      state={vm.remediation.doc.states[item.question.id]}
      onStateChange={(updater) => vm.remediation.updateState(item.question.id, updater)}
      fontScalePercent={vm.fontScale.percent}
      interactionRef={vm.interactionRef}
    />
  )
}

/** 设置、结算、历史、查看宫殿：电脑和手机共用。 */
export function QuizFlowOverlays({ vm }: { vm: QuizFlowWorkspaceModel }) {
  const { session, progress, panel, setPanel, remediation, lookupFocus, lookupTarget, current, currentId } = vm
  if (!session || !progress) return null
  return (
    <>
      {panel === 'settle' ? (
        <SettleDialog
          session={session}
          progress={progress}
          onClose={() => setPanel(null)}
          remediationOpen={remediation.allChains.filter((chain) => !['cleared', 'mastered', 'let_go', 'maxed'].includes(chain.status)).length}
          onConfirm={vm.confirmRoundSettle}
        />
      ) : null}
      {panel === 'range-settle' && vm.rangeSettle ? (() => {
        const summary = vm.summarize(vm.rangeSettle.keys, vm.rangeSettle.title)
        if (!summary) return null
        const scopeIds = questionIdsInKeys(session, vm.rangeSettle.keys)
        return (
          <RangeSettleDialog
            summary={summary}
            onClose={() => setPanel(null)}
            onConfirm={vm.confirmRangeSettle}
            onGoUnfinished={() => {
              setPanel(null)
              vm.railActions.onOnlyBatch(vm.rangeSettle?.keys ?? [])
              vm.railActions.onFocusQuestions(scopeIds.filter((id) => !progress.states[id]?.resolved))
            }}
          />
        )
      })() : null}
      {vm.settlement ? <SettlementShow kind={vm.settlement.kind} summary={vm.settlement.summary} onClose={() => vm.setSettlement(null)} onUndo={vm.settlement.undo ? () => void vm.undoSettlement() : undefined} /> : null}
      {panel === 'history' ? <QuizFlowHistorySheet onClose={() => setPanel(null)} /> : null}
      <PalaceMemoryLookupDialog
        key={panel !== 'lookup' ? 'lookup-closed' : lookupTarget ? `lookup-rail-${lookupTarget.palaceId}-${lookupTarget.nodeUids[0] ?? ''}` : `lookup-${currentId}`}
        open={panel === 'lookup'}
        onOpenChange={(open) => setPanel(open ? 'lookup' : null)}
        currentPalaceId={lookupTarget?.palaceId ?? lookupFocus.palaceIdOverride ?? current?.palace_id ?? null}
        followCurrentPalace
        focusNodeUid={lookupTarget ? lookupTarget.nodeUids[0] ?? null : lookupFocus.focusNodeUids[0] ?? null}
        focusNodeUids={lookupTarget ? lookupTarget.nodeUids : lookupFocus.focusNodeUids}
        focusPending={lookupTarget ? false : lookupFocus.pending}
      />
    </>
  )
}
