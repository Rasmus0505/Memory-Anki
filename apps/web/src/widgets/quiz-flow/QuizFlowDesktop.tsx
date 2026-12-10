import { useEffect, useState } from 'react'
import { ChevronsLeft } from 'lucide-react'
import { ChapterRail, QuestionCard } from '@/modules/quiz-flow/public'
import { Skeleton } from '@/shared/components/ui/skeleton'
import { QuizFlowCharge } from './QuizFlowCharge'
import { QuizFlowEngineStrip, QuizFlowGoal } from './QuizFlowEngine'
import { QuizFlowFooter } from './QuizFlowFooter'
import { QuizFlowListPanel } from './QuizFlowListPanel'
import { BatchDoneBanner, InlineWaitBanner, InterludeCard, SettledStrip, SprintPaceChip } from './QuizFlowPieces'
import { QuizFlowTopBar } from './QuizFlowTopBar'
import { QuizAiAskButton, QuizAiSheetSpacer } from '@/widgets/quiz-ai-ask'
import { mainStageAiTarget } from './quizFlowAiTarget'
import { PreviewStage } from './remediation/PreviewStage'
import { RemediationStage } from './remediation/RemediationStage'
import type { QuizFlowWorkspaceModel } from './useQuizFlowWorkspace'
import { useRouteActiveRef } from '@/shared/routing/RouteResidency'

const RAIL_COLLAPSED_KEY = 'memory_anki.quiz_flow.rail_collapsed.v1'

/** 章节地图收起与否：记住学习者的选择；默认收成右边缘的把手，把宽度让给题目。 */
function useRailCollapsed(): [boolean, () => void] {
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return window.localStorage.getItem(RAIL_COLLAPSED_KEY) !== '0'
    } catch {
      return true
    }
  })
  const toggle = () => {
    const next = !collapsed
    setCollapsed(next)
    try {
      window.localStorage.setItem(RAIL_COLLAPSED_KEY, next ? '1' : '0')
    } catch {
      // private mode: remembered for this session only
    }
  }
  return [collapsed, toggle]
}

export function QuizFlowDesktop({ vm }: { vm: QuizFlowWorkspaceModel }) {
  const { session, progress, snapshot, answering, current, currentState, position, visible } = vm
  const [railCollapsed, toggleRail] = useRailCollapsed()
  const { setPanel, panel, stage } = vm
  // L 开关题单，M 开关章节地图（输入框里、带修饰键时不触发）。
  const routeActiveRef = useRouteActiveRef()
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!routeActiveRef.current) return // 页面在后台常驻时不响应键盘
      if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return
      const target = event.target as HTMLElement | null
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return
      const key = event.key.toLowerCase()
      if (key === 'l' && stage === 'main' && (panel === null || panel === 'list')) {
        event.preventDefault()
        setPanel(panel === 'list' ? null : 'list')
      } else if (key === 'm' && panel === null) {
        event.preventDefault()
        toggleRail()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [routeActiveRef, panel, setPanel, stage, toggleRail])
  if (!session || !progress) return null
  const flow = session.settings.flow
  const nextDisabled = position >= visible.length - 1 && vm.interlude == null && !vm.pendingInterludes.length
  const answeredHere = !vm.interludeItem && currentState?.resolved === true
  const canResume = vm.resumeAt != null && (vm.resumeAt !== position || Boolean(vm.interludeItem))
  const doneInScope = visible.filter((id) => progress.states[id]?.resolved).length
  const progressLabel = vm.scope?.all === false
    ? `范围内 ${doneInScope} / ${visible.length} 已做 · 全部 ${progress.completed_ids.length} / ${progress.question_ids.length}`
    : `${progress.completed_ids.length} / ${progress.question_ids.length} 已做`
  return (
    // While the AI 问 dock is open on the right, the page gives up its width (--qf-ai-dock-w).
    <div
      className="flex h-full min-h-0 flex-col gap-3 bg-qf-bg py-3 pl-6 text-qf-ink transition-[padding] duration-200"
      style={{ paddingRight: 'calc(var(--qf-ai-dock-w, 0px) + 1.5rem)' }}
    >
      <QuizFlowTopBar
        stage={vm.stage}
        onStage={vm.setStage}
        counts={vm.counts}
        sync={snapshot.sync}
        pending={snapshot.pendingCount}
        onLookup={() => vm.setPanel('lookup')}
        onSettings={() => vm.setPanel('settings')}
        onList={() => vm.setPanel('list')}
        onToggleMap={toggleRail}
        onSettle={() => vm.setPanel('settle')}
        mapOpen={!railCollapsed}
        menu={vm.menu}
        scope={vm.scope}
        onClearScope={vm.railActions.onClearBatch}
        statusSlot={<><QuizFlowGoal vm={vm} /><SprintPaceChip vm={vm} onlyWhenBehind /></>}
      />
      <div className="flex min-h-0 flex-1 gap-4">
        <main className="relative mx-auto flex min-h-0 w-full min-w-0 max-w-[980px] flex-1 flex-col gap-2">
          {vm.stage === 'preview' ? (
            <PreviewStage controller={vm.remediation} session={session} onEnterMain={() => vm.setStage('main')} shortcutsDisabled={vm.panel !== null} fontScalePercent={vm.fontScale.percent} />
          ) : vm.stage === 'remediation' ? (
            <RemediationStage controller={vm.remediation} store={vm.store} snapshot={snapshot} onBackToMain={() => vm.setStage('main')} shortcutsDisabled={vm.panel !== null} fontScalePercent={vm.fontScale.percent} />
          ) : (
            <>
              <QuizFlowProgressLine
                done={doneInScope}
                total={visible.length}
                label={progressLabel}
              />
              <SettledStrip vm={vm} />
              <BatchDoneBanner vm={vm} />
              <InlineWaitBanner vm={vm} />
              {vm.interludeItem ? (
                <InterludeCard vm={vm} />
              ) : current ? (
                // 换题时整张卡顺着翻题方向滑进来（key 变了就重新播一次）。
                <div key={current.id} data-dir={vm.direction} className="qf-m-card flex min-h-0 flex-1 flex-col">
                <QuestionCard
                  question={current}
                  state={currentState}
                  position={position + 1}
                  total={visible.length}
                  palaceTitle={vm.palaceTitle.get(current.palace_id ?? 0) ?? ''}
                  fontScalePercent={Math.round(vm.fontScale.percent * 1.08)}
                  interactionRef={vm.interactionRef}
                  editing={answering.editingId === current.id}
                  saving={answering.saving}
                  onStateChange={(updater) => answering.updateState(current.id, updater)}
                  onChoiceResolve={(optionId, correct) => answering.resolveChoice(current, optionId, correct)}
                  onShortAnswerSubmit={() => answering.orchestration.handleShortAnswerSubmit(current.id)}
                  getDurationMs={answering.dwell.elapsedMs}
                  onToggleMark={(marked) => void answering.toggleMark(current, marked)}
                  onEdit={() => answering.setEditingId(current.id)}
                  onCancelEdit={() => answering.setEditingId(null)}
                  onSaveEdit={(form) => void answering.saveEdit(current, form)}
                  onDelete={() => void answering.deleteQuestion(current)}
                  comboScopeKey={`quiz-flow:${session.round.round_id}`}
                  topSlot={<QuizFlowEngineStrip vm={vm} className="-mt-1 mb-2" />}
                />
                </div>
              ) : (
                <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-[22px] border border-qf-border text-qf-muted">
                  {visible.length ? <QuestionSkeleton /> : (
                    <>
                      {vm.settledScopes.length ? (
                        <>
                          <p>这里的题都已结算，本轮不再出题。</p>
                          <button type="button" onClick={vm.restoreAllSettled} className="rounded-xl bg-qf-amber px-4 py-2 text-sm font-semibold text-qf-ink-on-accent">放回本轮</button>
                        </>
                      ) : (
                        <>
                          <p>这个范围里没有题。</p>
                          <button type="button" onClick={() => vm.setPanel('settings')} className="text-sm text-qf-sky">调整做题设置</button>
                        </>
                      )}
                    </>
                  )}
                </div>
              )}
              {vm.stage === 'main' ? (
                <QuizAiAskButton
                  variant="fab"
                  className="absolute bottom-[68px] right-3 z-10"
                  target={mainStageAiTarget(vm)}
                  onQuestionUpdated={(question) => vm.store.putQuestion(question)}
                />
              ) : null}
              <QuizFlowFooter
                lead={<QuizFlowCharge size="compact" activeId={vm.currentId} activeState={currentState} questionIds={progress.question_ids} states={progress.states} roundId={session.round.round_id} />}
                extra={canResume ? (
                  <button type="button" onClick={() => vm.resumeAt != null && vm.jumpTo(vm.resumeAt)} title="跳到第一道还没做的题" className="qf-press h-10 rounded-xl px-3 text-sm font-medium text-qf-amber hover:bg-qf-amber/10">
                    接着做
                  </button>
                ) : null}
                canUndo={Boolean(vm.interludeItem ? vm.remediation.doc.states[vm.interludeItem.question.id]?.resolved : currentState && Object.keys(currentState).length)}
                onUndo={vm.resetCurrentAnswer}
                canPrev={position > 0}
                onPrev={vm.back}
                canNext={!nextDisabled}
                onNext={vm.advance}
                answered={answeredHere}
                readyKey={current?.id}
                finish={answeredHere ? {
                  label: vm.unfinishedCount > 0 ? `去未完成（剩 ${vm.unfinishedCount} 题）` : '完成并结算',
                  onClick: vm.finishMain,
                } : null}
              />
            </>
          )}
        </main>
        {railCollapsed ? (
          <button
            type="button"
            onClick={toggleRail}
            aria-label="展开章节地图"
            title="展开章节地图"
            className="qf-m-rail -mr-3 flex w-8 shrink-0 flex-col items-center gap-2 self-center rounded-l-2xl border border-r-0 border-qf-border bg-qf-sheet py-4 text-qf-muted transition-colors hover:bg-qf-glass-hover hover:text-qf-ink"
          >
            <ChevronsLeft className="size-4" />
            <span className="text-xs font-semibold [writing-mode:vertical-rl]">章节地图</span>
            <kbd className="qf-kbd">M</kbd>
          </button>
        ) : (
          <div className="qf-m-rail flex w-[320px] shrink-0 rounded-[22px] border border-qf-border bg-qf-sheet p-3">
            <ChapterRail
              session={session}
              batchKeys={flow.batch_unit_ids ?? []}
              deferredUnitIds={flow.deferred_unit_ids ?? []}
              manualRatings={flow.manual_ratings ?? {}}
              settledKeys={vm.settledKeys}
              openWrongIds={vm.openWrongIds}
              activePalaceId={current?.palace_id ?? null}
              actions={vm.railActions}
              onCollapse={toggleRail}
            />
          </div>
        )}
      </div>
      <QuizAiSheetSpacer />
      {vm.panel === 'list' || vm.panel === 'settings' ? <QuizFlowListPanel key={vm.panel} vm={vm} variant="drawer" /> : null}
    </div>
  )
}

/** 一根细进度线：本范围已做多少，悬停看具体数字。 */
function QuizFlowProgressLine({ done, total, label }: { done: number; total: number; label: string }) {
  const ratio = total > 0 ? Math.min(1, done / total) : 0
  return (
    <div role="progressbar" aria-label={label} title={label} aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} className="h-1 shrink-0 overflow-hidden rounded-full bg-qf-glass">
      <div className="h-full rounded-full bg-qf-amber transition-[width] duration-(--duration-enter) ease-(--ease-smooth)" style={{ width: `${ratio * 100}%` }} />
    </div>
  )
}

/** 题目还在路上时先摆出题卡的骨架，不转圈。 */
function QuestionSkeleton() {
  return (
    <div aria-label="正在读取题目" className="flex w-full max-w-[720px] flex-col gap-3 self-stretch px-6 opacity-60">
      <Skeleton className="h-5 w-2/3 bg-qf-glass" />
      <Skeleton className="h-4 w-1/2 bg-qf-glass" />
      {[0, 1, 2, 3].map((index) => <Skeleton key={index} className="h-12 w-full rounded-2xl bg-qf-glass" />)}
    </div>
  )
}
