import { ArrowLeft, ArrowRight, LoaderCircle } from 'lucide-react'
import { ChapterRail, NumberStrip, QuestionCard, questionOutcome } from '@/modules/quiz-flow/public'
import { QuizFlowCharge } from './QuizFlowCharge'
import { BatchDoneBanner, InlineWaitBanner, InterludeCard } from './QuizFlowPieces'
import { QuizFlowTopBar } from './QuizFlowTopBar'
import { PreviewStage } from './remediation/PreviewStage'
import { RemediationStage } from './remediation/RemediationStage'
import type { QuizFlowWorkspaceModel } from './useQuizFlowWorkspace'

export function QuizFlowDesktop({ vm }: { vm: QuizFlowWorkspaceModel }) {
  const { session, progress, snapshot, answering, current, currentState, position, visible } = vm
  if (!session || !progress) return null
  const flow = session.settings.flow
  return (
    <div className="flex h-full min-h-0 flex-col gap-3 bg-qf-bg px-6 py-3 text-qf-ink">
      <QuizFlowTopBar
        stage={vm.stage}
        onStage={vm.setStage}
        counts={vm.counts}
        sync={snapshot.sync}
        pending={snapshot.pendingCount}
        onLookup={() => vm.setPanel('lookup')}
        onSettings={() => vm.setPanel('settings')}
        menu={vm.menu}
      />
      <div className="flex min-h-0 flex-1 gap-4">
        <main className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
          {vm.stage === 'preview' ? (
            <PreviewStage controller={vm.remediation} session={session} onEnterMain={() => vm.setStage('main')} />
          ) : vm.stage === 'remediation' ? (
            <RemediationStage controller={vm.remediation} store={vm.store} snapshot={snapshot} onBackToMain={() => vm.setStage('main')} />
          ) : (
            <>
              <QuizFlowCharge activeId={vm.currentId} activeState={currentState} questionIds={progress.question_ids} states={progress.states} roundId={session.round.round_id} />
              <NumberStrip
                count={visible.length}
                current={position}
                toneOf={(index) => questionOutcome(progress, visible[index])}
                markedOf={(index) => Boolean(snapshot.questions.get(visible[index])?.marked)}
                onJump={vm.goTo}
              />
              <BatchDoneBanner vm={vm} />
              <InlineWaitBanner vm={vm} />
              {vm.interludeItem ? (
                <InterludeCard vm={vm} />
              ) : current ? (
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
              ) : (
                <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-[22px] border border-qf-border text-qf-muted">
                  {visible.length ? <LoaderCircle className="size-5 animate-spin" /> : (
                    <>
                      <p>这个范围里没有题。</p>
                      <button type="button" onClick={() => vm.setPanel('settings')} className="text-sm text-qf-sky">调整做题设置</button>
                    </>
                  )}
                </div>
              )}
              <footer className="flex items-center justify-between">
                <span className="text-xs text-qf-faint">{progress.completed_ids.length} / {progress.question_ids.length} 已做</span>
                <div className="flex gap-2">
                  <button type="button" onClick={vm.back} disabled={position <= 0} className="flex items-center gap-1 rounded-xl border border-qf-border px-4 py-2 text-sm text-qf-ink-soft transition hover:-translate-y-px disabled:opacity-40">
                    <ArrowLeft className="size-4" /> 上一题
                  </button>
                  <button type="button" onClick={vm.advance} disabled={position >= visible.length - 1 && vm.interlude == null && !vm.pendingInterludes.length} className="flex items-center gap-1 rounded-xl bg-qf-amber px-5 py-2 text-sm font-semibold text-qf-ink-on-accent shadow-[0_8px_20px_-10px_var(--color-qf-cta-shade)] transition hover:-translate-y-px disabled:opacity-40">
                    下一题 <ArrowRight className="size-4" />
                  </button>
                </div>
              </footer>
            </>
          )}
        </main>
        <div className="flex w-[320px] shrink-0 rounded-[22px] border border-qf-border bg-qf-sheet p-3">
          <ChapterRail
            session={session}
            batchKeys={flow.batch_unit_ids ?? []}
            deferredUnitIds={flow.deferred_unit_ids ?? []}
            manualRatings={flow.manual_ratings ?? {}}
            activePalaceId={current?.palace_id ?? null}
            actions={vm.railActions}
          />
        </div>
      </div>
    </div>
  )
}
