import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, LoaderCircle } from 'lucide-react'
import {
  ChapterRail,
  NumberStrip,
  QuestionCard,
  SettingsSheet,
  questionOutcome,
  rateQuizFlowUnitApi,
  useQuizFlow,
  visibleQuestionIds,
  type BatchKey,
  type RailActions,
} from '@/modules/quiz-flow/public'
import {
  getQuizChoiceShortcutOptionCount,
  isQuizChoiceAttemptClosed,
  isQuizChoiceShortcutActive,
  useCopyQuizQuestionsText,
  useQuizAnswerMode,
  useQuizAnsweringShortcuts,
  useQuizDialogFontScale,
} from '@/modules/quiz/public'
import { appConfirm } from '@/shared/components/ui/native-dialog'
import { toast } from '@/shared/feedback/toast'
import { cn } from '@/shared/lib/utils'
import { PalaceMemoryLookupDialog, useCopyPalaceMindMapOutline, useQuestionLookupFocus } from '@/widgets/palace-memory-lookup'
import { useExportWrongQuestions } from '@/widgets/quiz-wrong-export/useExportWrongQuestions'
import { QuizFlowCharge } from './QuizFlowCharge'
import { QuizFlowHistorySheet } from './QuizFlowHistorySheet'
import { QuizFlowTopBar, type QuizStage } from './QuizFlowTopBar'
import { interludesAfter } from './remediation/remediationModel'
import { RemediationQuestionView } from './remediation/RemediationQuestionView'
import { RemediationStage } from './remediation/RemediationStage'
import { useRemediationController } from './remediation/useRemediationController'
import { SettleDialog } from './SettleDialog'
import { useQuizFlowAnswering } from './useQuizFlowAnswering'

export function QuizFlowWorkspace() {
  const { store, snapshot } = useQuizFlow()
  const answering = useQuizFlowAnswering(store, snapshot)
  const { session, progress } = snapshot
  const [stage, setStage] = useState<QuizStage>('main')
  const [panel, setPanel] = useState<'settings' | 'settle' | 'history' | 'lookup' | null>(null)
  const [keyboardOption, setKeyboardOption] = useState(0)
  const interactionRef = useRef<HTMLDivElement | null>(null)
  const fontScale = useQuizDialogFontScale(true)
  const answerMode = useQuizAnswerMode()
  const copyQuestions = useCopyQuizQuestionsText()
  const copyOutline = useCopyPalaceMindMapOutline()
  const exportWrong = useExportWrongQuestions()
  const flow = session?.settings.flow

  const visible = useMemo(() => (session && progress
    ? visibleQuestionIds(session, progress, {
      batchKeys: flow?.batch_unit_ids ?? [],
      wrongFirst: Boolean(flow?.wrong_first),
      deferredUnitIds: flow?.deferred_unit_ids ?? [],
    })
    : []), [flow?.batch_unit_ids, flow?.deferred_unit_ids, flow?.wrong_first, progress, session])

  const serverCurrent = progress?.question_ids[progress.current_index] ?? null
  const position = useMemo(() => {
    if (!progress || !visible.length) return -1
    const at = serverCurrent != null ? visible.indexOf(serverCurrent) : -1
    if (at >= 0) return at
    const open = visible.findIndex((id) => !progress.states[id]?.resolved)
    return open >= 0 ? open : 0
  }, [progress, serverCurrent, visible])
  const currentId = position >= 0 ? visible[position] : null
  const current = currentId != null ? snapshot.questions.get(currentId) ?? null : null
  const currentState = currentId != null ? answering.stateOf(currentId) : undefined

  const goTo = useCallback((visibleIndex: number) => {
    if (!progress) return
    const id = visible[Math.max(0, Math.min(visibleIndex, visible.length - 1))]
    if (id == null) return
    setKeyboardOption(0)
    store.dispatch({ kind: 'moved', index: progress.question_ids.indexOf(id) })
  }, [progress, store, visible])

  const visibleRef = useRef({ visible, position })
  visibleRef.current = { visible, position }
  const remediationOptions = useMemo(() => ({
    onOpen: () => setStage('remediation'),
    upcomingMainIds: () => {
      const { visible: ids, position: at } = visibleRef.current
      const states = store.getSnapshot().progress?.states ?? {}
      return ids.slice(at + 1).filter((id) => !states[id]?.resolved)
    },
  }), [store])
  const remediation = useRemediationController(store, snapshot, remediationOptions)
  const [interlude, setInterlude] = useState<number | null>(null)
  const interludeItem = interlude != null ? remediation.doc.questions[interlude] : undefined

  const advance = useCallback(() => {
    // 插播：刚做完的这道真题后面挂着补漏题，先做补漏题再往下走。
    if (currentId != null && currentState?.resolved) {
      const queued = interludesAfter(remediation.doc, currentId).filter((id) => id !== interlude)
      if (queued.length) {
        setInterlude(queued[0])
        return
      }
    }
    setInterlude(null)
    goTo(position + 1)
  }, [currentId, currentState?.resolved, goTo, interlude, position, remediation.doc])

  useEffect(() => {
    if (position < 0) return
    void store.ensureQuestions(visible.slice(Math.max(0, position - 3), position + 10))
  }, [position, store, visible])
  useEffect(() => {
    if (currentId != null) answering.dwell.markShown(currentId)
  }, [answering.dwell, currentId])

  const lookupFocus = useQuestionLookupFocus(current, panel === 'lookup' || current != null)
  const palaceTitle = useMemo(() => {
    const titles = new Map<number, string>()
    session?.map.subjects.forEach((s) => s.chapters.forEach((c) => c.palaces.forEach((p) => titles.set(p.palace_id, p.title))))
    return titles
  }, [session])

  const batchDone = Boolean(flow?.batch_unit_ids.length) && visible.length > 0
    && visible.every((id) => progress?.states[id]?.resolved)

  const railActions = useMemo<RailActions>(() => ({
    onToggleBatch: (keys: BatchKey[], on: boolean) => {
      const next = new Set(flow?.batch_unit_ids ?? [])
      keys.forEach((key) => (on ? next.add(key) : next.delete(key)))
      void store.updateSettings({ flow: { batch_unit_ids: [...next] } })
    },
    onClearBatch: () => void store.updateSettings({ flow: { batch_unit_ids: [] } }),
    onMastered: (unit) => {
      if (!session) return
      void rateQuizFlowUnitApi(session.round.round_id, unit.unit_id, 3).then((result) => {
        toast.success(`「${unit.title}」记为记得${result.change?.due_date ? `，下次复习 ${result.change.due_date.slice(5)}` : ''}`)
        void store.load()
      }).catch((error) => toast.error(error instanceof Error ? error.message : '没写进排期'))
    },
    onDefer: (unit) => {
      const deferred = new Set(flow?.deferred_unit_ids ?? [])
      const on = !deferred.has(unit.unit_id)
      if (on) deferred.add(unit.unit_id)
      else deferred.delete(unit.unit_id)
      void store.updateSettings({ flow: { deferred_unit_ids: [...deferred] } })
      toast.info(on ? `「${unit.title}」的题挪到最后做` : `「${unit.title}」恢复原来的顺序`)
    },
    onSkipPalace: (palace) => {
      store.dispatch({ kind: palace.skipped ? 'palaces_unskipped' : 'palaces_skipped', palace_ids: [palace.palace_id] }, { immediate: true })
      window.setTimeout(() => void store.load(), 600)
      toast.info(palace.skipped ? `「${palace.title}」恢复出题` : `「${palace.title}」本轮不再出题，排期不受影响`)
    },
    onFocusPalace: (palace) => {
      const id = visible.find((qid) => palace.question_ids.includes(qid) && !progress?.states[qid]?.resolved) ?? palace.question_ids[0]
      if (id != null && progress) store.dispatch({ kind: 'moved', index: progress.question_ids.indexOf(id) })
    },
    onSettle: () => setPanel('settle'),
  }), [flow?.batch_unit_ids, flow?.deferred_unit_ids, progress, session, store, visible])

  useQuizAnsweringShortcuts({
    enabled: stage === 'main' && panel === null && current != null && answering.editingId == null,
    questionCount: visible.length,
    optionCount: getQuizChoiceShortcutOptionCount(current),
    choiceShortcutsActive: current != null && isQuizChoiceShortcutActive(current.question_type, answerMode.mode),
    attemptClosed: isQuizChoiceAttemptClosed(currentState ?? {}),
    answerRevealed: Boolean(currentState?.resolved),
    hasNextQuestion: position < visible.length - 1,
    keyboardOptionIndex: keyboardOption,
    setKeyboardOptionIndex: setKeyboardOption,
    interactionRootRef: interactionRef,
    onPreviousQuestion: () => goTo(position - 1),
    onNextQuestion: advance,
    onSelectOption: () => undefined,
    onToggleMark: () => current && void answering.toggleMark(current, !current.marked),
    onDeleteQuestion: () => current && void answering.deleteQuestion(current),
    onResetAnswer: () => currentId != null && store.dispatch({ kind: 'answer_undone', question_id: currentId }),
  })

  if (snapshot.status === 'error') {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 text-qf-muted">
        <p>{snapshot.error}</p>
        <button type="button" onClick={() => void store.load()} className="rounded-xl bg-qf-amber px-4 py-2 text-sm font-semibold text-qf-ink-on-accent">重试</button>
      </div>
    )
  }
  if (!session || !progress) {
    return <div className="flex h-full items-center justify-center text-qf-muted"><LoaderCircle className="size-5 animate-spin" /></div>
  }

  const answered = progress.completed_ids.length
  const wrongQuestions = progress.question_ids.filter((id) => progress.states[id]?.resolved && progress.states[id]?.correct === false)
  const loadedQuestions = progress.question_ids.map((id) => snapshot.questions.get(id)).filter((q) => q != null)
  const menu = [
    { label: '复制题目', onSelect: () => void store.ensureQuestions(progress.question_ids).then(() => copyQuestions.copyQuestions(progress.question_ids.map((id) => store.getSnapshot().questions.get(id)).filter((q) => q != null))) },
    { label: '复制导图', onSelect: () => void copyOutline.copyOutline(current?.palace_id), disabled: !current },
    { label: `导出错题 ${wrongQuestions.length}`, onSelect: () => void exportWrong.exportWrongQuestions(loadedQuestions.filter((q) => wrongQuestions.includes(q.id)), 'wrong-only'), disabled: !wrongQuestions.length },
    { label: '历史战绩与错题', onSelect: () => setPanel('history') },
    {
      label: '清除本轮进度',
      danger: true,
      onSelect: () => void appConfirm('清除本轮所有作答？题目和排期不受影响。', { title: '清除进度', confirmText: '清除', tone: 'danger' })
        .then((ok) => ok && store.dispatch({ kind: 'cleared' }, { immediate: true })),
    },
  ]

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 bg-qf-bg px-4 py-3 text-qf-ink lg:px-6">
      <QuizFlowTopBar
        stage={stage}
        onStage={setStage}
        counts={{
          preview: '',
          main: `${answered}/${progress.question_ids.length}`,
          remediation: remediation.summary.pendingQuestions
            ? `${remediation.summary.pendingQuestions} 待做`
            : remediation.overall.total ? `${remediation.overall.cleared}/${remediation.overall.total}` : '',
        }}
        sync={snapshot.sync}
        pending={snapshot.pendingCount}
        onLookup={() => setPanel('lookup')}
        onSettings={() => setPanel('settings')}
        menu={menu}
      />
      <div className="flex min-h-0 flex-1 gap-4">
        <main className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
          {stage === 'remediation' ? (
            <RemediationStage controller={remediation} store={store} snapshot={snapshot} onBackToMain={() => setStage('main')} />
          ) : (
            <>
              <QuizFlowCharge activeId={currentId} activeState={currentState} questionIds={progress.question_ids} states={progress.states} roundId={session.round.round_id} />
              <NumberStrip
                count={visible.length}
                current={position}
                toneOf={(index) => questionOutcome(progress, visible[index])}
                markedOf={(index) => Boolean(snapshot.questions.get(visible[index])?.marked)}
                onJump={goTo}
              />
              {batchDone ? (
                <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-qf-ok/40 bg-qf-ok/10 px-4 py-2 text-sm">
                  <span className="font-semibold text-qf-ok">这一批做完了</span>
                  <span className="text-qf-muted">错 {visible.filter((id) => progress.states[id]?.correct === false).length} 题</span>
                  <span className="flex-1" />
                  <button type="button" onClick={() => setStage('remediation')} className="rounded-lg px-3 py-1 text-qf-bad hover:bg-qf-glass">去补漏</button>
                  <button type="button" onClick={railActions.onClearBatch} className="rounded-lg px-3 py-1 text-qf-ink hover:bg-qf-glass">全部题目</button>
                </div>
              ) : null}
              {currentId != null && currentState?.resolved && currentState.correct === false && remediation.doc.mode === 'ai' && remediation.doc.trigger === 'inline'
                && remediation.chains.find((chain) => chain.rootId === currentId)?.status === 'generating' ? (
                <div className="flex items-center gap-2 rounded-2xl border border-qf-sky/40 bg-qf-sky/10 px-4 py-2 text-sm text-qf-ink">
                  <LoaderCircle className="size-4 animate-spin text-qf-sky" />
                  <span className="flex-1">AI 正在为这道错题出 R1 补漏题，出好后点「下一题」先做它</span>
                  <button type="button" onClick={() => goTo(position + 1)} className="rounded-lg px-2 py-1 text-xs text-qf-muted hover:bg-qf-glass">不等了，做下一题</button>
                </div>
              ) : null}
              {interludeItem ? (
                <RemediationQuestionView
                  item={interludeItem}
                  inserted
                  parentStem={(interludeItem.parentId < 0 ? remediation.doc.questions[interludeItem.parentId]?.question : snapshot.questions.get(interludeItem.parentId))?.stem ?? ''}
                  state={remediation.doc.states[interludeItem.question.id]}
                  onStateChange={(updater) => remediation.updateState(interludeItem.question.id, updater)}
                  fontScalePercent={fontScale.percent}
                />
              ) : current ? (
                <QuestionCard
                  question={current}
                  state={currentState}
                  position={position + 1}
                  total={visible.length}
                  palaceTitle={palaceTitle.get(current.palace_id ?? 0) ?? ''}
                  fontScalePercent={fontScale.percent}
                  interactionRef={interactionRef}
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
                      <button type="button" onClick={() => setPanel('settings')} className="text-sm text-qf-sky">调整做题设置</button>
                    </>
                  )}
                </div>
              )}
              <footer className="flex items-center justify-between">
                <span className="text-xs text-qf-faint">{answered} / {progress.question_ids.length} 已做</span>
                <div className="flex gap-2">
                  <button type="button" onClick={() => { setInterlude(null); goTo(position - 1) }} disabled={position <= 0} className={cn('flex items-center gap-1 rounded-xl border border-qf-border px-4 py-2 text-sm text-qf-ink-soft transition hover:-translate-y-px disabled:opacity-40')}>
                    <ArrowLeft className="size-4" /> 上一题
                  </button>
                  <button type="button" onClick={advance} disabled={position >= visible.length - 1 && interlude == null && !(currentId != null && interludesAfter(remediation.doc, currentId).length)} className="flex items-center gap-1 rounded-xl bg-qf-amber px-5 py-2 text-sm font-semibold text-qf-ink-on-accent shadow-[0_8px_20px_-10px_var(--color-qf-cta-shade)] transition hover:-translate-y-px disabled:opacity-40">
                    下一题 <ArrowRight className="size-4" />
                  </button>
                </div>
              </footer>
            </>
          )}
        </main>
        <div className="hidden w-[320px] shrink-0 rounded-[22px] border border-qf-border bg-qf-sheet p-3 lg:flex">
          <ChapterRail
            session={session}
            batchKeys={flow?.batch_unit_ids ?? []}
            deferredUnitIds={flow?.deferred_unit_ids ?? []}
            manualRatings={flow?.manual_ratings ?? {}}
            activePalaceId={current?.palace_id ?? null}
            actions={railActions}
          />
        </div>
      </div>
      {panel === 'settings' ? <SettingsSheet session={session} onChange={(patch) => void store.updateSettings(patch)} onClose={() => setPanel(null)} /> : null}
      {panel === 'settle' ? (
        <SettleDialog
          session={session}
          progress={progress}
          onClose={() => setPanel(null)}
          remediationOpen={remediation.chains.filter((chain) => !['cleared', 'mastered', 'let_go', 'maxed'].includes(chain.status)).length}
          onConfirm={async () => {
            await store.startNextRound(remediation.carryForNextRound())
            setPanel(null)
            toast.success('本轮已结束，开始新一轮')
          }}
        />
      ) : null}
      {panel === 'history' ? <QuizFlowHistorySheet onClose={() => setPanel(null)} /> : null}
      <PalaceMemoryLookupDialog
        key={panel === 'lookup' ? `lookup-${currentId}` : 'lookup-closed'}
        open={panel === 'lookup'}
        onOpenChange={(open) => setPanel(open ? 'lookup' : null)}
        currentPalaceId={lookupFocus.palaceIdOverride ?? current?.palace_id ?? null}
        followCurrentPalace
        focusNodeUid={lookupFocus.focusNodeUids[0] ?? null}
        focusNodeUids={lookupFocus.focusNodeUids}
        focusPending={lookupFocus.pending}
      />
    </div>
  )
}
