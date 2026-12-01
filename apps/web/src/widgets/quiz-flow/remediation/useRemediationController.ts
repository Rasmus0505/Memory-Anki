import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { QuizRuntimeState } from '@/modules/quiz/public'
import { inStudyScope, rateQuizFlowUnitApi, studyScope, type QuizFlowSnapshot, type QuizFlowStore } from '@/modules/quiz-flow/public'
import { useSavedQuizAiConfig } from '@/modules/settings/public'
import { upsertAiTask } from '@/shared/ai-tasks/aiTaskCenter'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import { toast } from '@/shared/feedback/toast'
import { playAllStonesCleared, playStoneShatter } from '@/widgets/freestyle-scope-quiz/pwa-feed/pwaQuizJellyAudio'
import {
  createRemediationJobsApi,
  getRemediationDocApi,
  listRemediationJobsApi,
  putRemediationDocApi,
  remediationJobActionApi,
  type RemediationJob,
} from './remediationApi'
import { buildJobPrompt, fromLegacyPayload, importGenerated, mainWrongList } from './remediationAdapters'
import {
  allRoots,
  buildChains,
  carryOver,
  chainSummary,
  currentBatch,
  emptyRemediationDoc,
  planInsertions,
  planJobs,
  rearrangeInsertions,
  unitsFullyCleared,
  withSettings,
  type ChainDisposition,
  type ChainView,
  type PlannedJob,
  type RemediationDoc,
} from './remediationModel'

const LEVEL_NAME = (level: number) => `R${level}`

function jobTaskTitle(job: RemediationJob) {
  return job.title || `${LEVEL_NAME(job.level)} 补漏出题`
}

function syncTask(job: RemediationJob, handlers: { retry: () => void; cancel: () => void; open: () => void }) {
  const status = job.status === 'succeeded' && !job.imported_at ? 'running' : job.status
  upsertAiTask({
    id: job.job_id,
    title: jobTaskTitle(job),
    detail: job.status === 'queued' ? '排队中，前面的任务完成后开始' : job.status === 'running' ? 'AI 正在出题，关掉页面也会继续' : job.status === 'succeeded' && !job.imported_at ? '题目已生成，正在放进刷题流' : undefined,
    status,
    startedAt: Date.parse(job.created_at) || Date.now(),
    outcome: job.imported_note ?? undefined,
    error: job.status === 'failed' ? job.error ?? '生成失败' : undefined,
    retry: handlers.retry,
    cancel: handlers.cancel,
    open: handlers.open,
  })
}

export function useRemediationController(store: QuizFlowStore, snapshot: QuizFlowSnapshot, options: { onOpen: () => void; upcomingMainIds: () => number[]; currentMainId?: () => number | null }) {
  const session = snapshot.session
  const roundId = session?.round.round_id ?? ''
  const [doc, setDoc] = useState<RemediationDoc>(emptyRemediationDoc)
  const [jobs, setJobs] = useState<RemediationJob[]>([])
  const versionRef = useRef(0)
  const docRef = useRef(doc)
  docRef.current = doc
  const requested = useRef(new Set<string>())
  const importing = useRef(new Set<string>())
  const cleared = useRef<Set<number> | null>(null)
  const initialRef = useRef<RemediationDoc | null>(null)
  // 补漏记录读完、切换前的错题登记好之前，不自动出题（避免第一次打开就花 AI 额度）。
  const [docReady, setDocReady] = useState(false)
  const ai = useSavedQuizAiConfig(Boolean(roundId))
  const states = useMemo(() => snapshot.progress?.states ?? {}, [snapshot.progress])

  useEffect(() => {
    if (!roundId) return
    let alive = true
    void getRemediationDocApi(roundId).then((response) => {
      if (!alive) return
      versionRef.current = response.version
      if (response.doc?.schema === 2) {
        setDoc({ ...emptyRemediationDoc(), ...response.doc })
        setDocReady(true)
        return
      }
      // 第一次用新版：转换旧版补漏记录；当前已有的错题记为「切换前的」，不自动花 AI 额度。
      const base = { ...emptyRemediationDoc(), ...(response.legacy ? fromLegacyPayload(response.legacy) : {}) }
      initialRef.current = base
      setDoc(base)
    }).catch(() => undefined)
    return () => {
      alive = false
    }
  }, [roundId])

  const mutate = useCallback(async (change: (current: RemediationDoc) => RemediationDoc) => {
    const next = change(docRef.current)
    docRef.current = next
    setDoc(next)
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const saved = await putRemediationDocApi(roundId, versionRef.current, docRef.current)
        versionRef.current = saved.version
        return
      } catch (error) {
        if ((error as { status?: number }).status !== 409) throw error
        const latest = await getRemediationDocApi(roundId)
        versionRef.current = latest.version
        const merged = change({ ...emptyRemediationDoc(), ...(latest.doc ?? {}) })
        docRef.current = merged
        setDoc(merged)
      }
    }
  }, [roundId])

  const refreshJobs = useCallback(async () => {
    if (!roundId) return
    const response = await listRemediationJobsApi(roundId)
    setJobs(response.items)
  }, [roundId])

  const mainWrong = useMemo(() => (session ? mainWrongList({ ...session, progress: snapshot.progress ?? session.progress }, states) : []), [session, snapshot.progress, states])
  const roots = useMemo(() => allRoots(doc, mainWrong), [doc, mainWrong])
  const allChains = useMemo(() => buildChains(doc, roots, jobs), [doc, jobs, roots])
  // 右侧章节地图勾选的范围：补漏只看范围里的错题（出题、分批、计数都按它），结算时范围外的照样带走。
  const batchKeys = session?.settings.flow.batch_unit_ids
  const scope = useMemo(() => (session ? studyScope(session, batchKeys ?? []) : null), [batchKeys, session])
  const chains = useMemo(() => (scope && !scope.all
    ? allChains.filter((chain) => inStudyScope(scope, { id: chain.rootId, unitId: chain.unitId, palaceId: chain.palaceId }))
    : allChains), [allChains, scope])
  const outOfScope = allChains.length - chains.length
  const batch = useMemo(() => currentBatch(doc, chains), [chains, doc])
  const batchChains = batch.chains
  const summary = useMemo(() => chainSummary(batchChains), [batchChains])
  const overall = useMemo(() => chainSummary(chains), [chains])
  // 新文档第一次落盘：把此刻已有的错题登记为「切换前的」。
  useEffect(() => {
    const initial = initialRef.current
    if (!initial || !roundId || !snapshot.progress) return
    initialRef.current = null
    const pre = roots.map((root) => root.id)
    void mutate((current) => ({ ...current, preexisting_roots: pre })).finally(() => setDocReady(true))
  }, [mutate, roots, roundId, snapshot.progress])

  const activeJobs = jobs.filter((job) => job.level > 0).filter((job) => job.status === 'queued' || job.status === 'running' || (job.status === 'succeeded' && !job.imported_at))

  // 有任务在跑时每 2.5 秒看一眼，平时 20 秒。
  useEffect(() => {
    if (!roundId) return
    void refreshJobs()
    const timer = window.setInterval(() => void refreshJobs().catch(() => undefined), activeJobs.length ? 2500 : 20000)
    return () => window.clearInterval(timer)
  }, [activeJobs.length, refreshJobs, roundId])

  const palaceTitles = useMemo(() => {
    const titles = new Map<number, string>()
    session?.map.subjects.forEach((s) => s.chapters.forEach((c) => c.palaces.forEach((p) => titles.set(p.palace_id, p.title))))
    return titles
  }, [session])
  const palaceTitle = useCallback((palaceId: number) => palaceTitles.get(palaceId) ?? '宫殿', [palaceTitles])

  const sourceQuestion = useCallback((id: number): PalaceQuizQuestion | undefined => (
    id < 0 ? docRef.current.questions[id]?.question : store.getSnapshot().questions.get(id)
  ), [store])

  const generate = useCallback(async (planned: PlannedJob[], reason: 'auto' | 'manual') => {
    const fresh = planned.map((job) => ({ ...job, sourceIds: job.sourceIds.filter((id) => !requested.current.has(`${job.level}:${id}`)) }))
      .filter((job) => job.sourceIds.length)
    if (!fresh.length || !session) return
    const config = ai.config ?? await ai.reload()
    if (!config) {
      toast.info('还没配置出题用的 AI 模型', { action: { label: '去配置', onClick: () => window.location.assign('/profile/ai') } })
      return
    }
    for (const job of fresh) job.sourceIds.forEach((id) => requested.current.add(`${job.level}:${id}`))
    await store.ensureQuestions(fresh.flatMap((job) => job.sourceIds.filter((id) => id > 0)))
    const batchNo = docRef.current.batch_mode === 'all' ? null : docRef.current.batch_number
    const allStates: Record<number, QuizRuntimeState> = { ...(states as Record<number, QuizRuntimeState>), ...(docRef.current.states as Record<number, QuizRuntimeState>) }
    const payload = await Promise.all(fresh.map(async (job) => {
      const sources = job.sourceIds.map(sourceQuestion).filter((q): q is PalaceQuizQuestion => q != null)
      return {
        level: job.level,
        title: `${LEVEL_NAME(job.level)} · ${palaceTitle(job.palaceId)}${batchNo != null ? ` · 第 ${batchNo} 批` : ''} · ${job.sourceIds.length} 道错题`,
        palace_id: job.palaceId,
        unit_ids: job.unitIds,
        source_question_ids: job.sourceIds,
        prompt: await buildJobPrompt(job, sources, allStates, docRef.current),
      }
    }))
    try {
      const created = await createRemediationJobsApi(roundId, payload, config.options, config.effort === 'default' ? undefined : config.effort)
      setJobs((current) => [...current, ...created.items])
      const count = fresh.reduce((sum, job) => sum + job.sourceIds.length, 0)
      const where = [...new Set(fresh.map((job) => palaceTitle(job.palaceId)))]
      const whereText = where.length <= 2 ? `「${where.join('」「')}」` : `「${where[0]}」等 ${where.length} 座宫殿`
      if (reason === 'manual' || count > 1) toast.info(`已交给 AI：为${whereText}${batchNo != null ? `第 ${batchNo} 批` : ''}的 ${count} 道错题出 ${LEVEL_NAME(fresh[0].level)} 补漏题，生成好会自动出现`)
    } catch (error) {
      for (const job of fresh) job.sourceIds.forEach((id) => requested.current.delete(`${job.level}:${id}`))
      toast.error(error instanceof Error ? error.message : '没能开始出题')
    }
  }, [ai, palaceTitle, roundId, session, sourceQuestion, states, store])

  // 生成好的任务自动导入：解析、挂链、按设置插入主线或留在补漏区，并回写结果说明。
  useEffect(() => {
    if (!session) return
    for (const job of jobs) {
      // 预习任务（第 0 级）由预习页自己导入。
      if (job.level === 0 || job.status !== 'succeeded' || job.imported_at || !job.raw_text || importing.current.has(job.job_id)) continue
      importing.current.add(job.job_id)
      const main = job.source_question_ids.map(sourceQuestion).filter((q): q is PalaceQuizQuestion => q != null && q.id > 0)
      const result = importGenerated(job.raw_text, {
        session, doc: docRef.current, level: job.level, jobId: job.job_id,
        sourceIds: job.source_question_ids, palaceId: job.palace_id, mainQuestions: main,
      })
      // 记下这些题属于第几批（分批补漏时），补漏页和做题时都能看出它补的是哪一批、哪座宫殿。
      const frozen = new Set(docRef.current.batch_roots)
      const batchNumber = docRef.current.batch_mode === 'all' ? undefined : docRef.current.batch_number
      result.added.forEach((item) => {
        if (batchNumber != null && frozen.has(item.rootId)) item.batchNumber = batchNumber
        if (!item.palaceId) item.palaceId = job.palace_id ?? 0
      })
      const insert = docRef.current.placement === 'insert'
      // 「答错当场等」：新题直接接在那道错题后面；否则分散穿插进接下来的真题。
      const placed = !insert ? {}
        : docRef.current.trigger === 'inline'
          ? Object.fromEntries(result.added.filter((item) => item.rootId > 0 && item.level === 1).map((item) => [item.question.id, item.rootId]))
          : planInsertions(result.added.map((item) => item.question.id), options.upcomingMainIds(), job.level)
      const anchors = [...new Set(Object.values(placed))]
      const order = new Map(session.progress.question_ids.map((id, index) => [id, index + 1]))
      const where = `「${palaceTitle(job.palace_id ?? 0)}」${batchNumber != null ? `第 ${batchNumber} 批 ` : ''}`
      const note = !result.added.length
        ? `${where}${LEVEL_NAME(job.level)}：AI 没给出可用的题${result.errors[0] ? `：${result.errors[0]}` : ''}`
        : insert && anchors.length
          ? `${where}${result.added.length} 道 ${LEVEL_NAME(job.level)} 题已穿插进真题：第 ${anchors.slice(0, 4).map((id) => order.get(id)).join('、')}${anchors.length > 4 ? ' 等' : ''} 题之后`
          : `${where}${result.added.length} 道 ${LEVEL_NAME(job.level)} 题已放进补漏区`
      void mutate((current) => ({
        ...current,
        questions: { ...current.questions, ...Object.fromEntries(result.added.map((item) => [item.question.id, item])) },
        insertions: { ...current.insertions, ...placed },
      })).then(() => remediationJobActionApi(job.job_id, 'imported', { count: result.added.length, note: result.rejected ? `${note}（另有 ${result.rejected} 题来源不符，已拒收）` : note }))
        .then((updated) => setJobs((current) => current.map((item) => (item.job_id === updated.job_id ? updated : item))))
        .catch(() => importing.current.delete(job.job_id))
      if (result.added.length) {
        toast.success(note, { action: insert ? undefined : { label: '去做', onClick: options.onOpen } })
      } else {
        toast.error(note)
      }
    }
  }, [jobs, mutate, options, palaceTitle, session, sourceQuestion])

  // 任务状态同步到 AI 任务中心。
  useEffect(() => {
    for (const job of jobs) {
      syncTask(job, {
        retry: () => void remediationJobActionApi(job.job_id, 'retry').then(() => refreshJobs()),
        cancel: () => void remediationJobActionApi(job.job_id, 'cancel').then(() => refreshJobs()),
        open: options.onOpen,
      })
    }
  }, [jobs, options.onOpen, refreshJobs])

  // 自动出题：按设置在答错后 / 真题做完后 / 每级还有错时触发。
  // 「真题做完再出」看的是当前范围里的真题。
  const flowDone = useMemo(() => {
    const progress = snapshot.progress
    if (!progress || !progress.question_ids.length) return false
    const ids = scope?.questionIds ? progress.question_ids.filter((id) => scope.questionIds?.has(id)) : progress.question_ids
    return ids.length > 0 && ids.every((id) => progress.states[id]?.resolved)
  }, [scope, snapshot.progress])
  useEffect(() => {
    if (doc.mode !== 'ai' || !roundId || !docReady) return
    const statuses = [] as ChainView['status'][]
    if (doc.trigger !== 'after_main' || flowDone) statuses.push('needs_generation')
    if (doc.continuation === 'auto') statuses.push('needs_next')
    if (!statuses.length) return
    // 只为当前这一批出题；后面的批次等你开始时再出。切换前就错的题不自动出。
    const preexisting = new Set(doc.preexisting_roots)
    const planned = planJobs(batchChains.filter((chain) => !(chain.status === 'needs_generation' && preexisting.has(chain.rootId))), statuses)
    if (!planned.length) return
    const timer = window.setTimeout(() => void generate(planned, 'auto'), 1800)
    return () => window.clearTimeout(timer)
  }, [batchChains, doc.continuation, doc.mode, doc.preexisting_roots, doc.trigger, docReady, flowDone, generate, roundId])

  // 分批模式第一次进来：自动开始第 1 批（不需要额外点「开始」）。
  useEffect(() => {
    if (doc.batch_mode === 'all' || doc.batch_roots.length || !batch.canAdvance) return
    void mutate((current) => ({ ...current, batch_roots: batch.nextRoots, batch_number: 1 }))
  }, [batch.canAdvance, batch.nextRoots, doc.batch_mode, doc.batch_roots.length, mutate])

  const advanceBatch = useCallback(() => {
    if (!batch.canAdvance) return
    void mutate((current) => ({ ...current, batch_roots: batch.nextRoots, batch_number: current.batch_number + 1 }))
    toast.info(`开始第 ${doc.batch_number + 1} 批：${batch.nextRoots.length} 道错题`)
  }, [batch.canAdvance, batch.nextRoots, doc.batch_number, mutate])

  /** 结算本轮时要带到下一轮的补漏（没处理完的错题）。 */
  const carryForNextRound = useCallback(() => carryOver(docRef.current, allChains, roots), [allChains, roots])

  // 链被击碎：提示；一个单元的错题全部击碎 → 记为记得并写入排期（开了自动入排期时）。
  useEffect(() => {
    // 补漏记录读完之前不算：否则刷新页面时，早就击碎的链会被当成「刚击碎」再响一遍。
    if (!docReady) return
    const now = new Set(allChains.filter((chain) => chain.status === 'cleared').map((chain) => chain.rootId))
    if (cleared.current == null) {
      cleared.current = now
      return
    }
    for (const root of now) {
      if (cleared.current.has(root)) continue
      const chain = allChains.find((item) => item.rootId === root)
      const tier = chain?.levels.at(-1)?.level ?? 1
      playStoneShatter(tier)
      toast.success(`${LEVEL_NAME(tier)} 击碎：这道错题的补漏全部做对了`)
    }
    // 整批错题全部击碎时，再来一声结算音（与刷题流错题清空一致）。
    if (now.size > 0 && allChains.length > 0 && allChains.every((chain) => chain.status === 'cleared')) playAllStonesCleared()
    cleared.current = now
    const passed = unitsFullyCleared(allChains).filter((unit) => !doc.passed_unit_ids.includes(unit) && !unit.startsWith('palace:'))
    if (!passed.length) return
    void mutate((current) => ({ ...current, passed_unit_ids: [...new Set([...current.passed_unit_ids, ...passed])] }))
    if (session?.settings.flow.auto_schedule) {
      for (const unitId of passed) {
        const title = session.map.units.find((unit) => unit.unit_id === unitId)?.title ?? '单元'
        void rateQuizFlowUnitApi(roundId, unitId, 3).then((result) => {
          toast.success(`「${title}」错题全部补上，记为记得${result.change?.due_date ? `，下次 ${result.change.due_date.slice(5)}` : ''}`)
        })
      }
    }
  }, [allChains, doc.passed_unit_ids, docReady, mutate, roundId, session])

  /**
   * 改补漏方式。从「外部 AI」切到「AI 自动出题」时，之前手动模式下还没出题的错题也一并交给 AI：
   * 清掉「切换前就错」的登记和攻坚包记录，自动出题会立刻接上（仍按当前范围、当前这一批）。
   */
  const changeSettings = useCallback((patch: Partial<RemediationDoc>) => {
    const switchingToAi = patch.mode === 'ai' && docRef.current.mode !== 'ai'
    const backlog = switchingToAi
      ? batchChains.filter((chain) => chain.status === 'needs_generation' || chain.status === 'needs_next').length
      : 0
    // 「新题放哪」立即作用到已经出好的题：收回补漏页 / 重新穿插进真题，来回切都能还原。
    const placementChanged = patch.placement != null && patch.placement !== docRef.current.placement
    if (placementChanged) {
      const upcoming = options.upcomingMainIds()
      const currentId = options.currentMainId?.() ?? null
      const inScope = scope && !scope.all
        ? (item: { rootId: number; unitId: string; palaceId: number }) => inStudyScope(scope, { id: item.rootId, unitId: item.unitId, palaceId: item.palaceId })
        : undefined
      const preview = rearrangeInsertions(docRef.current, patch.placement!, upcoming, currentId, docRef.current.batch_number, inScope)
      void mutate((current) => {
        const result = rearrangeInsertions(current, patch.placement!, upcoming, currentId, current.batch_number, inScope)
        return { ...withSettings(current, patch), insertions: result.insertions }
      })
      if (patch.placement === 'block') {
        toast.info(preview.moved ? `已把 ${preview.moved} 道还没做的补漏题从真题里收回补漏页` : '之后出的补漏题都放在补漏页')
      } else if (preview.moved || preview.unplaced) {
        toast.info([
          preview.moved ? `已把 ${preview.moved} 道还没做的补漏题穿插回接下来的真题` : '',
          preview.unplaced ? `${preview.unplaced} 道后面没有真题可插，留在补漏页` : '',
        ].filter(Boolean).join('；'))
      } else {
        toast.info('之后出的补漏题会穿插进真题')
      }
    } else {
      void mutate((current) => withSettings(current, patch))
    }
    if (switchingToAi) {
      setDocReady(true)
      if (backlog) toast.info(`已切到 AI 自动出题：之前没出题的 ${backlog} 道错题也会自动补出`)
    }
  }, [batchChains, mutate, options, scope])

  const updateState = useCallback((id: number, updater: (state: QuizRuntimeState) => QuizRuntimeState) => {
    void mutate((current) => ({ ...current, states: { ...current.states, [id]: updater(current.states[id] ?? {}) } }))
  }, [mutate])

  const dispose = useCallback((rootIds: number[], disposition: ChainDisposition) => {
    void mutate((current) => ({
      ...current,
      chains: { ...current.chains, ...Object.fromEntries(rootIds.map((id) => [id, { disposition, at: new Date().toISOString() }])) },
    }))
  }, [mutate])

  return {
    doc, mutate, changeSettings, jobs, chains, allChains, outOfScope, scope, palaceTitle, batch, batchChains, summary, overall, activeJobs,
    generate, updateState, dispose, advanceBatch, carryForNextRound,
    aiLabel: ai.config?.label ?? null, refreshJobs,
  }
}

export type RemediationController = ReturnType<typeof useRemediationController>
