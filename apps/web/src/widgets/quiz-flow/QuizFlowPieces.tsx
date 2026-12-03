import { LoaderCircle } from 'lucide-react'
import { PalaceMemoryLookupDialog } from '@/widgets/palace-memory-lookup'
import { questionIdsInKeys } from '@/modules/quiz-flow/public'
import { QuizFlowHistorySheet } from './QuizFlowHistorySheet'
import { RemediationQuestionView } from './remediation/RemediationQuestionView'
import { RangeSettleDialog } from './RangeSettleDialog'
import { SettleDialog } from './SettleDialog'
import { SettlementShow } from './SettlementShow'
import type { QuizFlowWorkspaceModel } from './useQuizFlowWorkspace'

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
      {vm.settlement ? <SettlementShow kind={vm.settlement.kind} summary={vm.settlement.summary} onClose={() => vm.setSettlement(null)} /> : null}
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
