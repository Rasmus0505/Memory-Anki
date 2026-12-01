import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, ArrowRight, ClipboardPaste, Copy, Undo2 } from 'lucide-react'
import { soundMark, soundTurn,
  getQuizChoiceShortcutOptionCount,
  isQuizChoiceAttemptClosed,
  isQuizChoiceShortcutActive,
  useQuizAnswerMode,
  useQuizAnsweringShortcuts,
  type QuizRuntimeState,
} from '@/modules/quiz/public'
import { NumberStrip, rateQuizFlowUnitApi, type QuizFlowSnapshot, type QuizFlowStore } from '@/modules/quiz-flow/public'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import { toast } from '@/shared/feedback/toast'
import { cn } from '@/shared/lib/utils'
import { QuizAiAskButton } from '@/widgets/quiz-ai-ask'
import { buildJobPrompt, importGenerated } from './remediationAdapters'
import { ChainList } from './ChainList'
import { NextStepCard } from './NextStepCard'
import { isChainOpen, planJobs, type ChainView, type RemediationQuestion } from './remediationModel'
import { RemediationQuestionView } from './RemediationQuestionView'
import { RemediationSettings } from './RemediationSettings'
import type { RemediationController } from './useRemediationController'

function sortBatchQuestionIds(
  questions: Readonly<Record<string, RemediationQuestion>>,
  rootOrder: ReadonlyMap<number, number>,
): number[] {
  return Object.values(questions)
    .filter((item) => rootOrder.has(item.rootId))
    .sort((a, b) => (a.level - b.level)
      || ((rootOrder.get(a.rootId) ?? 0) - (rootOrder.get(b.rootId) ?? 0))
      || (Math.abs(a.question.id) - Math.abs(b.question.id)))
    .map((item) => item.question.id)
}

export function RemediationStage({
  controller,
  store,
  snapshot,
  onBackToMain,
  shortcutsDisabled = false,
  fontScalePercent = 100,
}: {
  controller: RemediationController
  store: QuizFlowStore
  snapshot: QuizFlowSnapshot
  onBackToMain: () => void
  shortcutsDisabled?: boolean
  fontScalePercent?: number
}) {
  const { doc, batchChains, chains } = controller
  const session = snapshot.session
  const [practicing, setPracticing] = useState(false)
  const [sessionRoots, setSessionRoots] = useState<number[]>([])
  const [cursor, setCursor] = useState(0)
  const [keyboardOption, setKeyboardOption] = useState(0)
  const [pasteOpen, setPasteOpen] = useState(false)
  const [pasteText, setPasteText] = useState('')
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

  const list = useMemo(() => (
    practicing ? sortBatchQuestionIds(doc.questions, activeRootOrder) : []
  ), [activeRootOrder, doc.questions, practicing])

  const safeCursor = list.length ? Math.max(0, Math.min(cursor, list.length - 1)) : 0
  const currentId = list[safeCursor]
  const current = currentId != null ? doc.questions[currentId] : undefined
  const currentState = current ? doc.states[current.question.id] : undefined

  const goTo = useCallback((index: number) => {
    if (!list.length) return
    setKeyboardOption(0)
    const target = Math.max(0, Math.min(index, list.length - 1))
    if (target !== safeCursor) soundTurn('remediation', target > safeCursor ? 'next' : 'prev')
    setCursor(target)
  }, [list.length, safeCursor])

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

  // Backspace 删除本题：与真题一致先移走、带「撤销」；补漏题只存在本地文档里，撤销就是原样放回。
  const deleteCurrent = useCallback(() => {
    if (!current) return
    const id = current.question.id
    const removed = doc.questions[id]
    const removedState = doc.states[id]
    if (!removed) return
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
          void controller.mutate((d) => ({
            ...d,
            questions: { ...d.questions, [id]: removed },
            states: removedState ? { ...d.states, [id]: removedState } : d.states,
          }))
        },
      },
    })
  }, [controller, current, doc.questions, doc.states])

  const exitPractice = useCallback(() => {
    setPracticing(false)
    setSessionRoots([])
  }, [])

  const startPracticing = useCallback((nextQuestions: Readonly<Record<string, RemediationQuestion>> = doc.questions) => {
    const roots = batchChains.map((chain) => chain.rootId)
    const rootOrder = new Map(roots.map((id, idx) => [id, idx]))
    const ordered = sortBatchQuestionIds(nextQuestions, rootOrder)
    const firstOpen = ordered.findIndex((id) => !doc.states[id]?.resolved)
    setSessionRoots(roots)
    setPracticing(true)
    setKeyboardOption(0)
    setCursor(firstOpen >= 0 ? firstOpen : 0)
  }, [batchChains, doc.questions, doc.states])

  useQuizAnsweringShortcuts({
    enabled: !shortcutsDisabled && practicing && current != null && !pasteOpen,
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
  const others = chains.filter((chain) => !batchChains.includes(chain))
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

  const onDispose = (chain: ChainView, action: 'deferred' | 'let_go' | 'mastered' | 'open') => (
    action === 'mastered' ? master([chain]) : controller.dispose([chain.rootId], action)
  )

  const master = (list: ChainView[]) => {
    controller.dispose(list.map((c) => c.rootId), 'mastered')
    if (!session) return
    for (const unitId of new Set(list.map((c) => c.unitId).filter((u) => !u.startsWith('palace:')))) {
      void rateQuizFlowUnitApi(session.round.round_id, unitId, 3)
        .then((result) => toast.success(`「${unitTitle(unitId)}」记为记得${result.change?.due_date ? `，下次 ${result.change.due_date.slice(5)}` : ''}`))
    }
  }

  const copyPack = async () => {
    const planned = planJobs(batchChains)
    if (!planned.length) {
      toast.info('这一批没有需要出题的错题')
      return
    }
    await store.ensureQuestions(planned.flatMap((job) => job.sourceIds.filter((id) => id > 0)))
    const states = { ...(snapshot.progress?.states ?? {}), ...doc.states } as Record<number, QuizRuntimeState>
    const texts = await Promise.all(planned.map((job) => buildJobPrompt(job, job.sourceIds.map(questionOf).filter((q): q is PalaceQuizQuestion => q != null), states, doc)))
    await navigator.clipboard.writeText(texts.join('\n\n---\n\n'))
    const roots = planned.flatMap((job) => job.rootIds)
    const palaces = [...new Set(planned.map((job) => palaceTitle(job.palaceId)))]
    const again = doc.manual_pack?.batch_number === controller.batch.number
    // 只记一笔「复制过」，不改任何题和链的状态；再点只是重新复制同一批。
    void controller.mutate((d) => ({ ...d, manual_pack: { batch_number: controller.batch.number, root_ids: roots, copied_at: new Date().toISOString() } }))
    toast.success(again
      ? '已重新复制同一批攻坚包，进度没有任何变化'
      : `攻坚包已复制（${palaces.slice(0, 2).join('、')}${palaces.length > 2 ? ` 等 ${palaces.length} 座宫殿` : ''}，${roots.length} 道错题）。把外部 AI 的完整回复复制下来，再点「从剪贴板导入并开始」`)
  }

  const importText = async (raw: string) => {
    if (!session || !raw.trim()) return
    const needing = batchChains.filter((chain) => chain.status === 'needs_generation' || chain.status === 'needs_next' || chain.status === 'failed')
    const sourceIds = needing.flatMap((chain) => chain.nextSourceIds)
    const level = Math.min(...needing.map((chain) => chain.nextLevel), 9) || 1
    const result = importGenerated(raw, {
      session, doc, level, jobId: null, sourceIds, palaceId: needing[0]?.palaceId ?? null,
      mainQuestions: sourceIds.map(questionOf).filter((q): q is PalaceQuizQuestion => q != null && q.id > 0),
    })
    if (!result.added.length) {
      toast.error(result.errors[0] ?? '没读到可用的题目，确认复制的是 AI 的完整回复')
      return
    }
    if (doc.batch_mode !== 'all') {
      const batchRoots = new Set(doc.batch_roots)
      result.added.forEach((item) => {
        if (batchRoots.has(item.rootId)) item.batchNumber = doc.batch_number
      })
    }
    const mergedQuestions = { ...doc.questions, ...Object.fromEntries(result.added.map((item) => [item.question.id, item])) }
    await controller.mutate((currentDoc) => ({ ...currentDoc, questions: { ...currentDoc.questions, ...Object.fromEntries(result.added.map((item) => [item.question.id, item])) } }))
    void controller.mutate((d) => ({ ...d, manual_pack: null }))
    setPasteOpen(false)
    setPasteText('')
    startPracticing(mergedQuestions)
    toast.success(`导入 ${result.added.length} 道补漏题${result.rejected ? `，${result.rejected} 道来源不符已拒收` : ''}，开始做吧`)
  }

  const importClipboard = async () => {
    try {
      await importText(await navigator.clipboard.readText())
    } catch {
      setPasteOpen(true)
      toast.info('读不到剪贴板，请把回复粘贴到下面的框里')
    }
  }

  // 做题时铺满整个窗口（与看全貌互斥）：题目卡占满高度，不再被设置、错题列表挤成一小条。
  const practiceOverlay = practicing && current ? (
    <div data-testid="remediation-practice" className="qf-ink-scope fixed inset-0 z-[70] flex flex-col gap-3 bg-qf-bg px-6 py-4 text-qf-ink">
      <div className="flex items-center gap-3">
        <button type="button" onClick={exitPractice} className="flex shrink-0 items-center gap-1 rounded-xl border border-qf-border px-3 py-2 text-sm text-qf-ink-soft transition hover:bg-qf-glass-hover">
          <ArrowLeft className="size-4" /> 看补漏全貌
        </button>
        <span className="shrink-0 text-xs tabular-nums text-qf-muted">
          {controller.batch.total > 1 ? `第 ${controller.batch.number} / ${controller.batch.total} 批 · ` : ''}{safeCursor + 1} / {list.length}
        </span>
        <div className="min-w-0 flex-1">
          <NumberStrip
            count={list.length}
            current={safeCursor}
            toneOf={(index) => {
              const st = doc.states[list[index]]
              if (!st?.resolved) return 'open'
              return st.correct === false ? 'bad' : 'ok'
            }}
            markedOf={(index) => Boolean(doc.questions[list[index]]?.question.marked)}
            onJump={goTo}
          />
        </div>
        <QuizAiAskButton
          variant="pill"
          target={{ question: current.question, state: currentState, palaceId: current.palaceId, palaceTitle: controller.palaceTitle(current.palaceId), bankQuestionId: null }}
        />
      </div>
      <RemediationQuestionView
        key={current.question.id}
        item={current}
        parentStem={questionOf(current.parentId)?.stem ?? ''}
        context={contextOf(current)}
        state={currentState}
        onStateChange={(updater) => controller.updateState(current.question.id, updater)}
        position={`${safeCursor + 1} / ${list.length}`}
        fontScalePercent={fontScalePercent}
        interactionRef={interactionRef}
      />
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0 truncate text-xs text-qf-faint">← → 切题 · ↑ 标记 · 数字 / 字母 选答 · 空格 下一题 · Backspace 删除 · Ctrl+Z 重答</span>
        <div className="flex shrink-0 gap-2">
          <button type="button" aria-label="撤销本题作答" title="撤销作答（PC 快捷键 Ctrl+Z）" disabled={!currentState || Object.keys(currentState).length === 0} onClick={resetCurrent} className="flex items-center gap-1 rounded-xl border border-qf-border px-4 py-2 text-sm text-qf-ink-soft disabled:opacity-40"><Undo2 className="size-4" /> 撤销</button>
          <button type="button" disabled={safeCursor <= 0} onClick={goPrev} className="flex items-center gap-1 rounded-xl border border-qf-border px-4 py-2 text-sm text-qf-ink-soft disabled:opacity-40"><ArrowLeft className="size-4" /> 上一题</button>
          <button type="button" disabled={safeCursor >= list.length - 1} onClick={goNext} className="flex items-center gap-1 rounded-xl bg-qf-amber px-5 py-2 text-sm font-semibold text-qf-ink-on-accent disabled:opacity-40">下一题 <ArrowRight className="size-4" /></button>
        </div>
      </div>
    </div>
  ) : null

  if (practiceOverlay) return createPortal(practiceOverlay, document.body)

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-1">
      <NextStepCard controller={controller} onPractice={() => startPracticing()} onBackToMain={onBackToMain} onMasterUnits={master} onImportClipboard={() => void importClipboard()} />
      {controller.batch.total > 1 ? (
        <div className="flex items-center gap-3 px-1" data-testid="remediation-batch-progress">
          <span className="shrink-0 text-xs font-semibold text-qf-ink-soft">分批补漏 · 第 {controller.batch.number} / {controller.batch.total} 批</span>
          <div className="flex min-w-0 flex-1 gap-1" aria-hidden>
            {Array.from({ length: Math.min(controller.batch.total, 12) }, (_, index) => (
              <span key={index} className={cn('h-1.5 flex-1 rounded-full', index + 1 < controller.batch.number ? 'bg-qf-ok/70' : index + 1 === controller.batch.number ? 'bg-qf-amber' : 'bg-qf-glass-hover')} />
            ))}
          </div>
          <span className="shrink-0 text-[11px] tabular-nums text-qf-faint">这批 {batchChains.length} 道{controller.batch.remainingAfter ? ` · 后面 ${controller.batch.remainingAfter} 道` : ''}</span>
        </div>
      ) : null}
      <RemediationSettings doc={doc} aiLabel={controller.aiLabel} onChange={controller.changeSettings} />
      {doc.mode === 'manual' ? (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-qf-border bg-qf-glass px-4 py-3">
          <button type="button" onClick={() => void copyPack()} className="flex items-center gap-1.5 rounded-xl bg-qf-amber px-3 py-2 text-sm font-semibold text-qf-ink-on-accent"><Copy className="size-4" /> {doc.manual_pack?.batch_number === controller.batch.number ? '再复制一次（同一批）' : `复制攻坚包（第 ${controller.batch.number} 批）`}</button>
          <button type="button" onClick={() => void importClipboard()} className="flex items-center gap-1.5 rounded-xl border border-qf-border px-3 py-2 text-sm text-qf-ink"><ClipboardPaste className="size-4" /> 从剪贴板导入并开始</button>
          <button type="button" onClick={() => setPasteOpen((v) => !v)} className="text-xs text-qf-muted hover:text-qf-ink">{pasteOpen ? '收起粘贴框' : '手动粘贴'}</button>
          {pasteOpen ? (
            <div className="w-full space-y-2">
              <textarea value={pasteText} onChange={(event) => setPasteText(event.target.value)} rows={5} placeholder="把外部 AI 的完整回复粘贴到这里" className="w-full rounded-xl border border-qf-border bg-qf-sheet p-3 text-sm text-qf-ink" />
              <button type="button" onClick={() => void importText(pasteText)} className="rounded-xl bg-qf-ok px-3 py-1.5 text-sm font-semibold text-qf-ink-on-accent">导入并开始</button>
            </div>
          ) : null}
        </div>
      ) : null}
      <ChainList title={controller.batch.total > 1 ? `第 ${controller.batch.number} 批要补的` : '要补的错题'} chains={batchChains} questionOf={questionOf} unitTitle={unitTitle} palaceTitle={palaceTitle} batchLabel={batchLabel} onDispose={onDispose} />
      <ChainList title={controller.batch.total > 1 ? '其他批次与已处理' : '已处理'} chains={others} questionOf={questionOf} unitTitle={unitTitle} palaceTitle={palaceTitle} batchLabel={batchLabel} onDispose={onDispose} muted />
      {controller.outOfScope ? (
        <p data-testid="remediation-out-of-scope" className="rounded-xl border border-dashed border-qf-border px-3 py-2 text-[12px] text-qf-muted">
          范围外还有 {controller.outOfScope} 道错题没显示：右侧章节地图勾选的范围之外。勾上它们所在的宫殿，或点「做全部」就能看到；结算本轮时它们照样会带到下一轮。
        </p>
      ) : null}
    </div>
  )
}
