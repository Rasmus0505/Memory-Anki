import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  rateQuizFlowUnitApi,
  useQuizFlow,
  visibleQuestionIds,
  type BatchKey,
  type RailActions,
} from '@/modules/quiz-flow/public'
import { soundTurn,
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
import { useCopyPalaceMindMapOutline, useQuestionLookupFocus } from '@/widgets/palace-memory-lookup'
import { useExportWrongQuestions } from '@/widgets/quiz-wrong-export/useExportWrongQuestions'
import type { MenuItem, QuizStage } from './QuizFlowTopBar'
import { interludesAfter } from './remediation/remediationModel'
import { useRemediationController } from './remediation/useRemediationController'
import { useQuizFlowAnswering } from './useQuizFlowAnswering'

export type QuizFlowPanel = 'settings' | 'settle' | 'history' | 'lookup' | 'map' | null

/**
 * 刷题流的全部状态与操作（电脑和手机共用一份，只是摆法不同）。
 */
export function useQuizFlowWorkspace() {
  const { store, snapshot } = useQuizFlow()
  const answering = useQuizFlowAnswering(store, snapshot)
  const { session, progress } = snapshot
  const [stage, setStage] = useState<QuizStage>('main')
  const [panel, setPanel] = useState<QuizFlowPanel>(null)
  // 随心刷卡页点「结算本轮」会带 ?settle=1 过来：结算统一在这里做（错题补漏的结转在这一侧）。
  // 等会话读好再打开，参数只用一次（组件可能挂载不止一次）。
  const sessionReady = Boolean(session && progress)
  useEffect(() => {
    if (!sessionReady) return
    const url = new URL(window.location.href)
    if (url.searchParams.get('settle') !== '1') return
    url.searchParams.delete('settle')
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`)
    setPanel('settle')
  }, [sessionReady])
  const [keyboardOption, setKeyboardOption] = useState(0)
  const [direction, setDirection] = useState<1 | -1 | 0>(0)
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
    const target = Math.max(0, Math.min(visibleIndex, visible.length - 1))
    const id = visible[target]
    if (id == null) return
    setDirection(target > position ? 1 : target < position ? -1 : 0)
    if (target !== position) soundTurn('real', target > position ? 'next' : 'prev')
    setKeyboardOption(0)
    store.dispatch({ kind: 'moved', index: progress.question_ids.indexOf(id) })
  }, [position, progress, store, visible])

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
  const pendingInterludes = currentId != null ? interludesAfter(remediation.doc, currentId) : []

  const advance = useCallback(() => {
    // 插播：刚做完的这道真题后面挂着补漏题，先做补漏题再往下走。
    if (currentId != null && currentState?.resolved) {
      const queued = interludesAfter(remediation.doc, currentId).filter((id) => id !== interlude)
      if (queued.length) {
        setDirection(1)
        soundTurn('real', 'next')
        setInterlude(queued[0])
        return
      }
    }
    setInterlude(null)
    goTo(position + 1)
  }, [currentId, currentState?.resolved, goTo, interlude, position, remediation.doc])

  const back = useCallback(() => {
    setInterlude(null)
    goTo(position - 1)
  }, [goTo, position])

  useEffect(() => {
    if (position < 0) return
    void store.ensureQuestions(visible.slice(Math.max(0, position - 3), position + 10))
  }, [position, store, visible])
  useEffect(() => {
    if (currentId != null) answering.dwell.markShown(currentId)
  }, [answering.dwell, currentId])

  const lookupFocus = useQuestionLookupFocus(current, current != null)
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
      setPanel((value) => (value === 'map' ? null : value))
    },
    onSettle: () => setPanel('settle'),
  }), [flow?.batch_unit_ids, flow?.deferred_unit_ids, progress, session, store, visible])

  useQuizAnsweringShortcuts({
    enabled: stage === 'main' && panel === null && current != null && answering.editingId == null && interlude == null,
    questionCount: visible.length,
    optionCount: getQuizChoiceShortcutOptionCount(current),
    choiceShortcutsActive: current != null && isQuizChoiceShortcutActive(current.question_type, answerMode.mode),
    attemptClosed: isQuizChoiceAttemptClosed(currentState ?? {}),
    answerRevealed: Boolean(currentState?.resolved),
    hasNextQuestion: position < visible.length - 1,
    keyboardOptionIndex: keyboardOption,
    setKeyboardOptionIndex: setKeyboardOption,
    interactionRootRef: interactionRef,
    onPreviousQuestion: back,
    onNextQuestion: advance,
    onSelectOption: () => undefined,
    onToggleMark: () => current && void answering.toggleMark(current, !current.marked),
    onDeleteQuestion: () => current && void answering.deleteQuestion(current),
    onResetAnswer: () => currentId != null && store.dispatch({ kind: 'answer_undone', question_id: currentId }),
  })

  const wrongQuestions = useMemo(() => (progress
    ? progress.question_ids.filter((id) => progress.states[id]?.resolved && progress.states[id]?.correct === false)
    : []), [progress])

  const menu: MenuItem[] = progress ? [
    { label: '复制题目', onSelect: () => void store.ensureQuestions(progress.question_ids).then(() => copyQuestions.copyQuestions(progress.question_ids.map((id) => store.getSnapshot().questions.get(id)).filter((q) => q != null))) },
    { label: '复制导图', onSelect: () => void copyOutline.copyOutline(current?.palace_id), disabled: !current },
    {
      label: `导出错题 ${wrongQuestions.length}`,
      onSelect: () => void store.ensureQuestions(wrongQuestions).then(() => exportWrong.exportWrongQuestions(wrongQuestions.map((id) => store.getSnapshot().questions.get(id)).filter((q) => q != null), 'wrong-only')),
      disabled: !wrongQuestions.length,
    },
    { label: '历史战绩与错题', onSelect: () => setPanel('history') },
    {
      label: '清除本轮作答',
      danger: true,
      onSelect: () => void appConfirm('清除本轮所有作答？题目和复习排期不受影响。', { title: '清除作答', confirmText: '清除', tone: 'danger' })
        .then((ok) => ok && store.dispatch({ kind: 'cleared' }, { immediate: true })),
    },
  ] : []

  const previewItems = Object.keys(remediation.doc.preview?.questions ?? {})
  const previewDone = previewItems.filter((id) => remediation.doc.preview.states[id]?.resolved).length
  const counts = progress ? {
    preview: previewItems.length ? `${previewDone}/${previewItems.length}` : '',
    main: `${progress.completed_ids.length}/${progress.question_ids.length}`,
    remediation: remediation.summary.pendingQuestions
      ? `${remediation.summary.pendingQuestions} 待做`
      : remediation.overall.total ? `${remediation.overall.cleared}/${remediation.overall.total}` : '',
  } : { preview: '', main: '', remediation: '' }

  return {
    store, snapshot, session, progress, flow, answering, remediation,
    stage, setStage, panel, setPanel, direction,
    visible, position, currentId, current, currentState, goTo, advance, back,
    interlude, interludeItem, pendingInterludes,
    interactionRef, fontScale, lookupFocus, palaceTitle, batchDone, railActions, menu, counts,
  }
}

export type QuizFlowWorkspaceModel = ReturnType<typeof useQuizFlowWorkspace>
