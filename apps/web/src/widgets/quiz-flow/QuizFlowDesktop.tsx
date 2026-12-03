import { useState } from 'react'
import { ArrowLeft, ArrowRight, ChevronsLeft, LayoutGrid, LoaderCircle } from 'lucide-react'
import { ChapterRail, NumberStrip, QuestionCard, questionOutcome } from '@/modules/quiz-flow/public'
import { QuizFlowCharge } from './QuizFlowCharge'
import { QuizFlowListPanel } from './QuizFlowListPanel'
import { BatchDoneBanner, InlineWaitBanner, InterludeCard, SettledStrip, SprintPaceChip } from './QuizFlowPieces'
import { QuizFlowTopBar } from './QuizFlowTopBar'
import { QuizAiAskButton, QuizAiSheetSpacer } from '@/widgets/quiz-ai-ask'
import { mainStageAiTarget } from './quizFlowAiTarget'
import { PreviewStage } from './remediation/PreviewStage'
import { RemediationStage } from './remediation/RemediationStage'
import type { QuizFlowWorkspaceModel } from './useQuizFlowWorkspace'
import { cn } from '@/shared/lib/utils'

const RAIL_COLLAPSED_KEY = 'memory_anki.quiz_flow.rail_collapsed.v1'

/** 章节地图收起与否：记住学习者的选择，默认展开（保持原来的布局）。 */
function useRailCollapsed(): [boolean, () => void] {
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return window.localStorage.getItem(RAIL_COLLAPSED_KEY) === '1'
    } catch {
      return false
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
  if (!session || !progress) return null
  const flow = session.settings.flow
  const nextDisabled = position >= visible.length - 1 && vm.interlude == null && !vm.pendingInterludes.length
  const answeredHere = !vm.interludeItem && currentState?.resolved === true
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
        menu={vm.menu}
        scope={vm.scope}
        onClearScope={vm.railActions.onClearBatch}
        aiSlot={(
          <>
            <SprintPaceChip vm={vm} />
            {vm.stage === 'main' ? (
              <QuizAiAskButton variant="pill" target={mainStageAiTarget(vm)} onQuestionUpdated={(question) => vm.store.putQuestion(question)} />
            ) : null}
          </>
        )}
      />
      <div className="flex min-h-0 flex-1 gap-4">
        <main className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
          {vm.stage === 'preview' ? (
            <PreviewStage controller={vm.remediation} session={session} onEnterMain={() => vm.setStage('main')} shortcutsDisabled={vm.panel !== null} fontScalePercent={vm.fontScale.percent} />
          ) : vm.stage === 'remediation' ? (
            <RemediationStage controller={vm.remediation} store={vm.store} snapshot={snapshot} onBackToMain={() => vm.setStage('main')} shortcutsDisabled={vm.panel !== null} fontScalePercent={vm.fontScale.percent} />
          ) : (
            <>
              <QuizFlowCharge activeId={vm.currentId} activeState={currentState} questionIds={progress.question_ids} states={progress.states} roundId={session.round.round_id} />
              <div className="flex items-center gap-2">
                <button type="button" aria-label="题单" title="题单与做题配置" onClick={() => vm.setPanel('list')} className="qf-press flex h-8 shrink-0 items-center gap-1 rounded-xl border border-qf-border px-2.5 text-xs font-semibold text-qf-ink-soft hover:text-qf-ink">
                  <LayoutGrid className="size-3.5" /> 题单
                </button>
                <div className="min-w-0 flex-1">
                  <NumberStrip
                    count={visible.length}
                    current={position}
                    toneOf={(index) => questionOutcome(progress, visible[index])}
                    markedOf={(index) => Boolean(snapshot.questions.get(visible[index])?.marked)}
                    onJump={vm.jumpTo}
                  />
                </div>
              </div>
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
                  fontScalePercent={vm.fontScale.percent}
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
                />
                </div>
              ) : (
                <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-[22px] border border-qf-border text-qf-muted">
                  {visible.length ? <LoaderCircle className="size-5 animate-spin" /> : (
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
              <footer className="flex items-center justify-between">
                <span className="text-xs tabular-nums text-qf-faint">
                  {vm.scope?.all === false
                    ? `范围内 ${visible.filter((id) => progress.states[id]?.resolved).length} / ${visible.length} 已做 · 全部 ${progress.completed_ids.length} / ${progress.question_ids.length}`
                    : `${progress.completed_ids.length} / ${progress.question_ids.length} 已做`}
                </span>
                <div className="flex gap-2">
                  <button type="button" onClick={() => vm.resumeAt != null && vm.jumpTo(vm.resumeAt)} disabled={vm.resumeAt == null || (vm.resumeAt === position && !vm.interludeItem)} className="qf-press rounded-xl border border-qf-amber/50 px-4 py-2 text-sm text-qf-amber disabled:opacity-40">
                    接着做
                  </button>
                  <button type="button" onClick={vm.back} disabled={position <= 0} className="qf-press flex items-center gap-1 rounded-xl border border-qf-border px-4 py-2 text-sm text-qf-ink-soft disabled:opacity-40">
                    <ArrowLeft className="size-4" /> 上一题
                  </button>
                  <button
                    // 答完这题，「下一题」亮一下并轻轻呼吸：该走了。key 让每道题答完都重新播一次。
                    key={answeredHere ? `ready-${current?.id}` : 'idle'}
                    type="button"
                    onClick={vm.advance}
                    disabled={nextDisabled}
                    title="下一题（空格）"
                    className={cn(
                      'qf-press flex items-center gap-1.5 rounded-xl bg-qf-amber py-2 pl-5 pr-3 text-sm font-semibold text-qf-ink-on-accent shadow-[0_8px_20px_-10px_var(--color-qf-cta-shade)] disabled:opacity-40',
                      answeredHere && !nextDisabled && 'qf-m-cta-ready',
                    )}
                  >
                    下一题 <ArrowRight className="size-4" />
                    <kbd className="qf-kbd ml-0.5">空格</kbd>
                  </button>
                </div>
              </footer>
            </>
          )}
        </main>
        {railCollapsed ? (
          <button
            type="button"
            onClick={toggleRail}
            aria-label="展开章节地图"
            title="展开章节地图"
            className="qf-m-rail flex w-11 shrink-0 flex-col items-center gap-3 rounded-[22px] border border-qf-border bg-qf-sheet py-3 text-qf-muted transition-colors hover:bg-qf-glass-hover hover:text-qf-ink"
          >
            <ChevronsLeft className="size-4" />
            <span className="text-xs font-semibold [writing-mode:vertical-rl]">章节地图</span>
            <span className="text-[11px] tabular-nums text-qf-faint [writing-mode:vertical-rl]">{progress.completed_ids.length}/{progress.question_ids.length}</span>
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
