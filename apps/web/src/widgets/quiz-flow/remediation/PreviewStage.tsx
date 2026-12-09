import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, LoaderCircle, Sparkles } from 'lucide-react'
import { soundMark, soundTurn,
  getQuizChoiceShortcutOptionCount,
  isQuizChoiceAttemptClosed,
  isQuizChoiceShortcutActive,
  useQuizAnswerMode,
  useQuizAnsweringShortcuts,
} from '@/modules/quiz/public'
import { inStudyScope, type QuizFlowSession } from '@/modules/quiz-flow/public'
import { useSavedQuizAiConfig } from '@/modules/settings/public'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import { toast } from '@/shared/feedback/toast'
import { cn } from '@/shared/lib/utils'
import { EMPTY_PREVIEW_SESSION } from '@/widgets/quiz-flow/shared-stage/remediation/previewModel'
import { StagePractice } from '../StagePractice'
import { buildPreviewPackJobs } from '@/widgets/quiz-flow/shared-stage/remediation/previewPrompts'
import { parseExternalAiRemediationJson } from '@/widgets/quiz-flow/shared-stage/remediation/remediationJsonParser'
import type { UnitLiveSnapshot } from '@/widgets/quiz-flow/shared-stage/remediation/unitStatusModel'
import { bindingData, learnerLocationOf, unitCards } from './remediationAdapters'
import { createRemediationJobsApi, remediationJobActionApi } from './remediationApi'
import { appendNewQuestionIds, resolvePinnedCursor } from './practiceQueueOrder'
import type { RemediationController } from './useRemediationController'

interface PreviewTarget {
  unit_id: string
  palace_id: number
  title: string
  question_ids: number[]
  answered: number
  /** 没有单元的整座宫殿 */
  whole: boolean
}

/**
 * 预习：做真题前，先让 AI 按这几个单元的知识点出一组基础题过一遍。
 * 出题走同一个后台任务（第 0 级），出好自动出现；做完给一张小结，一键进入真题。
 */
export function PreviewStage({
  controller,
  session,
  onEnterMain,
  shortcutsDisabled = false,
  fontScalePercent = 100,
  variant = 'desktop',
}: {
  controller: RemediationController
  session: QuizFlowSession
  onEnterMain: () => void
  shortcutsDisabled?: boolean
  fontScalePercent?: number
  variant?: 'phone' | 'desktop'
}) {
  const { doc, jobs } = controller
  const ai = useSavedQuizAiConfig(true)
  const [cursor, setCursor] = useState(0)
  const [sessionOrder, setSessionOrder] = useState<number[]>([])
  const [activeQuestionId, setActiveQuestionId] = useState<number | null>(null)
  const [showingSummary, setShowingSummary] = useState(false)
  // 做题时铺满窗口；点「预习列表」退回总览（再点「继续做预习题」回到原来的题）。
  const [overview, setOverview] = useState(false)
  const [keyboardOption, setKeyboardOption] = useState(0)
  const interactionRef = useRef<HTMLDivElement | null>(null)
  const answerMode = useQuizAnswerMode()
  const importing = useRef(new Set<string>())
  // 只看右侧章节地图勾选的范围（没勾 = 全部）：可选单元、已出的预习题都按它过滤。
  const scope = controller.scope
  const inScope = useCallback((unitId: string, palaceId: number) => !scope || inStudyScope(scope, { unitId, palaceId }), [scope])
  // 可预习的对象：带题的单元；没有单元的「整座宫殿」也算一个（按整张导图出题）。
  const unitsWithQuestions = useMemo<PreviewTarget[]>(() => {
    const targets: PreviewTarget[] = session.map.units
      .filter((unit) => unit.question_ids.length && inScope(unit.unit_id, unit.palace_id))
      .map((unit) => ({ unit_id: unit.unit_id, palace_id: unit.palace_id, title: unit.title, question_ids: unit.question_ids, answered: unit.answered, whole: false }))
    for (const subject of session.map.subjects) {
      for (const chapter of subject.chapters) {
        for (const palace of chapter.palaces) {
          if (palace.units.length || !palace.question_ids.length) continue
          const unitId = `palace:${palace.palace_id}`
          if (!inScope(unitId, palace.palace_id)) continue
          targets.push({ unit_id: unitId, palace_id: palace.palace_id, title: palace.title, question_ids: palace.question_ids, answered: palace.answered, whole: true })
        }
      }
    }
    return targets
  }, [inScope, session.map.subjects, session.map.units])
  const defaultSelection = useCallback(() => {
    const fresh = unitsWithQuestions.filter((u) => u.answered === 0)
    // 勾了范围就默认预习范围里全部没做过的单元；没勾范围时只取前 6 个，免得一次出太多。
    return new Set((scope?.all === false ? fresh : fresh.slice(0, 6)).map((u) => u.unit_id))
  }, [scope?.all, unitsWithQuestions])
  const [selected, setSelected] = useState<Set<string>>(defaultSelection)
  const scopeLabel = scope?.label ?? '全部题目'
  const lastScope = useRef(scopeLabel)
  const resumed = useRef(false)
  useEffect(() => {
    if (lastScope.current === scopeLabel) return
    lastScope.current = scopeLabel
    resumed.current = false
    setSelected(defaultSelection())
    setSessionOrder([])
    setActiveQuestionId(null)
    setShowingSummary(false)
    setCursor(0)
  }, [defaultSelection, scopeLabel])
  const palaceGroups = useMemo(() => {
    const groups: { palaceId: number; title: string; units: typeof unitsWithQuestions }[] = []
    for (const subject of session.map.subjects) {
      for (const chapter of subject.chapters) {
        for (const palace of chapter.palaces) {
          const units = unitsWithQuestions.filter((unit) => unit.palace_id === palace.palace_id)
          if (units.length) groups.push({ palaceId: palace.palace_id, title: palace.title, units })
        }
      }
    }
    const placed = new Set(groups.flatMap((group) => group.units.map((unit) => unit.unit_id)))
    const rest = unitsWithQuestions.filter((unit) => !placed.has(unit.unit_id))
    if (rest.length) groups.push({ palaceId: 0, title: '其他', units: rest })
    return groups
  }, [session.map.subjects, unitsWithQuestions])
  const toggleUnits = (ids: string[], on: boolean) => setSelected((current) => {
    const next = new Set(current)
    ids.forEach((id) => (on ? next.add(id) : next.delete(id)))
    return next
  })
  const allPreview = useMemo(() => Object.values(doc.preview.questions), [doc.preview.questions])
  const scopedIds = useMemo(
    () => allPreview.filter((item) => inScope(item.unitId, item.palaceId)).map((item) => item.question.id),
    [allPreview, inScope],
  )
  // 冻结预习队列顺序：后台新出的预习题只追加到队尾，删题撤销也能回到原位。
  const mergedOrder = useMemo(() => appendNewQuestionIds(sessionOrder, scopedIds), [scopedIds, sessionOrder])
  useEffect(() => {
    if (mergedOrder.appended.length > 0) setSessionOrder(mergedOrder.order)
  }, [mergedOrder.appended.length, mergedOrder.order])
  const items = useMemo(
    () => mergedOrder.order
      .map((id) => doc.preview.questions[id])
      .filter((item): item is NonNullable<typeof item> => item != null && inScope(item.unitId, item.palaceId)),
    [doc.preview.questions, inScope, mergedOrder.order],
  )
  const itemIds = useMemo(() => items.map((item) => item.question.id), [items])
  const hiddenPreview = allPreview.length - items.length
  const previewJobs = jobs.filter((job) => job.level === 0)
  const running = previewJobs.filter((job) => job.status === 'queued' || job.status === 'running' || (job.status === 'succeeded' && !job.imported_at))
  const failed = previewJobs.filter((job) => job.status === 'failed')
  const answered = items.filter((item) => doc.preview.states[item.question.id]?.resolved)
  const wrong = answered.filter((item) => doc.preview.states[item.question.id]?.correct === false)
  const done = items.length > 0 && answered.length === items.length
  const safeCursor = resolvePinnedCursor(itemIds, activeQuestionId, cursor)
  const current = items[safeCursor]
  const summaryVisible = done && showingSummary

  // 重新进预习时直接停在第一道没做的题上。
  useEffect(() => {
    if (resumed.current || !items.length) return
    resumed.current = true
    const open = items.findIndex((item) => !doc.preview.states[item.question.id]?.resolved)
    const startIndex = open >= 0 ? open : 0
    setCursor(startIndex)
    setActiveQuestionId(items[startIndex]?.question.id ?? null)
  }, [doc.preview.states, items])

  // 看小结期间后台又来了新预习题：自然跳到第一道新题继续做。
  useEffect(() => {
    if (!showingSummary || done) return
    const open = items.findIndex((item) => !doc.preview.states[item.question.id]?.resolved)
    setShowingSummary(false)
    if (open >= 0) {
      setCursor(open)
      setActiveQuestionId(items[open]?.question.id ?? null)
    }
  }, [doc.preview.states, done, items, showingSummary])
  const currentState = current ? doc.preview.states[current.question.id] : undefined

  const [direction, setDirection] = useState<1 | -1 | 0>(0)
  const goTo = useCallback((index: number) => {
    if (!items.length) return
    setKeyboardOption(0)
    setShowingSummary(false)
    const target = Math.max(0, Math.min(index, items.length - 1))
    if (target !== safeCursor) soundTurn('preview', target > safeCursor ? 'next' : 'prev')
    setDirection(target > safeCursor ? 1 : target < safeCursor ? -1 : 0)
    setCursor(target)
    setActiveQuestionId(items[target]?.question.id ?? null)
  }, [items, safeCursor])
  /** 最后一题再往后：都做完就看小结；还有没做的就跳过去。 */
  const finishPreview = useCallback(() => {
    if (done) {
      setShowingSummary(true)
      return
    }
    const open = items.findIndex((item) => !doc.preview.states[item.question.id]?.resolved)
    if (open >= 0) {
      toast.info(`还有 ${items.length - answered.length} 道没做，先跳到第 ${open + 1} 道`)
      goTo(open)
    }
  }, [answered.length, doc.preview.states, done, goTo, items])

  // ↑ 标记：写进预习文档里这道题，题号条上显示角标。
  const toggleMark = useCallback(() => {
    if (!current) return
    const id = current.question.id
    const marked = !current.question.marked
    soundMark('preview', marked)
    void controller.mutate((d) => {
      const item = d.preview.questions[id]
      if (!item) return d
      return { ...d, preview: { ...d.preview, questions: { ...d.preview.questions, [id]: { ...item, question: { ...item.question, marked } } } } }
    })
    toast.info(marked ? '已标记这道预习题（↑ 取消）' : '已取消标记')
  }, [controller, current])

  // 撤销本题作答：PC 的 Ctrl+Z 与手机/按钮共用。
  const resetCurrent = useCallback(() => {
    if (!current) return
    void controller.mutate((d) => ({ ...d, preview: { ...d.preview, states: { ...d.preview.states, [current.question.id]: {} } } }))
  }, [controller, current])

  // Backspace 删除本题：先移走并带「撤销」，与补漏、真题一致；撤销放回原位。
  const deleteCurrent = useCallback(() => {
    if (!current) return
    const id = current.question.id
    const removed = doc.preview.questions[id]
    const removedState = doc.preview.states[id]
    if (!removed) return
    const nextFallbackId = itemIds[safeCursor + 1] ?? itemIds[safeCursor - 1] ?? null
    setActiveQuestionId(nextFallbackId)
    setCursor(Math.min(safeCursor, Math.max(0, itemIds.length - 2)))
    void controller.mutate((d) => {
      const questions = { ...d.preview.questions }
      delete questions[id]
      const states = { ...d.preview.states }
      delete states[id]
      return { ...d, preview: { ...d.preview, questions, states } }
    })
    toast.success('已删除这道预习题', {
      duration: 8000,
      action: {
        label: '撤销',
        onClick: () => {
          setActiveQuestionId(id)
          void controller.mutate((d) => ({
            ...d,
            preview: {
              ...d.preview,
              questions: { ...d.preview.questions, [id]: removed },
              states: removedState ? { ...d.preview.states, [id]: removedState } : d.preview.states,
            },
          }))
        },
      },
    })
  }, [controller, current, doc.preview.questions, doc.preview.states, itemIds, safeCursor])

  useQuizAnsweringShortcuts({
    enabled: !shortcutsDisabled && !summaryVisible && current != null,
    questionCount: items.length,
    optionCount: getQuizChoiceShortcutOptionCount(current?.question ?? null),
    choiceShortcutsActive: current != null && isQuizChoiceShortcutActive(current.question.question_type, answerMode.mode),
    attemptClosed: isQuizChoiceAttemptClosed(currentState ?? {}),
    answerRevealed: Boolean(currentState?.resolved),
    hasNextQuestion: safeCursor < items.length - 1,
    keyboardOptionIndex: keyboardOption,
    setKeyboardOptionIndex: setKeyboardOption,
    interactionRootRef: interactionRef,
    onPreviousQuestion: () => goTo(safeCursor - 1),
    onNextQuestion: () => (safeCursor >= items.length - 1 ? finishPreview() : goTo(safeCursor + 1)),
    onSelectOption: () => undefined,
    onToggleMark: toggleMark,
    onDeleteQuestion: deleteCurrent,
    onResetAnswer: resetCurrent,
  })

  // 生成好的预习任务自动导入。
  useEffect(() => {
    for (const job of previewJobs) {
      if (job.status !== 'succeeded' || job.imported_at || !job.raw_text || importing.current.has(job.job_id)) continue
      importing.current.add(job.job_id)
      // 编号从现有最小编号往下数：原来按「已有几道」算，删过题之后新题会撞上老题的编号把它覆盖掉。
      const parse = (d: typeof doc) => {
        const taken = [...Object.keys(d.preview.questions), ...Object.keys(d.questions)].map(Number).filter(Number.isFinite)
        let next = Math.min(-1, ...taken) - 1
        const parsed = parseExternalAiRemediationJson(job.raw_text!, {
          roundNumber: 0,
          promptStrategy: 'adaptive_tiered',
          cards: unitCards(session),
          bindingData: bindingData(session),
          mainQuestions: [],
          fallbackPalaceId: job.palace_id,
          isPreview: true,
          nextTempId: () => next--,
        })
        const added = parsed.items.map((item) => ({ question: item as PalaceQuizQuestion, unitId: item.remediationMeta.unitId, palaceId: item.remediationMeta.palaceId || job.palace_id || 0, jobId: job.job_id }))
        return { parsed, added }
      }
      const { parsed, added } = parse(doc)
      // 另一台设备已经导入过这个任务：不再放一遍。
      const alreadyIn = (d: typeof doc) => Object.values(d.preview.questions).some((item) => item.jobId === job.job_id)
      const wasIn = alreadyIn(doc)
      void controller.mutate((d) => {
        if (alreadyIn(d)) return d
        const fresh = parse(d).added
        return { ...d, preview: { ...d.preview, questions: { ...d.preview.questions, ...Object.fromEntries(fresh.map((a) => [a.question.id, a])) } } }
      })
        .then(() => remediationJobActionApi(job.job_id, 'imported', { count: added.length, note: added.length ? `${added.length} 道预习题已就绪` : 'AI 没给出可用的预习题' }))
        .then(() => controller.refreshJobs())
      if (wasIn) continue
      if (added.length) toast.success(`${added.length} 道预习题已就绪`)
      else toast.error(parsed.errors[0]?.message ?? 'AI 没给出可用的预习题')
    }
  }, [controller, doc, previewJobs, session])

  const generate = async () => {
    if (!(ai.config ?? await ai.reload())) {
      toast.info('还没配置出题用的 AI 模型', { action: { label: '去配置', onClick: () => window.location.assign('/profile/ai') } })
      return
    }
    const config = await ai.confirm(`预习题（已选 ${selected.size} 项）`)
    if (!config) return
    const titles = new Map<number, string>()
    session.map.subjects.forEach((s) => s.chapters.forEach((c) => c.palaces.forEach((p) => titles.set(p.palace_id, p.title))))
    const chosen = unitsWithQuestions.filter((unit) => selected.has(unit.unit_id))
    const snapshots = chosen.map((unit) => ({ unitId: unit.unit_id, palaceId: unit.palace_id, title: unit.title, palaceTitle: titles.get(unit.palace_id) ?? '' }) as unknown as UnitLiveSnapshot)
    const { jobs: planned } = await buildPreviewPackJobs({ selectedUnits: snapshots, cards: unitCards(session), bindingData: bindingData(session), previewSession: EMPTY_PREVIEW_SESSION, locationOf: (palaceId) => learnerLocationOf(session, palaceId) })
    if (!planned.length) return
    await createRemediationJobsApi(session.round.round_id, planned.map((job) => ({
      level: 0,
      title: `预习 · ${titles.get(job.palaceId) ?? '宫殿'} · ${job.unitIds?.length ?? 0} 个单元`,
      palace_id: job.palaceId,
      unit_ids: [...(job.unitIds ?? [])],
      source_question_ids: [],
      prompt: job.prompt,
    })), config.options, config.effort === 'default' ? undefined : config.effort)
    await controller.refreshJobs()
    toast.info(`已交给 AI 出预习题（${chosen.length} 项），出好会出现在这里`)
  }

  if (!items.length || (!done && !current) || overview) {
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
        {items.length && !done ? (
          <button type="button" onClick={() => setOverview(false)} className="flex items-center gap-1.5 self-start rounded-xl bg-qf-amber px-4 py-2 text-sm font-semibold text-qf-ink-on-accent">
            <ArrowRight className="size-4" /> 继续做预习题（第 {safeCursor + 1} / {items.length} 题）
          </button>
        ) : null}
        <section className="rounded-2xl border border-qf-sky/40 bg-qf-sky/[0.07] px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-[15px] font-semibold">{running.length ? 'AI 正在出预习题' : failed.length ? '预习题没出成功' : '先预习，再做真题'}</p>
            <span data-testid="preview-scope" className={cn('rounded-full px-2 py-0.5 text-[11px]', scope?.all === false ? 'bg-qf-amber/15 text-qf-amber' : 'bg-qf-glass text-qf-muted')}>
              范围：{scopeLabel}
            </span>
          </div>
          <p className="mt-0.5 text-[12.5px] text-qf-muted">
            {running.length ? '不用等，可以先去做真题；出好会出现在这里。关掉页面也不会中断。'
              : failed.length ? (failed[0].error ?? '可能是网络或模型配置问题。')
                : '让 AI 按选中单元的知识点出一组基础题，做完再进真题会更顺。不影响复习排期。'}
            {hiddenPreview ? ` 范围外还有 ${hiddenPreview} 道预习题没显示。` : ''}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {running.length ? <LoaderCircle className="size-5 animate-spin text-qf-sky" /> : (
              <button type="button" disabled={!selected.size} onClick={() => void generate()} className="flex items-center gap-1.5 rounded-xl bg-qf-amber px-4 py-2 text-sm font-semibold text-qf-ink-on-accent disabled:opacity-40">
                <Sparkles className="size-4" /> {failed.length ? '重新出题' : `出预习题（已选 ${selected.size} 项）`}
              </button>
            )}
            <button type="button" onClick={onEnterMain} className="rounded-xl px-3 py-2 text-sm text-qf-muted hover:bg-qf-glass-hover">直接做真题</button>
          </div>
        </section>
        {!running.length ? (
          <section className="space-y-2">
            <div className="flex items-baseline gap-2 px-1">
              <h3 className="text-xs font-semibold text-qf-ink-soft">预习哪些内容</h3>
              <span className="text-[11px] text-qf-faint">默认是还没做过题的 · 已选 {selected.size} 个</span>
            </div>
            {!palaceGroups.length ? (
              <p className="rounded-xl border border-dashed border-qf-border px-3 py-3 text-[12.5px] text-qf-muted">勾选的范围里没有带题的单元。在右侧章节地图换个范围试试。</p>
            ) : null}
            {palaceGroups.map((group) => {
              const ids = group.units.map((unit) => unit.unit_id)
              const hits = ids.filter((id) => selected.has(id)).length
              const whole = group.units.length === 1 && group.units[0].whole ? group.units[0] : null
              if (whole) {
                return (
                  <label key={group.palaceId} className="flex items-center gap-2 rounded-2xl border border-qf-border bg-qf-glass px-3 py-2 hover:bg-qf-glass-hover">
                    <input type="checkbox" checked={selected.has(whole.unit_id)} onChange={(e) => toggleUnits([whole.unit_id], e.target.checked)} aria-label={`选择 ${group.title}`} />
                    <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold text-qf-ink">{group.title}</span>
                    <span className="shrink-0 rounded-full bg-qf-glass-hover px-1.5 text-[10.5px] text-qf-muted">整座宫殿</span>
                    <span className="text-[11px] tabular-nums text-qf-faint">{whole.answered ? `已做 ${whole.answered}/${whole.question_ids.length}` : `${whole.question_ids.length} 题未做`}</span>
                  </label>
                )
              }
              return (
                <div key={group.palaceId} className="overflow-hidden rounded-2xl border border-qf-border bg-qf-glass">
                  <label className="flex items-center gap-2 border-b border-qf-border/70 px-3 py-1.5">
                    <input
                      type="checkbox"
                      checked={hits === ids.length}
                      ref={(node) => { if (node) node.indeterminate = hits > 0 && hits < ids.length }}
                      onChange={(e) => toggleUnits(ids, e.target.checked)}
                      aria-label={`全选 ${group.title}`}
                    />
                    <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold text-qf-ink">{group.title}</span>
                    <span className="text-[11px] tabular-nums text-qf-faint">{hits}/{ids.length} 单元</span>
                  </label>
                  {group.units.map((unit) => (
                    <label key={unit.unit_id} className="flex items-center gap-2 px-3 py-1.5 pl-7 hover:bg-qf-glass-hover">
                      <input type="checkbox" checked={selected.has(unit.unit_id)} onChange={(e) => toggleUnits([unit.unit_id], e.target.checked)} />
                      <span className="min-w-0 flex-1 truncate text-[13px]">{unit.title}</span>
                      <span className="text-[11px] tabular-nums text-qf-faint">{unit.answered ? `已做 ${unit.answered}/${unit.question_ids.length}` : `${unit.question_ids.length} 题未做`}</span>
                    </label>
                  ))}
                </div>
              )
            })}
          </section>
        ) : null}
      </div>
    )
  }

  if (summaryVisible) {
    return (
      <section className="rounded-2xl border border-qf-ok/40 bg-qf-ok/[0.07] px-5 py-4">
        <p className="text-base font-semibold">预习小结</p>
        <p className="mt-1 text-sm text-qf-muted">{items.length} 题 · 错 {wrong.length} 题 · 覆盖 {new Set(items.map((i) => i.unitId)).size} 个单元</p>
        <div className="mt-3 flex gap-2">
          <button type="button" onClick={onEnterMain} className="rounded-xl bg-qf-amber px-4 py-2 text-sm font-semibold text-qf-ink-on-accent">进入真题</button>
          <button type="button" onClick={() => goTo(0)} className="rounded-xl px-3 py-2 text-sm text-qf-muted hover:bg-qf-glass-hover">回看</button>
        </div>
      </section>
    )
  }

  const context = [palaceGroups.find((group) => group.palaceId === current.palaceId)?.title, session.map.units.find((u) => u.unit_id === current.unitId)?.title].filter(Boolean).join(' · ')
  // 做题时和真题、补漏同一套界面：手机上下滑题卡，电脑题卡 + 底栏。
  return (
    <StagePractice
      variant={variant}
      flavor="preview"
      question={current.question}
      state={currentState}
      questionAt={(index) => items[index]?.question}
      stateAt={(index) => (items[index] ? doc.preview.states[items[index].question.id] : undefined)}
      count={items.length}
      cursor={safeCursor}
      direction={direction}
      backLabel="预习列表"
      backTitle="回到预习列表（再点「继续做预习题」回到这道题）"
      onBack={() => setOverview(true)}
      progressText={`${safeCursor + 1} / ${items.length}`}
      context={context}
      aiPalace={{ id: current.palaceId, title: controller.palaceTitle(current.palaceId) }}
      comboScopeKey="quiz-flow-preview"
      badge={<span className="shrink-0 rounded-full bg-qf-sky/20 px-2 py-0.5 font-semibold text-qf-sky">预习</span>}
      finish={{ label: done ? '看小结' : '还有没做的', onClick: finishPreview }}
      fontScalePercent={fontScalePercent}
      interactionRef={interactionRef}
      editing={false}
      onEdit={undefined}
      onCancelEdit={() => undefined}
      onSaveEdit={() => undefined}
      onStateChange={(updater) => void controller.mutate((d) => ({ ...d, preview: { ...d.preview, states: { ...d.preview.states, [current.question.id]: updater(d.preview.states[current.question.id] ?? {}) } } }))}
      onJump={goTo}
      onPrev={() => goTo(safeCursor - 1)}
      onNext={() => (safeCursor >= items.length - 1 ? finishPreview() : goTo(safeCursor + 1))}
      onToggleMark={toggleMark}
      onDelete={deleteCurrent}
      onReset={resetCurrent}
    />
  )
}
