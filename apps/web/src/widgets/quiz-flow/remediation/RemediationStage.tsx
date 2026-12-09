import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Sparkles } from 'lucide-react'
import { soundMark, soundTurn,
  buildDraftFromForm,
  canManuallyEditQuestion,
  getQuizChoiceShortcutOptionCount,
  isQuizChoiceAttemptClosed,
  isQuizChoiceShortcutActive,
  useQuizAnswerMode,
  useQuizAnsweringShortcuts,
  type QuizQuestionFormState,
  type QuizRuntimeState,
} from '@/modules/quiz/public'
import { rateQuizFlowUnitApi, type QuizFlowSnapshot, type QuizFlowStore } from '@/modules/quiz-flow/public'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import { toast } from '@/shared/feedback/toast'
import { cn } from '@/shared/lib/utils'
import { QuizAiAskButton } from '@/widgets/quiz-ai-ask'
import { ChainBrowser } from './ChainBrowser'
import type { ChainAction } from './ChainList'
import { EndPracticeDialog, ImportSheet, RedoDialog, type EndSummary } from './RemediationDialogs'
import { NextStepCard } from './NextStepCard'
import { RemediationActions, type RemediationRun } from './RemediationActions'
import { isChainOpen, planJobs, type ChainView, type RemediationQuestion } from './remediationModel'
import { appendNewQuestionIds, resolvePinnedCursor, sortBatchQuestionIds } from './practiceQueueOrder'
import { PracticeFilterChips, StagePractice, type PracticeFilter } from '../StagePractice'
import { remediationConsequence, useStoneHarden } from './RemediationQuestionView'
import { QuizAiTrapNote } from '@/widgets/quiz-flow/shared-stage/remediation/QuizAiCardChrome'
import type { ImportMode, RemediationController } from './useRemediationController'

const NEEDS_STATUSES: ChainView['status'][] = ['needs_generation', 'needs_next', 'failed']

/** 补漏题的级别徽章：和真题的题型标签放在同一个位置。 */
function LevelBadge({ level }: { level: number }) {
  return (
    <span className="flex shrink-0 items-center gap-1 rounded-full bg-qf-violet/20 px-2 py-0.5 font-semibold text-qf-violet">
      <Sparkles className="size-3" /> R{level}
    </span>
  )
}

function ParentNote({ stem }: { stem: string }) {
  if (!stem.trim()) return null
  return (
    <p className="mb-2.5 line-clamp-2 border-l-2 border-qf-violet/50 pl-2 text-[12px] leading-snug text-qf-faint">
      <span className="text-qf-muted">补的是这道错题：</span>{stem.replace(/\s+/g, ' ')}
    </p>
  )
}

function Consequence({ item, state }: { item: RemediationQuestion; state: QuizRuntimeState | undefined }) {
  const text = remediationConsequence(item, state)
  if (!text) return null
  return <p className={cn('mt-2 text-[12.5px]', state?.correct === false ? 'text-qf-bad-ink' : 'text-qf-ok-ink')}>{text}</p>
}

export function RemediationStage({
  controller,
  store,
  snapshot,
  onBackToMain,
  shortcutsDisabled = false,
  fontScalePercent = 100,
  variant = 'desktop',
}: {
  controller: RemediationController
  store: QuizFlowStore
  snapshot: QuizFlowSnapshot
  onBackToMain: () => void
  shortcutsDisabled?: boolean
  fontScalePercent?: number
  /** 手机用和真题一样的上下滑题卡，电脑用同一张题卡和底栏 */
  variant?: 'phone' | 'desktop'
}) {
  const { doc, batchChains, chains } = controller
  const session = snapshot.session
  const [practicing, setPracticing] = useState(false)
  const [sessionRoots, setSessionRoots] = useState<number[]>([])
  const [sessionOrder, setSessionOrder] = useState<number[]>([])
  const [activeQuestionId, setActiveQuestionId] = useState<number | null>(null)
  const [cursor, setCursor] = useState(0)
  const [direction, setDirection] = useState<1 | -1 | 0>(0)
  const [editingId, setEditingId] = useState<number | null>(null)
  const [keyboardOption, setKeyboardOption] = useState(0)
  const [filter, setFilter] = useState<PracticeFilter>('all')
  const [importTarget, setImportTarget] = useState<{ rootIds: number[]; autoRead: boolean; mode: ImportMode } | null>(null)
  const [redoChains, setRedoChains] = useState<ChainView[] | null>(null)
  const [endSummary, setEndSummary] = useState<EndSummary | null>(null)
  const [selected, setSelected] = useState<Set<number> | null>(null)
  // 点了操作区的按钮：等设置（含分批）生效、这一批定下来后再真正复制 / 导入 / 出题。
  const [pendingRun, setPendingRun] = useState<RemediationRun | null>(null)
  const dialogOpen = importTarget != null || redoChains != null || endSummary != null
  const interactionRef = useRef<HTMLDivElement | null>(null)
  const answerMode = useQuizAnswerMode()

  // 练习期间固定这批错题根，避免答对最后一题击碎后当前题瞬间消失或题号条乱跳。
  const activeRootOrder = useMemo(() => {
    const order = new Map<number, number>()
    for (const rootId of sessionRoots) {
      if (!order.has(rootId)) order.set(rootId, order.size)
    }
    for (const chain of batchChains) {
      if (!order.has(chain.rootId)) order.set(chain.rootId, order.size)
    }
    return order
  }, [batchChains, sessionRoots])

  // 正在做题时冻结已有题目的顺序，AI 在后台新生成的题只追加到队尾，绝不插到前面打乱顺序。
  const mergedOrder = useMemo(() => {
    if (!practicing) return { order: [] as number[], appended: [] as number[] }
    const incoming = sortBatchQuestionIds(doc.questions, activeRootOrder)
    return appendNewQuestionIds(sessionOrder, incoming)
  }, [activeRootOrder, doc.questions, practicing, sessionOrder])

  useEffect(() => {
    if (practicing && mergedOrder.appended.length > 0) {
      setSessionOrder(mergedOrder.order)
    }
  }, [mergedOrder.appended.length, mergedOrder.order, practicing])

  const fullList = useMemo(() => (
    practicing ? mergedOrder.order.filter((id) => Boolean(doc.questions[id])) : []
  ), [doc.questions, mergedOrder.order, practicing])
  const wrongIds = useMemo(() => fullList.filter((id) => doc.states[id]?.resolved && doc.states[id]?.correct === false), [doc.states, fullList])
  const markedIds = useMemo(() => fullList.filter((id) => doc.questions[id]?.question.marked), [doc.questions, fullList])
  // 只看做错的 / 标记的：筛完没题了就回到全部。
  const list = filter === 'wrong' && wrongIds.length ? wrongIds : filter === 'marked' && markedIds.length ? markedIds : fullList
  const activeFilter: PracticeFilter = list === fullList ? 'all' : filter

  const safeCursor = resolvePinnedCursor(list, activeQuestionId, cursor)
  const currentId = list[safeCursor]
  const current = currentId != null ? doc.questions[currentId] : undefined
  const currentState = current ? doc.states[current.question.id] : undefined

  const goTo = useCallback((index: number) => {
    if (!list.length) return
    setKeyboardOption(0)
    const target = Math.max(0, Math.min(index, list.length - 1))
    if (target !== safeCursor) soundTurn('remediation', target > safeCursor ? 'next' : 'prev')
    setDirection(target > safeCursor ? 1 : target < safeCursor ? -1 : 0)
    setEditingId(null)
    setCursor(target)
    setActiveQuestionId(list[target] ?? null)
  }, [list, safeCursor])

  const goPrev = useCallback(() => {
    goTo(safeCursor - 1)
  }, [goTo, safeCursor])

  const goNext = useCallback(() => {
    goTo(safeCursor + 1)
  }, [goTo, safeCursor])

  // ↑ 标记：与真题一致，标记写进补漏文档里这道题（题号条上会显示标记角标）。
  const toggleMark = useCallback(() => {
    if (!current) return
    const id = current.question.id
    const marked = !current.question.marked
    soundMark('remediation', marked)
    void controller.mutate((d) => {
      const item = d.questions[id]
      if (!item) return d
      return { ...d, questions: { ...d.questions, [id]: { ...item, question: { ...item.question, marked } } } }
    })
    toast.info(marked ? '已标记这道补漏题（↑ 取消）' : '已取消标记')
  }, [controller, current])

  // 撤销本题作答：PC 的 Ctrl+Z 与按钮共用。
  const resetCurrent = useCallback(() => {
    if (!current) return
    controller.updateState(current.question.id, () => ({}))
  }, [controller, current])

  // Backspace 删除本题：与真题一致先移走、带「撤销」；补漏题只存在本地文档里，撤销就是原样放回原位。
  const deleteCurrent = useCallback(() => {
    if (!current) return
    const id = current.question.id
    const removed = doc.questions[id]
    const removedState = doc.states[id]
    if (!removed) return
    const nextFallbackId = list[safeCursor + 1] ?? list[safeCursor - 1] ?? null
    setActiveQuestionId(nextFallbackId)
    setCursor(Math.min(safeCursor, Math.max(0, list.length - 2)))
    void controller.mutate((d) => {
      const questions = { ...d.questions }
      delete questions[id]
      const states = { ...d.states }
      delete states[id]
      return { ...d, questions, states }
    })
    toast.success('已删除这道补漏题', {
      duration: 8000,
      action: {
        label: '撤销',
        onClick: () => {
          setActiveQuestionId(id)
          void controller.mutate((d) => ({
            ...d,
            questions: { ...d.questions, [id]: removed },
            states: removedState ? { ...d.states, [id]: removedState } : d.states,
          }))
        },
      },
    })
  }, [controller, current, doc.questions, doc.states, list, safeCursor])

  const exitPractice = useCallback(() => {
    setPracticing(false)
    setSessionRoots([])
    setSessionOrder([])
    setActiveQuestionId(null)
    setFilter('all')
    setEndSummary(null)
  }, [])

  /** 结束：还有没做的题就先问剩下的怎么处理；都做完了直接回补漏页。 */
  const requestEnd = useCallback(() => {
    const pendingChains = controller.allChains.filter((chain) => activeRootOrder.has(chain.rootId) && chain.status === 'answering')
    const pendingQuestions = pendingChains.reduce((sum, chain) => sum + chain.pendingIds.length, 0)
    if (!pendingQuestions) {
      exitPractice()
      return
    }
    const answeredIds = fullList.filter((id) => doc.states[id]?.resolved)
    setEndSummary({
      total: fullList.length,
      answered: answeredIds.length,
      correct: answeredIds.filter((id) => doc.states[id]?.correct !== false).length,
      pendingChains,
      pendingQuestions,
    })
  }, [activeRootOrder, controller.allChains, doc.states, exitPractice, fullList])

  const startPracticing = useCallback((added: readonly RemediationQuestion[] = []) => {
    // 刚导入的题可能属于别的批次 / 先放着的错题：一起排进来，并从第一道新题开始。
    const roots = [...new Set([...batchChains.map((chain) => chain.rootId), ...added.map((item) => item.rootId)])]
    const rootOrder = new Map(roots.map((id, idx) => [id, idx]))
    const nextQuestions = { ...doc.questions, ...Object.fromEntries(added.map((item) => [item.question.id, item])) }
    const ordered = sortBatchQuestionIds(nextQuestions, rootOrder)
    const firstAdded = added.length ? ordered.findIndex((id) => added.some((item) => item.question.id === id)) : -1
    const firstOpen = firstAdded >= 0 ? firstAdded : ordered.findIndex((id) => !doc.states[id]?.resolved)
    const startIndex = firstOpen >= 0 ? firstOpen : 0
    setSessionRoots(roots)
    setSessionOrder(ordered)
    setPracticing(true)
    setFilter('all')
    setKeyboardOption(0)
    setCursor(startIndex)
    setActiveQuestionId(ordered[startIndex] ?? null)
  }, [batchChains, doc.questions, doc.states])

  useQuizAnsweringShortcuts({
    enabled: !shortcutsDisabled && practicing && current != null && !dialogOpen && editingId == null,
    questionCount: list.length,
    optionCount: getQuizChoiceShortcutOptionCount(current?.question ?? null),
    choiceShortcutsActive: current != null && isQuizChoiceShortcutActive(current.question.question_type, answerMode.mode),
    attemptClosed: isQuizChoiceAttemptClosed(currentState ?? {}),
    answerRevealed: Boolean(currentState?.resolved),
    hasNextQuestion: safeCursor < list.length - 1,
    keyboardOptionIndex: keyboardOption,
    setKeyboardOptionIndex: setKeyboardOption,
    interactionRootRef: interactionRef,
    onPreviousQuestion: goPrev,
    onNextQuestion: goNext,
    onSelectOption: () => undefined,
    onToggleMark: toggleMark,
    onDeleteQuestion: deleteCurrent,
    onResetAnswer: resetCurrent,
  })

  const rootIds = useMemo(() => chains.map((chain) => chain.rootId).filter((id) => id > 0), [chains])
  useEffect(() => {
    void store.ensureQuestions(rootIds)
  }, [rootIds, store])
  const questionOf = (id: number): PalaceQuizQuestion | undefined => (id < 0 ? doc.questions[id]?.question : snapshot.questions.get(id))
  const unitTitle = (unitId: string) => session?.map.units.find((unit) => unit.unit_id === unitId)?.title ?? '整座宫殿'
  const { palaceTitle } = controller
    const batched = controller.batch.total > 1 || doc.batch_mode !== 'all'
  const frozen = new Set(doc.batch_roots)
  const batchLabel = (chain: ChainView) => {
    if (!batched) return null
    if (frozen.has(chain.rootId)) return `第 ${doc.batch_number} 批`
    return isChainOpen(chain) ? '后续批次' : null
  }
  /** 做题时题头写清这道补漏题补的是哪里。 */
  const contextOf = (item: RemediationQuestion) => {
    const unit = item.unitId ? session?.map.units.find((u) => u.unit_id === item.unitId)?.title : null
    const batch = item.batchNumber ?? (batched && frozen.has(item.rootId) ? doc.batch_number : null)
    return [palaceTitle(item.palaceId), unit, batch != null ? `第 ${batch} 批` : null].filter(Boolean).join(' · ')
  }

  /** 打开「复制 / 导入」：默认给还没题的错题；都有题了就给这一批全部（可以选替换）。 */
  const openImport = (rootIds?: number[], autoRead = false) => {
    const needing = batchChains.filter((chain) => NEEDS_STATUSES.includes(chain.status) && isChainOpen(chain))
    const ids = rootIds?.length ? rootIds : (needing.length ? needing : batchChains.filter(isChainOpen)).map((chain) => chain.rootId)
    if (!ids.length) {
      toast.info('现在没有要补的错题')
      return
    }
    // 默认「追加」（不删任何题）；要替换在面板里切。
    setImportTarget({ rootIds: ids, autoRead, mode: 'append' })
  }

  const runAction = (list: ChainView[], action: ChainAction) => {
    if (!list.length) return
    if (action === 'mastered') master(list)
    else if (action === 'redo') setRedoChains(list)
    else if (action === 'import') openImport(list.map((chain) => chain.rootId))
    else controller.dispose(list.map((chain) => chain.rootId), action)
  }
  const onDispose = (chain: ChainView, action: ChainAction) => runAction([chain], action)
  const toggleSelected = (ids: number[]) => setSelected((current) => {
    const next = new Set(current ?? [])
    ids.forEach((id) => (next.has(id) ? next.delete(id) : next.add(id)))
    return next
  })
  const selectedChains = selected ? chains.filter((chain) => selected.has(chain.rootId)) : []

  const master = (list: ChainView[]) => {
    controller.dispose(list.map((c) => c.rootId), 'mastered')
    if (!session) return
    for (const unitId of new Set(list.map((c) => c.unitId).filter((u) => !u.startsWith('palace:')))) {
      void rateQuizFlowUnitApi(session.round.round_id, unitId, 3)
        .then((result) => toast.success(`「${unitTitle(unitId)}」记为记得${result.change?.due_date ? `，下次 ${result.change.due_date.slice(5)}` : ''}`))
    }
  }

  const needsGenCount = batchChains.filter((chain) => chain.status === 'needs_generation').length

  /** 操作区的按钮：设置已经立即生效了；等补漏记录读好、这一批定下来再真正复制 / 导入 / 出题。 */
  const runMethod = (run: RemediationRun) => setPendingRun(run)
  useEffect(() => {
    if (!pendingRun || !controller.docReady) return
    if (doc.batch_mode !== 'all' && !doc.batch_roots.length) return
    setPendingRun(null)
    const held = new Set(doc.held_roots ?? [])
    const needing = batchChains.filter((chain) => NEEDS_STATUSES.includes(chain.status) && isChainOpen(chain))
    if (pendingRun === 'ai') {
      void controller.generate(planJobs(batchChains.filter((chain) => !held.has(chain.rootId)), ['needs_generation']), 'manual')
    } else if (pendingRun === 'paste') {
      openImport(undefined, true)
    } else if (!needing.length) {
      toast.info('这一批的错题都已经有题了；要换题可以在列表里点「重来」')
    } else {
      void controller.copyPrompt(needing.map((chain) => chain.rootId)).then((ok) => {
        if (ok) toast.success('出题提示词已复制：发给外部 AI，再把它的完整回复复制回来，点「粘贴回复导入」')
      })
    }
    // openImport 每次渲染都是新的，不放进依赖
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [batchChains, controller, doc.batch_mode, doc.batch_roots.length, doc.held_roots, pendingRun])

  // 做题时和真题完全同一套界面（手机抖音式题卡 / 电脑题卡 + 底栏），只多补漏专属的几样。
  const saveEdit = (form: QuizQuestionFormState) => {
    if (!current) return
    let draft: ReturnType<typeof buildDraftFromForm>
    try {
      draft = buildDraftFromForm(form)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '题目没填完整')
      return
    }
    const id = current.question.id
    void controller.mutate((d) => {
      const item = d.questions[id]
      if (!item) return d
      const states = { ...d.states }
      delete states[id]
      return { ...d, questions: { ...d.questions, [id]: { ...item, question: { ...item.question, ...draft } as PalaceQuizQuestion } }, states }
    })
    setEditingId(null)
    toast.success('补漏题已更新，原来的作答已清空，可以重新作答')
  }
  useStoneHarden(practicing ? current : undefined, currentState)
  // 「AI 问」对着一道补漏题：做题时是正在做的那道；列表页上没有「正在做」，就对着「开始补漏」会先打开的第一道。
  const aiItem = practicing ? current : (() => {
    const firstId = sortBatchQuestionIds(doc.questions, activeRootOrder)[0]
    return firstId != null ? doc.questions[firstId] : undefined
  })()
  const aiTarget = aiItem ? {
    question: aiItem.question,
    state: doc.states[aiItem.question.id],
    palaceId: aiItem.palaceId,
    palaceTitle: controller.palaceTitle(aiItem.palaceId),
    bankQuestionId: null,
  } : null
  // AI 生成的解析写回补漏题本身（补漏题存在补漏 doc 里，不走真题的 store）。
  const mutateDoc = controller.mutate
  const putAiAnalysis = useCallback((question: PalaceQuizQuestion) => {
    void mutateDoc((d) => {
      const item = d.questions[question.id]
      if (!item) return d
      return { ...d, questions: { ...d.questions, [question.id]: { ...item, question: { ...item.question, analysis: question.analysis } } } }
    })
  }, [mutateDoc])
  const fullFirstOpen = fullList.findIndex((id) => !doc.states[id]?.resolved)
  const fullUnfinishedCount = fullFirstOpen >= 0 ? fullList.filter((id) => !doc.states[id]?.resolved).length : 0
  const finishPractice = activeFilter !== 'all' && fullFirstOpen >= 0
    ? {
      label: `去未完成（剩 ${fullUnfinishedCount} 题）`,
      onClick: () => {
        setFilter('all')
        setDirection(0)
        setEditingId(null)
        setKeyboardOption(0)
        setCursor(fullFirstOpen)
        toast.info(`还有 ${fullUnfinishedCount} 题未做，已切回全部并跳到第 ${fullFirstOpen + 1} 题`)
      },
    }
    : { label: '做完了，看下一步', onClick: requestEnd }
  const practiceOverlay = practicing && current ? (
    <StagePractice
      variant={variant}
      flavor="remediation"
      question={current.question}
      state={currentState}
      questionAt={(index) => doc.questions[list[index]]?.question}
      stateAt={(index) => doc.states[list[index]]}
      count={list.length}
      cursor={safeCursor}
      direction={direction}
      backLabel="结束"
      backTitle="结束这次补漏，回到补漏列表"
      onBack={requestEnd}
      progressText={`${controller.batch.total > 1 ? `第 ${controller.batch.number} / ${controller.batch.total} 批 · ` : ''}${safeCursor + 1} / ${list.length}`}
      context={contextOf(current)}
      aiPalace={{ id: current.palaceId, title: controller.palaceTitle(current.palaceId) }}
      onAiQuestionUpdated={putAiAnalysis}
      comboScopeKey={`remediation:${current.rootId}`}
      badge={<LevelBadge level={current.level} />}
      accent="remediation"
      topSlot={<ParentNote stem={questionOf(current.parentId)?.stem ?? ''} />}
      afterSlot={(
        <>
          {variant === 'desktop' ? <QuizAiTrapNote question={current.question} answered={currentState?.resolved === true} /> : null}
          <Consequence item={current} state={currentState} />
        </>
      )}
      filterSlot={(
        <PracticeFilterChips
          filter={activeFilter}
          counts={{ all: fullList.length, wrong: wrongIds.length, marked: markedIds.length }}
          onFilter={(value) => {
            setFilter(value)
            setCursor(0)
            setActiveQuestionId(null)
            setKeyboardOption(0)
          }}
        />
      )}
      finish={finishPractice}
      fontScalePercent={fontScalePercent}
      interactionRef={interactionRef}
      editing={editingId === current.question.id}
      onEdit={canManuallyEditQuestion(current.question.question_type) ? () => setEditingId(current.question.id) : undefined}
      onCancelEdit={() => setEditingId(null)}
      onSaveEdit={saveEdit}
      onStateChange={(updater) => controller.updateState(current.question.id, updater)}
      onJump={goTo}
      onPrev={goPrev}
      onNext={goNext}
      onToggleMark={toggleMark}
      onDelete={deleteCurrent}
      onReset={resetCurrent}
    />
  ) : null

  const dialogs = (
    <>
      {importTarget ? (
        <ImportSheet
          key={importTarget.rootIds.join(',')}
          controller={controller}
          rootIds={importTarget.rootIds}
          autoReadClipboard={importTarget.autoRead}
          defaultMode={importTarget.mode}
          onClose={() => setImportTarget(null)}
          onImported={(added) => {
            setSelected(null)
            startPracticing(added)
          }}
        />
      ) : null}
      {redoChains ? (
        <RedoDialog
          controller={controller}
          chains={redoChains}
          onClose={() => setRedoChains(null)}
          onImport={(rootIds) => {
            setSelected(null)
            setImportTarget({ rootIds, autoRead: false, mode: 'append' })
          }}
        />
      ) : null}
      {endSummary ? (
        <EndPracticeDialog
          summary={endSummary}
          onClose={() => setEndSummary(null)}
          onKeep={exitPractice}
          onDispose={(action) => {
            runAction(endSummary.pendingChains, action)
            exitPractice()
          }}
        />
      ) : null}
    </>
  )

  if (practiceOverlay) return <>{practiceOverlay}{dialogs}</>

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-1">
      <div className="flex justify-end" data-testid="remediation-overview-ai">
        <QuizAiAskButton variant="pill" target={aiTarget} onQuestionUpdated={putAiAnalysis} />
      </div>
      <NextStepCard
        controller={controller}
        onPractice={() => startPracticing()}
        onBackToMain={onBackToMain}
        onMasterUnits={master}
        onImportClipboard={() => openImport(doc.manual_pack?.root_ids, true)}
        onOpenImport={(rootIds) => openImport(rootIds)}
        onRedo={(list) => setRedoChains(list)}
      />
      <RemediationActions
        doc={doc}
        batchText={controller.batch.total > 1 ? `第 ${controller.batch.number} 批 · ` : ''}
        pendingCount={needsGenCount}
        copied={doc.manual_pack != null && doc.manual_pack.batch_number === controller.batch.number}
        modelText={controller.aiModelText}
        onRun={runMethod}
        onSwitchMode={controller.switchMode}
        onChange={controller.changeSettings}
        onChangeModel={() => void controller.changeModel()}
      />
      {controller.batch.total > 1 ? (
        <div className="flex items-center gap-3 px-1" data-testid="remediation-batch-progress">
          {controller.batch.total > 1 ? (
            <>
              <span className="shrink-0 text-xs font-semibold text-qf-ink-soft">分批补漏 · 第 {controller.batch.number} / {controller.batch.total} 批</span>
              <div className="flex min-w-0 flex-1 gap-1" aria-hidden>
                {Array.from({ length: Math.min(controller.batch.total, 12) }, (_, index) => (
                  <span key={index} className={cn('h-1.5 flex-1 rounded-full', index + 1 < controller.batch.number ? 'bg-qf-ok/70' : index + 1 === controller.batch.number ? 'bg-qf-amber' : 'bg-qf-glass-hover')} />
                ))}
              </div>
              <span className="shrink-0 text-[11px] tabular-nums text-qf-faint">这批 {batchChains.length} 道{controller.batch.remainingAfter ? ` · 后面 ${controller.batch.remainingAfter} 道` : ''}</span>
            </>
          ) : null}
        </div>
      ) : null}
      <ChainBrowser
        chains={chains}
        batchChains={batchChains}
        batched={controller.batch.total > 1}
        batchNumber={controller.batch.number}
        questionOf={questionOf}
        unitTitle={unitTitle}
        palaceTitle={palaceTitle}
        batchLabel={batchLabel}
        onDispose={onDispose}
        selected={selected}
        onToggleSelect={() => setSelected((current) => (current ? null : new Set()))}
        onToggle={toggleSelected}
      />
      {controller.outOfScope ? (
        <p data-testid="remediation-out-of-scope" className="rounded-xl border border-dashed border-qf-border px-3 py-2 text-[12px] text-qf-muted">
          范围外还有 {controller.outOfScope} 道错题没显示：右侧章节地图勾选的范围之外。勾上它们所在的宫殿，或点「做全部」就能看到；结算本轮时它们照样会带到下一轮。
        </p>
      ) : null}
      {selected ? (
        <div data-testid="remediation-select-bar" className="sticky bottom-0 z-10 mt-auto flex flex-wrap items-center gap-1.5 rounded-2xl border border-qf-border-strong bg-qf-sheet px-3 py-2 shadow-[0_-12px_40px_-24px_var(--color-qf-shadow)]">
          <span className="text-[13px] font-semibold tabular-nums text-qf-ink">已选 {selectedChains.length}</span>
          <button type="button" onClick={() => setSelected(selectedChains.length === chains.length ? new Set() : new Set(chains.map((chain) => chain.rootId)))} className="rounded-lg px-2 py-1 text-xs text-qf-sky hover:bg-qf-glass-hover">{selectedChains.length === chains.length ? '全不选' : '全选'}</button>
          <div className="ml-auto flex flex-wrap gap-1">
            {([
              ['deferred', '先跳过', selectedChains.some(isChainOpen)],
              ['let_go', '不补了', selectedChains.some(isChainOpen)],
              ['mastered', '会了', selectedChains.some((chain) => chain.status !== 'mastered')],
              ['open', '恢复', selectedChains.some((chain) => chain.status === 'deferred' || chain.status === 'let_go' || chain.status === 'mastered')],
              ['redo', '重来', selectedChains.some((chain) => chain.levels.length > 0)],
              ['import', '导入', selectedChains.length > 0],
            ] as const).map(([action, label, enabled]) => (
              <button
                key={action}
                type="button"
                disabled={!enabled}
                onClick={() => {
                  const list = action === 'open'
                    ? selectedChains.filter((chain) => chain.status === 'deferred' || chain.status === 'let_go' || chain.status === 'mastered')
                    : action === 'deferred' || action === 'let_go' ? selectedChains.filter(isChainOpen) : selectedChains
                  runAction(list, action)
                  if (action !== 'redo' && action !== 'import') setSelected(new Set())
                }}
                className={cn('rounded-lg px-2.5 py-1.5 text-xs disabled:opacity-35', action === 'mastered' ? 'text-qf-ok' : action === 'redo' ? 'text-qf-amber' : 'text-qf-ink-soft', 'hover:bg-qf-glass-hover')}
              >{label}</button>
            ))}
          </div>
        </div>
      ) : null}
      {dialogs}
    </div>
  )
}
