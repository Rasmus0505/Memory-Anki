import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  rateQuizFlowUnitApi,
  useQuizFlow,
  visibleQuestionIds,
  firstOpenIndex,
  resumeIndex,
  inStudyScope,
  studyScope,
  settledKeySet,
  summarizeSettlement,
  unsettleKeys,
  type BatchKey,
  type RailActions,
  type SettlementSummary,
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
import { interludesAfter, isChainOpen } from './remediation/remediationModel'
import { useRemediationController } from './remediation/useRemediationController'
import { useQuizFlowAnswering } from './useQuizFlowAnswering'

export type QuizFlowPanel = 'settings' | 'settle' | 'range-settle' | 'history' | 'lookup' | 'map' | 'list' | null

/** 结算页要展示的那一份成绩单 */
export interface SettlementShow {
  kind: 'range' | 'round'
  summary: SettlementSummary
  /** 范围结算才有：撤销时要拿掉的结算记录，以及结算前的勾选范围 */
  undo?: { scopeId: string; batchKeys: BatchKey[] }
}

type QuizFlowStoreLike = ReturnType<typeof useQuizFlow>['store']

/** 存本轮设置；没存上就明说（不然像结算、勾选这种改动，刷新后悄悄丢了）。返回是否存上。 */
async function saveSettings(store: QuizFlowStoreLike, patch: Parameters<QuizFlowStoreLike['updateSettings']>[0]) {
  try {
    await store.updateSettings(patch)
    return true
  } catch (error) {
    toast.error(`没保存上，已恢复原样：${error instanceof Error ? error.message : '网络异常'}`)
    return false
  }
}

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

  const settledScopes = flow?.settled_scopes
  const settledKeys = useMemo(() => [...settledKeySet(settledScopes)], [settledScopes])
  const visible = useMemo(() => (session && progress
    ? visibleQuestionIds(session, progress, {
      batchKeys: flow?.batch_unit_ids ?? [],
      wrongFirst: Boolean(flow?.wrong_first),
      deferredUnitIds: flow?.deferred_unit_ids ?? [],
      settledKeys,
    })
    : []), [flow?.batch_unit_ids, flow?.deferred_unit_ids, flow?.wrong_first, progress, session, settledKeys])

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
    currentMainId: () => {
      const { visible: ids, position: at } = visibleRef.current
      return at >= 0 ? ids[at] ?? null : null
    },
  }), [store])
  const remediation = useRemediationController(store, snapshot, remediationOptions)
  const [interlude, setInterlude] = useState<number | null>(null)
  const interludeItem = interlude != null ? remediation.doc.questions[interlude] : undefined
  const pendingInterludes = currentId != null ? interludesAfter(remediation.doc, currentId) : []
  // 切到「集中在补漏页」：正在插播的那道也立刻收起，回到真题。
  const placement = remediation.doc.placement
  useEffect(() => {
    if (placement !== 'insert') setInterlude(null)
  }, [placement])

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

  /** 题单、题号条、「接着做」的直达：收起插播和面板，回到真题。 */
  const jumpTo = useCallback((visibleIndex: number) => {
    setInterlude(null)
    setStage('main')
    setPanel(null)
    goTo(visibleIndex)
  }, [goTo])
  const resumeAt = useMemo(() => (progress ? resumeIndex(progress, visible) : null), [progress, visible])
  const firstOpenAt = useMemo(() => (progress ? firstOpenIndex(progress, visible) : null), [progress, visible])
  const unfinishedCount = useMemo(
    () => (progress ? visible.filter((id) => !progress.states[id]?.resolved).length : 0),
    [progress, visible],
  )
  /** 点底部「完成」时：还有未做的题先跳到第一道未完成的题，全部完成才弹出结算页。 */
  const finishMain = useCallback(() => {
    if (firstOpenAt != null) {
      if (firstOpenAt === position) {
        toast.info(`当前第 ${firstOpenAt + 1} 题还没作答，完成后再结算`)
        return
      }
      jumpTo(firstOpenAt)
      toast.info(`还有 ${unfinishedCount} 题未做，已跳到第 ${firstOpenAt + 1} 题`)
      return
    }
    setPanel('settle')
  }, [firstOpenAt, jumpTo, position, unfinishedCount])

  /** 章节地图点宫殿/单元：跳到那里第一道没做的题；不在勾选范围里就先切回全部题目。 */
  const focusQuestions = useCallback((questionIds: readonly number[]) => {
    if (!progress) return
    const wanted = new Set(questionIds)
    const inView = visible.filter((id) => wanted.has(id))
    const pool = inView.length ? inView : progress.question_ids.filter((id) => wanted.has(id))
    const id = pool.find((qid) => !progress.states[qid]?.resolved) ?? pool[0]
    if (id == null) {
      toast.info('这里本轮没有可做的题')
      return
    }
    setInterlude(null)
    setStage('main')
    setPanel((value) => (value === 'map' ? null : value))
    setDirection(0)
    setKeyboardOption(0)
    store.dispatch({ kind: 'moved', index: progress.question_ids.indexOf(id) })
    if (!inView.length) {
      void saveSettings(store, { flow: { batch_unit_ids: [] } })
      toast.info('它不在勾选的范围里，已切回全部题目')
    }
  }, [progress, store, visible])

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

  /** 错题里补漏还没补完的（补完 = 改对 / 掌握 / 放过 / 到顶）；章节地图的「有错」只看这些。 */
  const openWrongIds = useMemo(() => {
    const byRoot = new Map(remediation.allChains.map((chain) => [chain.rootId, chain]))
    const ids = new Set<number>()
    for (const [key, state] of Object.entries(progress?.states ?? {})) {
      if (!state?.resolved || state.correct !== false) continue
      const chain = byRoot.get(Number(key))
      if (!chain || isChainOpen(chain)) ids.add(Number(key))
    }
    return ids
  }, [progress?.states, remediation.allChains])

  const ratingOfUnit = useCallback((unit: { unit_id: string; synced_rating: number | null }) => (
    flow?.manual_ratings?.[unit.unit_id] ?? unit.synced_rating ?? null
  ), [flow?.manual_ratings])
  /** 范围结算：确认弹窗里的范围；结算页的成绩单。 */
  const [rangeSettle, setRangeSettle] = useState<{ keys: BatchKey[]; title: string } | null>(null)
  const [settlement, setSettlement] = useState<SettlementShow | null>(null)
  const summarize = useCallback((keys: BatchKey[] | null, title: string) => {
    const live = store.getSnapshot()
    if (!live.session || !live.progress) return null
    return summarizeSettlement(live.session, live.progress, keys, { title, openWrongIds, ratingOf: ratingOfUnit })
  }, [openWrongIds, ratingOfUnit, store])
  const confirmRangeSettle = useCallback(async () => {
    if (!rangeSettle) return
    const summary = summarize(rangeSettle.keys, rangeSettle.title)
    if (!summary) return
    const settledNow = new Set(rangeSettle.keys)
    const scopeId = `s-${Date.now().toString(36)}`
    // 先放结算页（爽感不等网络），保存在后台进行。
    setPanel(null)
    setRangeSettle(null)
    setSettlement({ kind: 'range', summary, undo: { scopeId, batchKeys: [...(flow?.batch_unit_ids ?? [])] } })
    await saveSettings(store, {
      flow: {
        settled_scopes: [
          ...(flow?.settled_scopes ?? []),
          { id: scopeId, title: summary.title, keys: rangeSettle.keys, settled_at: new Date().toISOString(), summary },
        ],
        batch_unit_ids: (flow?.batch_unit_ids ?? []).filter((key) => !settledNow.has(key)),
      },
    })
  }, [flow?.batch_unit_ids, flow?.settled_scopes, rangeSettle, store, summarize])
  /** 结算页「撤销」：拿掉刚才那条结算记录，勾选范围恢复成结算前的样子；已写入的排期本来就不动。 */
  const undoSettlement = useCallback(async () => {
    const undo = settlement?.undo
    if (!undo) return
    const title = settlement.summary.title
    setSettlement(null)
    const live = store.getSnapshot().session?.settings.flow
    const saved = await saveSettings(store, {
      flow: {
        settled_scopes: (live?.settled_scopes ?? []).filter((scope) => scope.id !== undo.scopeId),
        batch_unit_ids: undo.batchKeys,
      },
    })
    if (saved) toast.info(`已撤销「${title}」的结算，题目放回本轮`)
  }, [settlement, store])
  /** 整轮结算：结算前先把成绩单算好，开了新一轮再放结算页。 */
  const confirmRoundSettle = useCallback(async () => {
    const summary = summarize(null, '本轮')
    try {
      await store.startNextRound(remediation.carryForNextRound())
    } catch (error) {
      toast.error(`结算没成功，本轮原样保留：${error instanceof Error ? error.message : '网络异常'}`)
      return
    }
    setPanel(null)
    if (summary) setSettlement({ kind: 'round', summary })
  }, [remediation, store, summarize])

  // 每天第一次打开（凌晨 3 点换日后）：上一轮自动结算存进历史，按今天到期的复习 + 今天的新宫殿开新一轮。
  // 等补漏记录读完再换，没补完的错题才能带过去；带上旧轮编号，多台设备同时打开也只换一次。
  const rolledFor = useRef<string | null>(null)
  const staleRoundId = session?.today && session.round.study_day < session.today ? session.round.round_id : null
  const { docReady: remediationReady, carryForNextRound } = remediation
  useEffect(() => {
    if (!staleRoundId || !remediationReady || rolledFor.current === staleRoundId || snapshot.sync === 'offline') return
    rolledFor.current = staleRoundId
    const summary = summarize(null, '本轮')
    void store.startNextRound(carryForNextRound(), staleRoundId)
      .then(() => {
        toast.success('新的一天：上一轮已自动结算，今天到期的复习和新宫殿已排好', {
          duration: 8000,
          action: summary ? { label: '看上一轮成绩', onClick: () => setSettlement({ kind: 'round', summary }) } : undefined,
        })
      })
      .catch(() => {
        rolledFor.current = null
      })
  }, [carryForNextRound, remediationReady, snapshot.sync, staleRoundId, store, summarize])

  /** 章节地图「查看宫殿」：在当前页打开宫殿导图并定位到那个单元；关掉后回到跟随当前题。 */
  const [lookupTarget, setLookupTarget] = useState<{ palaceId: number; nodeUids: readonly string[] } | null>(null)
  useEffect(() => {
    if (panel !== 'lookup') setLookupTarget(null)
  }, [panel])

  const railActions = useMemo<RailActions>(() => ({
    onToggleBatch: (keys: BatchKey[], on: boolean) => {
      const next = new Set(flow?.batch_unit_ids ?? [])
      keys.forEach((key) => (on ? next.add(key) : next.delete(key)))
      void saveSettings(store, { flow: { batch_unit_ids: [...next] } })
    },
    onOnlyBatch: (keys: BatchKey[]) => {
      void saveSettings(store, { flow: { batch_unit_ids: [...keys] } })
      toast.info('只做这里勾选的范围，点「做全部」恢复')
    },
    onClearBatch: () => void saveSettings(store, { flow: { batch_unit_ids: [] } }),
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
      void saveSettings(store, { flow: { deferred_unit_ids: [...deferred] } })
      toast.info(on ? `「${unit.title}」的题挪到最后做` : `「${unit.title}」恢复原来的顺序`)
    },
    onSkipPalaces: (palaces, skip, title) => {
      const ids = palaces.filter((palace) => palace.skipped !== skip).map((palace) => palace.palace_id)
      if (!ids.length) return
      store.dispatch({ kind: skip ? 'palaces_skipped' : 'palaces_unskipped', palace_ids: ids }, { immediate: true })
      void store.refresh()
      toast.info(skip ? `「${title}」本轮不再出题，排期不受影响` : `「${title}」恢复出题`)
    },
    onRedoWrong: (questionIds, title) => {
      const states = store.getSnapshot().progress?.states ?? {}
      const wrong = questionIds.filter((id) => states[id]?.resolved && states[id]?.correct === false)
      if (!wrong.length) {
        toast.info('这里没有要重做的错题')
        return
      }
      wrong.forEach((id) => store.dispatch({ kind: 'answer_undone', question_id: id }))
      void store.refresh()
      focusQuestions(wrong)
      toast.info(`「${title}」的 ${wrong.length} 道错题已清空作答，重做一遍`)
    },
    onFocusQuestions: (questionIds) => focusQuestions(questionIds),
    onOpenPalace: (palaceId, nodeUids) => {
      setLookupTarget({ palaceId, nodeUids: nodeUids ?? [] })
      setPanel('lookup')
    },
    onEditPalace: (palaceId) => {
      window.open(`/palaces/${palaceId}/edit`, '_blank', 'noopener')
    },
    onCopyQuestions: (questionIds) => {
      const ids = [...questionIds]
      void store.ensureQuestions(ids).then(() => copyQuestions.copyQuestions(ids.map((id) => store.getSnapshot().questions.get(id)).filter((q) => q != null)))
    },
    onCopyOutline: (palaceId) => void copyOutline.copyOutline(palaceId),
    onSettle: () => setPanel('settle'),
    onSettleScope: (keys, title) => {
      const picked = keys ?? flow?.batch_unit_ids ?? []
      if (!picked.length) return
      setRangeSettle({ keys: [...picked], title: keys ? title : (session ? studyScope(session, picked).label : title) })
      setPanel('range-settle')
    },
    onUnsettle: (keys, title) => {
      void saveSettings(store, { flow: { settled_scopes: unsettleKeys(flow?.settled_scopes, keys) } })
      toast.info(`「${title}」已撤销结算，没做的题放回本轮`)
    },
  }), [copyOutline, copyQuestions, flow?.batch_unit_ids, flow?.deferred_unit_ids, flow?.settled_scopes, focusQuestions, session, store])

  const shortcutQuestion = interludeItem?.question ?? current
  const shortcutState = interludeItem ? remediation.doc.states[interludeItem.question.id] : currentState
  const hasMoreInterludes = pendingInterludes.some((id) => id !== interlude)

  // 「撤销 / 重答」：PC 的 Ctrl+Z 和手机顶部的撤销按钮共用这一个入口。
  const resetCurrentAnswer = () => {
    if (interludeItem) {
      remediation.updateState(interludeItem.question.id, () => ({}))
      return
    }
    if (currentId != null) store.dispatch({ kind: 'answer_undone', question_id: currentId })
  }

  useQuizAnsweringShortcuts({
    enabled: stage === 'main' && panel === null && shortcutQuestion != null && answering.editingId == null,
    questionCount: visible.length,
    optionCount: getQuizChoiceShortcutOptionCount(shortcutQuestion),
    choiceShortcutsActive: shortcutQuestion != null && isQuizChoiceShortcutActive(shortcutQuestion.question_type, answerMode.mode),
    attemptClosed: isQuizChoiceAttemptClosed(shortcutState ?? {}),
    answerRevealed: Boolean(shortcutState?.resolved),
    hasNextQuestion: position < visible.length - 1 || hasMoreInterludes,
    keyboardOptionIndex: keyboardOption,
    setKeyboardOptionIndex: setKeyboardOption,
    interactionRootRef: interactionRef,
    onPreviousQuestion: back,
    onNextQuestion: advance,
    onSelectOption: () => undefined,
    onToggleMark: () => (!interludeItem && current ? void answering.toggleMark(current, !current.marked) : undefined),
    onDeleteQuestion: () => (!interludeItem && current ? void answering.deleteQuestion(current) : undefined),
    onResetAnswer: resetCurrentAnswer,
  })

  /** 已结算的范围不再出题；这里给主界面一个「放回本轮」的明确出口，避免题突然不见。 */
  const restoreAllSettled = useCallback(() => {
    void saveSettings(store, { flow: { settled_scopes: [] } })
    toast.info('已结算的范围放回本轮')
  }, [store])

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

  // 做题范围（右侧章节地图勾选）：三段共用。
  const scope = useMemo(() => (session ? studyScope(session, flow?.batch_unit_ids ?? []) : null), [flow?.batch_unit_ids, session])
  const previewItems = Object.entries(remediation.doc.preview?.questions ?? {})
    .filter(([, item]) => !scope || inStudyScope(scope, { unitId: item.unitId, palaceId: item.palaceId }))
    .map(([id]) => id)
  const previewDone = previewItems.filter((id) => remediation.doc.preview.states[id]?.resolved).length
  const counts = progress ? {
    preview: previewItems.length ? `${previewDone}/${previewItems.length}` : '',
    main: scope?.all === false || settledKeys.length
      ? `${visible.filter((id) => progress.states[id]?.resolved).length}/${visible.length}`
      : `${progress.completed_ids.length}/${progress.question_ids.length}`,
    remediation: remediation.summary.pendingQuestions
      ? `${remediation.summary.pendingQuestions} 待做`
      : remediation.overall.total ? `${remediation.overall.cleared}/${remediation.overall.total}` : '',
  } : { preview: '', main: '', remediation: '' }

  return {
    store, snapshot, session, progress, flow, answering, remediation,
    stage, setStage, panel, setPanel, direction,
    visible, position, currentId, current, currentState, goTo, advance, back, jumpTo, resumeAt, firstOpenAt, unfinishedCount, finishMain,
    resetCurrentAnswer,
    interlude, interludeItem, pendingInterludes,
    interactionRef, fontScale, lookupFocus, lookupTarget, palaceTitle,
    settledKeys, settledScopes: settledScopes ?? [], restoreAllSettled, openWrongIds, rangeSettle, summarize, confirmRangeSettle, confirmRoundSettle, settlement, setSettlement, undoSettlement, batchDone, railActions, menu, counts, scope,
  }
}

export type QuizFlowWorkspaceModel = ReturnType<typeof useQuizFlowWorkspace>
