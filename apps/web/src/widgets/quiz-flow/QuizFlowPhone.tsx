import { useEffect, useRef, useState } from 'react'
import { ArrowRight, CloudOff, ListTree, MoreHorizontal, X } from 'lucide-react'
import { ChapterRail } from '@/modules/quiz-flow/public'
import { QuizFlowCoins } from './QuizFlowCoins'
import { AiTaskCenterButton } from '@/shared/ai-tasks/AiTaskCenterButton'
import { cn } from '@/shared/lib/utils'
import { PwaQuizSwipeStage } from '@/widgets/freestyle-scope-quiz/pwa-feed/PwaQuizSwipeStage'
import { QuizFlowCharge } from './QuizFlowCharge'
import { BatchDoneBanner, InlineWaitBanner, InterludeCard } from './QuizFlowPieces'
import type { MenuItem, QuizStage } from './QuizFlowTopBar'
import { PreviewStage } from './remediation/PreviewStage'
import { RemediationStage } from './remediation/RemediationStage'
import type { QuizFlowWorkspaceModel } from './useQuizFlowWorkspace'

function StagePill({ active, name, detail, badge, onClick }: { active: boolean; name: string; detail: string; badge?: number; onClick: () => void }) {
  // 手机上只有当前阶段显示进度，其余只显示名字（补漏有待做时加个小数字），避免挤掉。
  return (
    <button
      type="button"
      aria-pressed={active}
      aria-label={`${name} ${detail}`.trim()}
      onClick={onClick}
      className={cn('relative h-8 shrink-0 rounded-full px-3 text-xs font-semibold transition', active ? 'bg-qf-elevated text-qf-ink' : 'text-qf-muted')}
    >
      {active && detail ? `${name} ${detail}` : name}
      {!active && badge ? <span className="ml-1 rounded-full bg-qf-bad px-1.5 text-[10px] text-qf-ink-on-accent">{badge}</span> : null}
    </button>
  )
}

function PhoneMenu({ items }: { items: MenuItem[] }) {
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
  return (
    <div ref={ref} className="relative">
      <button type="button" aria-label="更多操作" onClick={() => setOpen((v) => !v)} className="flex size-9 items-center justify-center rounded-xl text-qf-muted">
        <MoreHorizontal className="size-5" />
      </button>
      {open ? (
        <div role="menu" className="absolute right-0 top-11 z-50 min-w-[180px] rounded-2xl border border-qf-border-strong bg-qf-sheet p-1.5 shadow-[0_24px_60px_-20px_var(--color-qf-shadow)]">
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              onClick={() => {
                setOpen(false)
                item.onSelect()
              }}
              className={cn('block w-full rounded-xl px-3 py-2.5 text-left text-sm disabled:opacity-40', item.danger ? 'text-qf-bad' : 'text-qf-ink-soft')}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}

/**
 * 手机：顶栏一行（阶段、AI 任务、章节地图、⋯），题卡沿用已调好的抖音式上下滑；
 * 章节地图从右侧划出。内容区占满屏幕高度。
 */
export function QuizFlowPhone({ vm }: { vm: QuizFlowWorkspaceModel }) {
  const { session, progress, snapshot, answering, current, currentState, position, visible } = vm
  if (!session || !progress) return null
  const flow = session.settings.flow
  const stages: { key: QuizStage; name: string; detail: string; badge?: number }[] = [
    { key: 'preview', name: '预习', detail: vm.counts.preview },
    { key: 'main', name: '真题', detail: vm.counts.main },
    { key: 'remediation', name: '补漏', detail: vm.counts.remediation, badge: vm.remediation.summary.pendingQuestions || undefined },
  ]
  const menu: MenuItem[] = [
    { label: '查看宫殿', onSelect: () => vm.setPanel('lookup'), disabled: !current },
    { label: '做题设置', onSelect: () => vm.setPanel('settings') },
    ...vm.menu,
    { label: '结算本轮', onSelect: () => vm.setPanel('settle') },
  ]
  const prevId = visible[position - 1]
  const nextId = visible[position + 1]
  const offline = snapshot.sync === 'offline' || snapshot.sync === 'error'
  return (
    <div className="flex h-full min-h-0 flex-col bg-qf-bg text-qf-ink" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
      {/* 右侧留出位置给全局悬浮录制按钮 */}
      <header className="flex items-center gap-1 py-1.5 pl-2 pr-12">
        <nav className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto rounded-full bg-qf-glass p-0.5" aria-label="学习阶段">
          {stages.map((item) => (
            <StagePill key={item.key} active={vm.stage === item.key} name={item.name} detail={item.detail} badge={item.badge} onClick={() => vm.setStage(item.key)} />
          ))}
        </nav>
        {offline ? (
          <span className="flex items-center gap-1 px-1 text-[11px] text-qf-bad" title="作答存在本机，联网后自动补发">
            <CloudOff className="size-3.5" />{snapshot.pendingCount}
          </span>
        ) : null}
        <QuizFlowCoins compact />
        <AiTaskCenterButton />
        <button type="button" aria-label="章节地图" onClick={() => vm.setPanel('map')} className="flex size-9 items-center justify-center rounded-xl text-qf-muted">
          <ListTree className="size-5" />
        </button>
        <PhoneMenu items={menu} />
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-2 px-2 pb-[max(env(safe-area-inset-bottom),8px)]">
        {vm.stage === 'preview' ? (
          <PreviewStage controller={vm.remediation} session={session} onEnterMain={() => vm.setStage('main')} />
        ) : vm.stage === 'remediation' ? (
          <RemediationStage controller={vm.remediation} store={vm.store} snapshot={snapshot} onBackToMain={() => vm.setStage('main')} />
        ) : (
          <>
            <div className="shrink-0 pt-1">
              <QuizFlowCharge size="compact" activeId={vm.currentId} activeState={currentState} questionIds={progress.question_ids} states={progress.states} roundId={session.round.round_id} />
            </div>
            <BatchDoneBanner vm={vm} />
            <InlineWaitBanner vm={vm} />
            {vm.interludeItem ? (
              <div className="flex min-h-0 flex-1 flex-col gap-2">
                <InterludeCard vm={vm} />
                <button type="button" onClick={vm.advance} className="flex items-center justify-center gap-1 rounded-2xl bg-qf-amber py-3 text-sm font-semibold text-qf-ink-on-accent">
                  继续 <ArrowRight className="size-4" />
                </button>
              </div>
            ) : current ? (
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
                onSwipeNext={vm.advance}
                onSwipePrev={vm.back}
                onFinish={() => vm.setPanel('settle')}
                onGoToRemediation={() => vm.setStage('remediation')}
                showPalaceSubtitle
              />
            ) : (
              <div className="flex flex-1 items-center justify-center text-sm text-qf-muted">
                {visible.length ? '读取题目…' : '这个范围里没有题'}
              </div>
            )}
          </>
        )}
      </div>
      {vm.panel === 'map' ? (
        <div className="fixed inset-0 z-50 flex justify-end bg-qf-scrim" onClick={() => vm.setPanel(null)} role="presentation">
          <div onClick={(event) => event.stopPropagation()} className="flex h-full w-[88vw] max-w-[380px] flex-col bg-qf-sheet p-3" style={{ paddingTop: 'max(env(safe-area-inset-top), 12px)' }}>
            <div className="mb-1 flex justify-end">
              <button type="button" aria-label="收起章节地图" onClick={() => vm.setPanel(null)} className="rounded-lg p-2 text-qf-muted"><X className="size-4" /></button>
            </div>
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
      ) : null}
    </div>
  )
}
