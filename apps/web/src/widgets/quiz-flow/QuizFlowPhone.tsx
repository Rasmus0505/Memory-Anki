import { createPortal } from 'react-dom'
import type { Ref } from 'react'
import { ArrowRight, ChevronsRight, CloudOff, LayoutGrid, ListTree, Menu, X } from 'lucide-react'
import { ChapterRail } from '@/modules/quiz-flow/public'
import { QuizFlowListPanel } from './QuizFlowListPanel'
import { QuizFlowCoins } from './QuizFlowCoins'
import { AiTaskCenterButton } from '@/shared/ai-tasks/AiTaskCenterButton'
import { openAppNav } from '@/shared/lib/appNav'
import { usePhoneOverlayLock } from '@/shared/lib/phoneOverlay'
import { cn } from '@/shared/lib/utils'
import { PwaQuizSwipeStage } from '@/widgets/quiz-flow/shared-stage/pwa-feed/PwaQuizSwipeStage'
import { QuizFlowCharge } from './QuizFlowCharge'
import { QuizAiAskButton, QuizAiSheetSpacer } from '@/widgets/quiz-ai-ask'
import { mainStageAiTarget } from './quizFlowAiTarget'
import { QuizFlowEngineStrip, QuizFlowGoal } from './QuizFlowEngine'
import { BatchDoneBanner, InlineWaitBanner, InterludeCard, SettledStrip, SprintPaceChip } from './QuizFlowPieces'
import { ScopeChip, useQuizSoundToggle, type MenuItem, type QuizStage } from './QuizFlowTopBar'
import { PreviewStage } from './remediation/PreviewStage'
import { RemediationStage } from './remediation/RemediationStage'
import type { QuizFlowWorkspaceModel } from './useQuizFlowWorkspace'
import { PopMenu, useStageSlider } from './QuizFlowMotion'

function StagePill({ ref, active, name, detail, badge, onClick }: { ref?: Ref<HTMLButtonElement>; active: boolean; name: string; detail: string; badge?: number; onClick: () => void }) {
  // 手机上只有当前阶段显示进度，其余只显示名字（补漏有待做时加个小数字），避免挤掉。
  return (
    <button
      ref={ref}
      type="button"
      aria-pressed={active}
      aria-label={`${name} ${detail}`.trim()}
      onClick={onClick}
      className={cn('relative z-[1] h-8 shrink-0 rounded-full px-2.5 text-xs font-semibold tabular-nums transition-colors duration-200 active:scale-95', active ? 'text-qf-ink' : 'text-qf-muted')}
    >
      {active && detail ? `${name} ${detail}` : name}
      {!active && badge ? <span className="ml-1 rounded-full bg-qf-bad px-1.5 text-[10px] text-qf-ink-on-accent">{badge}</span> : null}
    </button>
  )
}

/**
 * 手机：顶栏一行（阶段、AI 任务、章节地图、⋯），题卡沿用已调好的抖音式上下滑；
 * 章节地图从右侧划出。内容区占满屏幕高度。
 */
export function QuizFlowPhone({ vm }: { vm: QuizFlowWorkspaceModel }) {
  const { session, progress, snapshot, answering, current, currentState, position, visible } = vm
  usePhoneOverlayLock(vm.panel !== null)
  const slider = useStageSlider(vm.stage)
  const [soundOn, toggleSound] = useQuizSoundToggle()
  if (!session || !progress) return null
  const flow = session.settings.flow
  const stages: { key: QuizStage; name: string; detail: string; badge?: number }[] = [
    { key: 'preview', name: '预习', detail: vm.counts.preview },
    { key: 'main', name: '真题', detail: vm.counts.main },
    { key: 'remediation', name: '补漏', detail: vm.counts.remediation, badge: vm.remediation.summary.pendingQuestions || undefined },
  ]
  const menu: MenuItem[] = [
    { label: '查看宫殿', onSelect: () => vm.setPanel('lookup'), disabled: !current },
    { label: '做题配置', onSelect: () => vm.setPanel('settings') },
    ...vm.menu,
    { label: '结算本轮', onSelect: () => vm.setPanel('settle') },
    { label: soundOn ? '关闭音效' : '打开音效', onSelect: toggleSound },
  ]
  const prevId = visible[position - 1]
  const nextId = visible[position + 1]
  const offline = snapshot.sync === 'offline' || snapshot.sync === 'error'
  return (
    <div className="flex h-full min-h-0 flex-col bg-qf-bg text-qf-ink" style={{ paddingTop: 'var(--safe-top)' }}>
      {/* 右侧留出位置给全局悬浮录制按钮 */}
      <header className="flex items-center gap-1 py-1.5 pl-1 pr-12">
        {/* 沉浸页没有底栏：左上角固定一个出口，和刷卡页同一位置、同一图标 */}
        <button type="button" aria-label="切换页面" title="切换页面" onClick={openAppNav} className="flex size-8 shrink-0 items-center justify-center rounded-xl text-qf-muted transition active:scale-90">
          <Menu className="size-5" />
        </button>
        <nav className="relative flex min-w-0 flex-1 items-center gap-1 overflow-x-auto rounded-full bg-qf-glass p-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" aria-label="学习阶段">
          <span aria-hidden className="qf-m-slider rounded-full bg-qf-elevated" style={slider.style} />
          {stages.map((item) => (
            <StagePill ref={slider.register(item.key)} key={item.key} active={vm.stage === item.key} name={item.name} detail={item.detail} badge={item.badge} onClick={() => vm.setStage(item.key)} />
          ))}
        </nav>
        {offline ? (
          <span className="flex items-center gap-1 px-1 text-[11px] text-qf-bad" title="作答存在本机，联网后自动补发">
            <CloudOff className="size-3.5" />{snapshot.pendingCount}
          </span>
        ) : null}
        <SprintPaceChip vm={vm} onlyWhenBehind />
        <AiTaskCenterButton compact hideWhenIdle />
        {vm.stage === 'main' ? (
          <QuizAiAskButton target={mainStageAiTarget(vm)} onQuestionUpdated={(question) => vm.store.putQuestion(question)} />
        ) : null}
        <button type="button" aria-label="章节地图" onClick={() => vm.setPanel('map')} className="flex size-9 items-center justify-center rounded-xl text-qf-muted transition active:scale-90">
          <ListTree className="size-5" />
        </button>
        <PopMenu roomy items={menu} iconClassName="size-5" buttonClassName="flex size-9 items-center justify-center rounded-xl text-qf-muted transition active:scale-90" />
      </header>
      {vm.scope && !vm.scope.all ? (
        <div className="flex px-2 pb-1">
          <ScopeChip compact label={vm.scope.label} scoped onClear={vm.railActions.onClearBatch} />
        </div>
      ) : null}
      <div className="flex min-h-0 flex-1 flex-col gap-2 px-2 pb-[max(env(safe-area-inset-bottom),8px)]">
        {vm.stage === 'preview' ? (
          <PreviewStage variant="phone" controller={vm.remediation} session={session} onEnterMain={() => vm.setStage('main')} shortcutsDisabled={vm.panel !== null} fontScalePercent={vm.fontScale.percent} />
        ) : vm.stage === 'remediation' ? (
          <RemediationStage variant="phone" controller={vm.remediation} store={vm.store} snapshot={snapshot} onBackToMain={() => vm.setStage('main')} shortcutsDisabled={vm.panel !== null} fontScalePercent={vm.fontScale.percent} />
        ) : (
          <>
            {/* 题单和「接着做」放在进度条两侧，不多占一行 */}
            <div className="flex shrink-0 items-center gap-1 pt-1">
              <button type="button" aria-label="题单" onClick={() => vm.setPanel('list')} className="flex h-9 shrink-0 items-center gap-1 rounded-xl bg-qf-glass px-2.5 text-xs font-semibold text-qf-ink-soft active:scale-95">
                <LayoutGrid className="size-4" /> 题单
              </button>
              <div className="min-w-0 flex-1">
                <QuizFlowCharge size="compact" activeId={vm.currentId} activeState={currentState} questionIds={progress.question_ids} states={progress.states} roundId={session.round.round_id} />
              </div>
              {/* 金豆是装饰，放在进度条旁，把顶栏让给三个阶段 */}
              <QuizFlowCoins compact />
              <button
                type="button"
                aria-label={vm.resumeAt == null ? '没有未做的题' : `接着做第 ${vm.resumeAt + 1} 题`}
                disabled={vm.resumeAt == null || (vm.resumeAt === position && !vm.interludeItem)}
                onClick={() => vm.resumeAt != null && vm.jumpTo(vm.resumeAt)}
                className="flex h-9 shrink-0 items-center gap-0.5 rounded-xl bg-qf-glass px-2.5 text-xs font-semibold text-qf-amber active:scale-95 disabled:text-qf-faint"
              >
                接着做 <ChevronsRight className="size-4" />
              </button>
            </div>
            <SettledStrip vm={vm} />
            <BatchDoneBanner vm={vm} />
            <InlineWaitBanner vm={vm} />
            {vm.interludeItem ? (
              <div className="flex min-h-0 flex-1 flex-col gap-2">
                <InterludeCard vm={vm} />
                <button type="button" onClick={vm.advance} className="flex items-center justify-center gap-1 rounded-2xl bg-qf-amber py-3 transition active:scale-[0.98] text-sm font-semibold text-qf-ink-on-accent">
                  继续 <ArrowRight className="size-4" />
                </button>
              </div>
            ) : current ? (
              <>
              {/* 引擎一行 + 今日达标环：手机顶栏放不下，放在题卡正上方 */}
              <div className="flex min-h-8 shrink-0 items-center gap-2 px-1">
                <QuizFlowEngineStrip vm={vm} className="min-w-0 flex-1" />
                <span className="ml-auto"><QuizFlowGoal vm={vm} phone /></span>
              </div>
              <PwaQuizSwipeStage
                question={current}
                state={currentState ?? {}}
                prevQuestion={prevId != null ? snapshot.questions.get(prevId) ?? null : null}
                prevState={prevId != null ? answering.stateOf(prevId) : undefined}
                nextQuestion={nextId != null ? snapshot.questions.get(nextId) ?? null : null}
                nextState={nextId != null ? answering.stateOf(nextId) : undefined}
                index={position}
                questionCount={visible.length}
                direction={vm.direction}
                palaceTitle={vm.palaceTitle.get(current.palace_id ?? 0) ?? ''}
                prevPalaceTitle={prevId != null ? vm.palaceTitle.get(snapshot.questions.get(prevId)?.palace_id ?? 0) ?? '' : undefined}
                nextPalaceTitle={nextId != null ? vm.palaceTitle.get(snapshot.questions.get(nextId)?.palace_id ?? 0) ?? '' : undefined}
                fontScalePercent={vm.fontScale.percent}
                interactionRef={vm.interactionRef}
                editingQuestion={answering.editingId === current.id}
                savingEdit={answering.saving}
                comboScopeKey={`quiz-flow:${session.round.round_id}`}
                onSaveEdit={(form) => void answering.saveEdit(current, form)}
                onCancelEdit={() => answering.setEditingId(null)}
                onStateChange={(updater) => answering.updateState(current.id, updater)}
                onChoiceResolve={(optionId, correct) => answering.resolveChoice(current, optionId, correct)}
                onShortAnswerSubmit={() => answering.orchestration.handleShortAnswerSubmit(current.id)}
                getDurationMs={answering.dwell.elapsedMs}
                onToggleMark={(marked) => void answering.toggleMark(current, marked)}
                onDeleteQuestion={() => void answering.deleteQuestion(current)}
                onResetAnswer={vm.resetCurrentAnswer}
                onSwipeNext={vm.advance}
                onSwipePrev={vm.back}
                onFinish={vm.finishMain}
                finishLabel={vm.unfinishedCount > 0 ? `去未完成（剩 ${vm.unfinishedCount} 题）` : '完成'}
                showPalaceSubtitle
              />
              </>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center text-sm text-qf-muted">
                {visible.length ? '读取题目…' : vm.settledScopes.length ? (
                  <>
                    <p>这里的题都已结算，本轮不再出题</p>
                    <button type="button" onClick={vm.restoreAllSettled} className="rounded-xl bg-qf-amber px-4 py-2 font-semibold text-qf-ink-on-accent">放回本轮</button>
                  </>
                ) : '这个范围里没有题'}
              </div>
            )}
          </>
        )}
      </div>
      {vm.panel === 'list' || vm.panel === 'settings' ? createPortal(<QuizFlowListPanel key={vm.panel} vm={vm} variant="phone" />, document.body) : null}
      {vm.panel === 'map' ? createPortal(
        <div className="qf-phone-layer qf-m-scrim fixed inset-0 z-[120] flex justify-end bg-qf-scrim" onClick={() => vm.setPanel(null)} role="presentation">
          <div onClick={(event) => event.stopPropagation()} className="qf-m-drawer flex h-full min-h-0 w-[88vw] max-w-[380px] flex-col bg-qf-sheet px-3 text-qf-ink" style={{ paddingTop: 'max(var(--safe-top), 12px)', paddingBottom: 'max(var(--safe-bottom), 12px)' }}>
            <div className="mb-1 flex justify-end">
              <button type="button" aria-label="收起章节地图" onClick={() => vm.setPanel(null)} className="rounded-lg p-2 text-qf-muted"><X className="size-4" /></button>
            </div>
            <ChapterRail
              session={session}
              batchKeys={flow.batch_unit_ids ?? []}
              deferredUnitIds={flow.deferred_unit_ids ?? []}
              manualRatings={flow.manual_ratings ?? {}}
              settledKeys={vm.settledKeys}
              openWrongIds={vm.openWrongIds}
              activePalaceId={current?.palace_id ?? null}
              actions={vm.railActions}
            />
          </div>
        </div>,
        document.body,
      ) : null}
      <QuizAiSheetSpacer />
    </div>
  )
}
