import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { QuizRuntimeState } from '@/modules/quiz/public'
import { inStudyScope, rateQuizFlowUnitApi, studyScope, type QuizFlowSnapshot, type QuizFlowStore } from '@/modules/quiz-flow/public'
import { useSavedQuizAiConfig } from '@/modules/settings/public'
import { upsertAiTask } from '@/shared/ai-tasks/aiTaskCenter'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import { toast } from '@/shared/feedback/toast'
import { playAllStonesCleared, playStoneShatter } from '@/widgets/quiz-flow/shared-stage/pwa-feed/pwaQuizJellyAudio'
import { readAttackPackConfig } from '@/widgets/quiz-wrong-export/attackPackConfig'
import {
  allocateTotalCapAcrossJobs,
  configuredPerQuestionCount,
  configuredTotalCap,
  resolveRemediationCountBudget,
  toRemediationCountLimit,
} from '@/widgets/quiz-wrong-export/remediationCountLimit'
import {
  createRemediationJobsApi,
  getRemediationDocApi,
  listRemediationJobsApi,
  putRemediationDocApi,
  remediationJobActionApi,
  type RemediationJob,
} from './remediationApi'
import { buildJobPrompt, fromLegacyPayload, importGenerated, mainWrongList, withCleanOptionLetters, type ImportResult } from './remediationAdapters'
import { rememberSettings, settingsFromPrefs } from './remediationPrefs'
import {
  allRoots,
  buildChains,
  carryOver,
  chainSummary,
  currentBatch,
  emptyRemediationDoc,
  planImport,
  planInsertions,
  planJobs,
  rearrangeInsertions,
  releaseHeld,
  removeLatestLevel,
  restoreRemoval,
  unitsFullyCleared,
  withSettings,
  type ChainDisposition,
  type ChainView,
  type ImportPlan,
  type LevelRemoval,
  type PlannedJob,
  type RemediationDoc,
} from './remediationModel'

export type ImportMode = 'append' | 'replace'

export interface ImportPreview {
  plan: ImportPlan
  mode: ImportMode
  result: ImportResult
  /** 「替换」时会先去掉的题 */
  removal: LevelRemoval | null
}

const LEVEL_NAME = (level: number) => `R${level}`
const EFFORT_NAME: Record<string, string> = { off: '不思考', low: '浅思考', medium: '中等思考', high: '深思考' }
const DISPOSE_TEXT: Record<ChainDisposition, string> = { deferred: '先跳过', let_go: '不补了', mastered: '记为已掌握', open: '恢复' }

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
  const roundIdRef = useRef(roundId)
  roundIdRef.current = roundId
  const writeQueueRef = useRef<Promise<void>>(Promise.resolve())
  const pendingChangesRef = useRef<Array<(current: RemediationDoc) => RemediationDoc>>([])
  const requested = useRef(new Set<string>())
  const importing = useRef(new Set<string>())
  const cleared = useRef<Set<number> | null>(null)
  const initialRef = useRef<RemediationDoc | null>(null)
  // 补漏记录读完、切换前的错题登记好之前，不自动出题（避免第一次打开就花 AI 额度）。
  const [docReady, setDocReady] = useState(false)
  const ai = useSavedQuizAiConfig(Boolean(roundId))
  const states = useMemo(() => snapshot.progress?.states ?? {}, [snapshot.progress])

  // 串行写回 + 合并同一时刻的多次本地改动：防止边做题边后台导入 AI 题时并发 409 互踩或丢作答。
  const mutate = useCallback((change: (current: RemediationDoc) => RemediationDoc) => {
    const targetRoundId = roundId
    const next = change(docRef.current)
    docRef.current = next
    setDoc(next)
    pendingChangesRef.current.push(change)
    const run = writeQueueRef.current.then(async () => {
      if (!targetRoundId || roundIdRef.current !== targetRoundId) return
      const queuedAtStart = pendingChangesRef.current.length
      if (!queuedAtStart) return
      for (let attempt = 0; attempt < 3; attempt += 1) {
        if (roundIdRef.current !== targetRoundId) return
        const payload = docRef.current
        const coveringCount = pendingChangesRef.current.length
        try {
          const saved = await putRemediationDocApi(targetRoundId, versionRef.current, payload)
          if (roundIdRef.current !== targetRoundId) return
          versionRef.current = saved.version
          pendingChangesRef.current.splice(0, coveringCount)
          return
        } catch (error) {
          if (roundIdRef.current !== targetRoundId) return
          if ((error as { status?: number }).status !== 409) {
            pendingChangesRef.current.splice(0, coveringCount)
            throw error
          }
          const latest = await getRemediationDocApi(targetRoundId)
          if (roundIdRef.current !== targetRoundId) return
          versionRef.current = latest.version
          let merged: RemediationDoc = { ...emptyRemediationDoc(), ...(latest.doc ?? {}) }
          for (const pending of pendingChangesRef.current) {
            merged = pending(merged)
          }
          docRef.current = merged
          setDoc(merged)
        }
      }
      pendingChangesRef.current.splice(0, queuedAtStart)
    })
    writeQueueRef.current = run.catch(() => undefined)
    return run
  }, [roundId])

  // 读补漏记录。新一轮（还没有记录）的补漏设置来自全局补漏偏好；
  // 旧记录第一次打开时，如果偏好是「复制 / 导入」就按偏好改过来（以前新一轮总会变回 AI 自动出题）。
  useEffect(() => {
    pendingChangesRef.current = []
    if (!roundId) return
    let alive = true
    void getRemediationDocApi(roundId).then((response) => {
      if (!alive) return
      versionRef.current = response.version
      if (response.doc?.schema === 2) {
        const loaded = withCleanOptionLetters({ ...emptyRemediationDoc(), ...response.doc })
        requested.current = new Set(loaded.auto_declined ?? [])
        docRef.current = loaded
        setDoc(loaded)
        setDocReady(true)
        if (!loaded.settings_v) {
          const toManual = settingsFromPrefs().mode === 'manual' && loaded.mode === 'ai'
          void mutate((current) => ({ ...current, ...(toManual ? { mode: 'manual' as const } : {}), settings_v: 1 })).catch(() => undefined)
          if (toManual) toast.info('补漏方式按你的设置改为「复制 / 导入」：不再自动出题，也不会再弹模型选择', { duration: 6000 })
        }
        return
      }
      // 第一次用新版：转换旧版补漏记录；当前已有的错题记为「切换前的」，不自动花 AI 额度。
      const base = { ...emptyRemediationDoc(), ...(response.legacy ? fromLegacyPayload(response.legacy) : {}), ...settingsFromPrefs(), settings_v: 1 }
      initialRef.current = base
      docRef.current = base
      setDoc(base)
    }).catch(() => undefined)
    return () => {
      alive = false
    }
  }, [mutate, roundId])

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

  // 改设置的函数在下面定义；自动出题弹窗里的「改用复制 / 导入」要用到它。
  const changeSettingsRef = useRef<(patch: Partial<RemediationDoc>) => void>(() => undefined)
  const warnedUnconfigured = useRef(false)
  /** 自动出题时点了取消：记进补漏记录，刷新页面、换设备也不再为这些错题弹窗。 */
  const rememberDeclined = useCallback((keys: string[]) => {
    if (!keys.length) return
    void mutate((d) => ({ ...d, auto_declined: [...new Set([...(d.auto_declined ?? []), ...keys])] })).catch(() => undefined)
  }, [mutate])

  const generate = useCallback(async (planned: PlannedJob[], reason: 'auto' | 'manual', options?: { forceBlock?: boolean; avoidStems?: readonly string[]; force?: boolean }): Promise<string[]> => {
    // 你亲自点的（出题、重出、重试）不受「这一级已经请求过 / 自动时取消过」的限制；
    // 同一道错题同一级正在出的，服务器会把原来的任务还回来，不会重复出。
    if (options?.force || reason === 'manual') {
      const keys = planned.flatMap((job) => job.sourceIds.map((id) => `${job.level}:${id}`))
      keys.forEach((key) => requested.current.delete(key))
      if (keys.some((key) => docRef.current.auto_declined?.includes(key))) {
        void mutate((d) => ({ ...d, auto_declined: (d.auto_declined ?? []).filter((key) => !keys.includes(key)) })).catch(() => undefined)
      }
    }
    const pickFresh = () => planned.map((job) => ({ ...job, sourceIds: job.sourceIds.filter((id) => !requested.current.has(`${job.level}:${id}`)) }))
      .filter((job) => job.sourceIds.length)
    let fresh = pickFresh()
    if (!fresh.length || !session) return []
    if (!(ai.config ?? await ai.reload())) {
      // 自动触发时只提醒一次，不然每答错一题都弹一条。
      if (reason === 'auto') {
        for (const job of fresh) job.sourceIds.forEach((id) => requested.current.add(`${job.level}:${id}`))
        if (warnedUnconfigured.current) return []
        warnedUnconfigured.current = true
      }
      toast.info('还没配置出题用的 AI 模型', { action: { label: '去配置', onClick: () => window.location.assign('/profile/ai') } })
      return []
    }
    // 模型确认过一次就记住；只有第一次（或记住的模型被删了）才弹窗。
    const count0 = fresh.reduce((sum, job) => sum + job.sourceIds.length, 0)
    const config = await ai.confirm(
      `${LEVEL_NAME(fresh[0].level)} 补漏题（${count0} 道错题）`,
      reason === 'auto' ? { onSwitchToManual: () => changeSettingsRef.current({ mode: 'manual' }) } : undefined,
    )
    if (!config) {
      // 自动触发时取消：这些题记为「已问过」并存进记录，不再一遍遍弹窗；想出时点「让 AI 出 / 重出」。
      if (reason === 'auto') {
        const keys = fresh.flatMap((job) => job.sourceIds.map((id) => `${job.level}:${id}`))
        keys.forEach((key) => requested.current.add(key))
        rememberDeclined(keys)
      }
      return []
    }
    // 等确认期间可能已有别的请求把这些题出了：再筛一遍，免得重复出。
    fresh = pickFresh()
    if (!fresh.length) return []
    // 你点了「让 AI 出」（而且 AI 真能出）：这些错题不再「等你导入」。
    if (reason === 'manual' && docRef.current.held_roots?.length) {
      const release = fresh.flatMap((job) => job.rootIds)
      void mutate((d) => releaseHeld(d, release))
    }
    for (const job of fresh) job.sourceIds.forEach((id) => requested.current.add(`${job.level}:${id}`))
    const packConfig = readAttackPackConfig()
    const explicitTotalCap = configuredTotalCap(packConfig)
    const perSourceMax = configuredPerQuestionCount(packConfig)
    const jobCaps = explicitTotalCap != null && fresh.length > 1
      ? allocateTotalCapAcrossJobs(fresh.map((job) => job.sourceIds.length), explicitTotalCap, perSourceMax)
      : fresh.map(() => explicitTotalCap)
    const dispatchable = fresh
      .map((job, index) => ({ job, cap: jobCaps[index] ?? null }))
      .filter((entry) => entry.cap == null || entry.cap > 0)
    if (!dispatchable.length) return []
    await store.ensureQuestions(dispatchable.flatMap(({ job }) => job.sourceIds.filter((id) => id > 0)))
    const batchNo = docRef.current.batch_mode === 'all' ? null : docRef.current.batch_number
    const allStates: Record<number, QuizRuntimeState> = { ...(states as Record<number, QuizRuntimeState>), ...(docRef.current.states as Record<number, QuizRuntimeState>) }
    const payload = await Promise.all(dispatchable.map(async ({ job, cap }) => {
      const sources = job.sourceIds.map(sourceQuestion).filter((q): q is PalaceQuizQuestion => q != null)
      const budget = resolveRemediationCountBudget(packConfig, {
        sourceCount: job.sourceIds.length,
        totalCapOverride: cap,
      })
      const countLimit = toRemediationCountLimit(budget)
      return {
        level: job.level,
        title: `${LEVEL_NAME(job.level)} · ${palaceTitle(job.palaceId)}${batchNo != null ? ` · 第 ${batchNo} 批` : ''} · ${job.sourceIds.length} 道错题`,
        palace_id: job.palaceId,
        unit_ids: job.unitIds,
        source_question_ids: job.sourceIds,
        count_limit: countLimit.per_source != null || countLimit.total != null ? countLimit : null,
        prompt: await buildJobPrompt(job, sources, allStates, docRef.current, options?.avoidStems, session, cap),
      }
    }))
    try {
      const created = await createRemediationJobsApi(roundId, payload, config.options, config.effort === 'default' ? undefined : config.effort)
      // 服务器发现同一道错题同一级已经在出时，会把原来那个任务还回来：按任务号合并，别重复。
      setJobs((current) => [...current.filter((item) => !created.items.some((c) => c.job_id === item.job_id)), ...created.items])
      if (options?.forceBlock) {
        const ids = created.items.map((item) => item.job_id)
        void mutate((d) => ({ ...d, block_jobs: [...(d.block_jobs ?? []), ...ids] }))
      }
      const count = dispatchable.reduce((sum, { job }) => sum + job.sourceIds.length, 0)
      const where = [...new Set(dispatchable.map(({ job }) => palaceTitle(job.palaceId)))]
      const whereText = where.length <= 2 ? `「${where.join('」「')}」` : `「${where[0]}」等 ${where.length} 座宫殿`
      if ((reason === 'manual' || count > 1) && !options?.avoidStems) toast.info(`已交给 AI：为${whereText}${batchNo != null ? `第 ${batchNo} 批` : ''}的 ${count} 道错题出 ${[...new Set(dispatchable.map(({ job }) => LEVEL_NAME(job.level)))].join(' / ')} 补漏题，生成好会自动出现`)
      return created.items.map((item) => item.job_id)
    } catch (error) {
      for (const job of fresh) job.sourceIds.forEach((id) => requested.current.delete(`${job.level}:${id}`))
      toast.error(error instanceof Error ? error.message : '没能开始出题')
      return []
    }
  }, [ai, mutate, palaceTitle, rememberDeclined, roundId, session, sourceQuestion, states, store])

  // 生成好的任务自动导入：解析、挂链、按设置插入主线或留在补漏区，并回写结果说明。
  useEffect(() => {
    if (!session) return
    for (const job of jobs) {
      // 预习任务（第 0 级）由预习页自己导入。
      if (job.level === 0 || job.status !== 'succeeded' || job.imported_at || !job.raw_text || importing.current.has(job.job_id)) continue
      importing.current.add(job.job_id)
      const main = job.source_question_ids.map(sourceQuestion).filter((q): q is PalaceQuizQuestion => q != null && q.id > 0)
      const frozen = new Set(docRef.current.batch_roots)
      const batchNumber = docRef.current.batch_mode === 'all' ? undefined : docRef.current.batch_number
      const insert = docRef.current.placement === 'insert' && !docRef.current.block_jobs?.includes(job.job_id)
      const upcoming = insert ? options.upcomingMainIds() : []
      /** 按「此刻」的补漏记录解析、挂链、定位置（冲突重试时用最新记录再算一遍，编号不会撞）。 */
      const build = (base: RemediationDoc) => {
        const result = importGenerated(job.raw_text!, {
          session, doc: base, level: job.level, jobId: job.job_id,
          sourceIds: job.source_question_ids, palaceId: job.palace_id, mainQuestions: main,
          countLimit: job.count_limit ?? undefined,
        })
        // 记下这些题属于第几批（分批补漏时），补漏页和做题时都能看出它补的是哪一批、哪座宫殿。
        result.added.forEach((item) => {
          if (batchNumber != null && frozen.has(item.rootId)) item.batchNumber = batchNumber
          if (!item.palaceId) item.palaceId = job.palace_id ?? 0
        })
        // 「答错当场等」：新题直接接在那道错题后面；否则分散穿插进接下来的真题。
        const placed: Record<string, number> = !insert ? {}
          : base.trigger === 'inline'
            ? Object.fromEntries(result.added.filter((item) => item.rootId > 0 && item.level === 1).map((item) => [item.question.id, item.rootId]))
            : planInsertions(result.added.map((item) => item.question.id), upcoming, job.level)
        return { result, placed }
      }
      const { result, placed } = build(docRef.current)
      const anchors = [...new Set(Object.values(placed))]
      const order = new Map(session.progress.question_ids.map((id, index) => [id, index + 1]))
      const where = `「${palaceTitle(job.palace_id ?? 0)}」${batchNumber != null ? `第 ${batchNumber} 批 ` : ''}`
      const dropped = [
        result.rejected ? `${result.rejected} 题来源不符` : '',
        result.duplicates ? `${result.duplicates} 题与已有题重复` : '',
        result.trimmed ? `${result.trimmed} 题超出数量限制` : '',
      ].filter(Boolean).join('、')
      const note = !result.added.length
        ? `${where}${LEVEL_NAME(job.level)}：AI 没给出可用的题${result.errors[0] ? `：${result.errors[0]}` : dropped ? `（${dropped}）` : ''}`
        : insert && anchors.length
          ? `${where}${result.added.length} 道 ${LEVEL_NAME(job.level)} 题已穿插进真题：第 ${anchors.slice(0, 4).map((id) => order.get(id)).join('、')}${anchors.length > 4 ? ' 等' : ''} 题之后`
          : `${where}${result.added.length} 道 ${LEVEL_NAME(job.level)} 题已放进补漏区`
      // 两台设备可能同时看到「出好了还没导入」：记录里已经有这个任务的题就不再放一遍（否则每道题出现两次）。
      const alreadyIn = (d: RemediationDoc) => Object.values(d.questions).some((item) => item.jobId === job.job_id)
      const wasIn = alreadyIn(docRef.current)
      void mutate((current) => {
        if (alreadyIn(current)) return current
        const fresh = current === docRef.current ? { result, placed } : build(current)
        return {
          ...current,
          questions: { ...current.questions, ...Object.fromEntries(fresh.result.added.map((item) => [item.question.id, item])) },
          insertions: { ...current.insertions, ...fresh.placed },
        }
      }).then(() => remediationJobActionApi(job.job_id, 'imported', { count: result.added.length, note: dropped ? `${note}（另有 ${dropped}，已过滤）` : note }))
        .then((updated) => setJobs((current) => current.map((item) => (item.job_id === updated.job_id ? updated : item))))
        .catch(() => importing.current.delete(job.job_id))
      if (wasIn) continue
      if (result.added.length) {
        const toastText = result.trimmed ? `${note}（AI 多出 ${result.trimmed} 题，已按限制截断）` : note
        toast.success(toastText, { action: insert ? undefined : { label: '去做', onClick: options.onOpen } })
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
    // 「重来」后等你自己导入的错题也不自动出。
    const preexisting = new Set(doc.preexisting_roots)
    const held = new Set(doc.held_roots ?? [])
    const planned = planJobs(batchChains.filter((chain) => !held.has(chain.rootId) && !(chain.status === 'needs_generation' && preexisting.has(chain.rootId))), statuses)
    if (!planned.length) return
    const timer = window.setTimeout(() => void generate(planned, 'auto'), 1800)
    return () => window.clearTimeout(timer)
  }, [batchChains, doc.continuation, doc.held_roots, doc.mode, doc.preexisting_roots, doc.trigger, docReady, flowDone, generate, roundId])

  // 分批模式第一次进来：自动开始第 1 批（不需要额外点「开始」）。
  useEffect(() => {
    // 当前这批里一道都没有（第一次分批、或那批的错题都移出了范围）才自动开批；编号接着往下数。
    if (doc.batch_mode === 'all' || batch.chains.length || !batch.canAdvance) return
    void mutate((current) => ({ ...current, batch_roots: batch.nextRoots, batch_number: batch.nextNumber }))
  }, [batch.canAdvance, batch.chains.length, batch.nextNumber, batch.nextRoots, doc.batch_mode, mutate])

  const advanceBatch = useCallback(() => {
    if (!batch.canAdvance) return
    void mutate((current) => ({ ...current, batch_roots: batch.nextRoots, batch_number: batch.nextNumber }))
    toast.info(`开始第 ${batch.nextNumber} 批：${batch.nextRoots.length} 道错题`)
  }, [batch.canAdvance, batch.nextNumber, batch.nextRoots, mutate])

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
  const changeSettings = useCallback((input: Partial<RemediationDoc>) => {
    const patch = { ...input }
    // 「答错当场等它出」要把新题接在错题后面，只能配「穿插进真题」；改成「集中在补漏页」就回到后台出。
    if (patch.trigger === 'inline' && (patch.placement ?? docRef.current.placement) !== 'insert') patch.placement = 'insert'
    if (patch.placement === 'block' && (patch.trigger ?? docRef.current.trigger) === 'inline') patch.trigger = 'background'
    rememberSettings(patch)
    const switchingToAi = patch.mode === 'ai' && docRef.current.mode !== 'ai'
    // 只数真没有补漏题的错题：已经用外部 AI 补过、正在做或等下一级的不算（它们的进度原样保留）。
    const backlog = switchingToAi
      ? batchChains.filter((chain) => chain.status === 'needs_generation').length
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
      if (backlog) toast.info(`已切到 AI 自动出题：还没有补漏题的 ${backlog} 道错题会自动补出，已经补过的接着原来的进度`)
    }
  }, [batchChains, mutate, options, scope])
  changeSettingsRef.current = changeSettings

  /**
   * 换出题方式。复制 / 导入：立刻生效，不再自动出题、不再弹模型选择。
   * AI 自动出题：还没确认过模型就先弹一次选模型（点取消就不切），之后自动出题直接用它。
   */
  const switchMode = useCallback(async (mode: RemediationDoc['mode']) => {
    if (mode === docRef.current.mode) return true
    if (mode === 'manual') {
      changeSettings({ mode: 'manual' })
      toast.info('已改为「复制 / 导入」：不会再自动出题，也不会弹模型选择')
      return true
    }
    if (!(ai.config ?? await ai.reload())) {
      toast.info('还没配置出题用的 AI 模型', { action: { label: '去配置', onClick: () => window.location.assign('/profile/ai') } })
      return false
    }
    const config = await ai.confirm('之后答错时自动出的补漏题')
    if (!config) return false
    changeSettings({ mode: 'ai' })
    return true
  }, [ai, changeSettings])

  /** 换 AI 出题用的模型 / 思考程度（只是记住，不出题）。 */
  const changeModel = useCallback(async () => {
    const config = await ai.confirm('之后的补漏 / 预习题', { ask: true })
    if (config) toast.success(`之后用 ${config.label} 出题`)
  }, [ai])

  const updateState = useCallback((id: number, updater: (state: QuizRuntimeState) => QuizRuntimeState) => {
    void mutate((current) => ({ ...current, states: { ...current.states, [id]: updater(current.states[id] ?? {}) } }))
  }, [mutate])

  /** 处理错题（先跳过 / 不补了 / 会了 / 恢复），都能在 8 秒内撤销。 */
  const dispose = useCallback((rootIds: number[], disposition: ChainDisposition, opts?: { quiet?: boolean; note?: string }) => {
    if (!rootIds.length) return
    const before = Object.fromEntries(rootIds.map((id) => [id, docRef.current.chains[id]]))
    void mutate((current) => ({
      ...current,
      chains: { ...current.chains, ...Object.fromEntries(rootIds.map((id) => [id, { disposition, at: new Date().toISOString() }])) },
    }))
    if (opts?.quiet) return
    toast.success(`${rootIds.length} 道错题已${DISPOSE_TEXT[disposition]}${opts?.note ? `，${opts.note}` : ''}`, {
      duration: 8000,
      action: {
        label: '撤销',
        onClick: () => void mutate((current) => {
          const chainsNext = { ...current.chains }
          for (const id of rootIds) {
            if (before[id]) chainsNext[id] = before[id]
            else delete chainsNext[id]
          }
          return { ...current, chains: chainsNext }
        }),
      },
    })
  }, [mutate])

  /**
   * 重来：去掉这些错题最新一级的补漏题（含作答），然后
   * - then = 'ai'：马上让 AI 换个角度重出这一级；
   * - then = 'import'：登记为「等你导入」，AI 不自动出，等你从外部 AI 导入。
   * 8 秒内可撤销（已经交给 AI 的任务会一并取消）。
   */
  const redo = useCallback(async (rootIds: number[], then: 'ai' | 'import') => {
    const removal = removeLatestLevel(docRef.current, allChains, rootIds, then === 'import')
    const touched = Object.keys(removal.levels).map(Number)
    if (!touched.length) return removal
    await mutate((current) => {
      const fresh = buildChains(current, roots, jobs)
      return removeLatestLevel(current, fresh, touched, then === 'import').doc
    })
    let jobIds: string[] = []
    if (then === 'ai') {
      const after = buildChains(removal.doc, roots.filter((r) => touched.includes(r.id)), [])
      jobIds = await generate(planJobs(after, ['needs_generation', 'needs_next', 'failed']), 'manual', { avoidStems: removal.stems, force: true })
    }
    const removedCount = Object.keys(removal.removed.questions).length
    toast.success(`已去掉 ${touched.length} 道错题的 ${removedCount} 道补漏题${then === 'ai' ? (jobIds.length ? '，AI 正在换个角度重出' : '') : '，等你导入新题'}`, {
      duration: 8000,
      action: {
        label: '撤销',
        onClick: () => {
          jobIds.forEach((id) => void remediationJobActionApi(id, 'cancel').catch(() => undefined))
          void mutate((current) => restoreRemoval(current, removal)).then(() => refreshJobs())
        },
      },
    })
    return removal
  }, [allChains, generate, jobs, mutate, refreshJobs, roots])

  /** 导入前先看看：读到几道题、哪些来源对不上；「替换」会先去掉哪些题。不改任何数据。 */
  const previewImport = useCallback((raw: string, rootIds: number[], mode: ImportMode): ImportPreview | null => {
    if (!session) return null
    const plan = planImport(docRef.current, allChains, roots, jobs, rootIds)
    const replace = mode === 'replace' && plan.replaceable.length > 0
    const removal = replace ? removeLatestLevel(docRef.current, allChains, plan.replaceable.map((c) => c.rootId), false) : null
    const base = removal?.doc ?? docRef.current
    const level = Math.min(...plan.chains.map((chain) => chain.nextLevel), 9)
    const result = importGenerated(raw, {
      session,
      doc: base,
      level: Number.isFinite(level) && level <= 5 ? level : 1,
      jobId: null,
      sourceIds: plan.sourceIds,
      palaceId: plan.chains[0]?.palaceId ?? null,
      mainQuestions: plan.sourceIds.map(sourceQuestion).filter((q): q is PalaceQuizQuestion => q != null && q.id > 0),
      reservedIds: Object.keys(docRef.current.questions).map(Number),
    })
    return { plan, mode: replace ? 'replace' : 'append', result, removal }
  }, [allChains, jobs, roots, session, sourceQuestion])

  /** 确认导入：替换时先去掉旧题；导入的错题重新打开（不再「先跳过 / 不补了」）、不再等你导入。可撤销。 */
  const commitImport = useCallback(async (preview: ImportPreview, keep: (id: number) => boolean = () => true) => {
    const added = preview.result.added.filter((item) => keep(item.question.id))
    if (!added.length) return []
    const frozen = new Set(docRef.current.batch_roots)
    const batchNumber = docRef.current.batch_mode === 'all' ? undefined : docRef.current.batch_number
    added.forEach((item) => {
      if (batchNumber != null && frozen.has(item.rootId)) item.batchNumber = batchNumber
    })
    const roots = [...new Set(added.map((item) => item.rootId))]
    const replacedRoots = preview.removal ? Object.keys(preview.removal.levels).map(Number) : []
    const beforeChains = Object.fromEntries(roots.map((id) => [id, docRef.current.chains[id]]))
    await mutate((current) => {
      let next = current
      if (preview.removal) {
        const fresh = buildChains(current, allRoots(current, mainWrong), jobs)
        next = removeLatestLevel(current, fresh, replacedRoots, false).doc
      }
      const chainsNext = { ...next.chains }
      roots.forEach((id) => delete chainsNext[id])
      return releaseHeld({
        ...next,
        chains: chainsNext,
        manual_pack: null,
        questions: { ...next.questions, ...Object.fromEntries(added.map((item) => [item.question.id, item])) },
      }, [...roots, ...replacedRoots])
    })
    const ids = added.map((item) => item.question.id)
    toast.success(`导入 ${added.length} 道补漏题${preview.removal ? `，替换掉 ${Object.keys(preview.removal.removed.questions).length} 道旧题` : ''}`, {
      duration: 8000,
      action: {
        label: '撤销',
        onClick: () => void mutate((current) => {
          const questions = { ...current.questions }
          const statesNext = { ...current.states }
          ids.forEach((id) => {
            delete questions[id]
            delete statesNext[id]
          })
          const chainsNext = { ...current.chains }
          roots.forEach((id) => {
            if (beforeChains[id]) chainsNext[id] = beforeChains[id]
          })
          const restored = { ...current, questions, states: statesNext, chains: chainsNext }
          return preview.removal ? restoreRemoval(restored, preview.removal) : restored
        }),
      },
    })
    return added
  }, [jobs, mainWrong, mutate])

  /** 给这些错题复制出题提示词（攻坚包），去外部 AI 用。 */
  const copyPrompt = useCallback(async (rootIds: number[], avoidStems: readonly string[] = []) => {
    const plan = planImport(docRef.current, allChains, roots, jobs, rootIds)
    if (!plan.jobs.length) {
      toast.info('这些错题现在不需要出题')
      return false
    }
    await store.ensureQuestions(plan.sourceIds.filter((id) => id > 0))
    const allStates = { ...(states as Record<number, QuizRuntimeState>), ...(docRef.current.states as Record<number, QuizRuntimeState>) }
    const packConfig = readAttackPackConfig()
    const explicitTotalCap = configuredTotalCap(packConfig)
    const perSourceMax = configuredPerQuestionCount(packConfig)
    const jobCaps = explicitTotalCap != null && plan.jobs.length > 1
      ? allocateTotalCapAcrossJobs(plan.jobs.map((job) => job.sourceIds.length), explicitTotalCap, perSourceMax)
      : plan.jobs.map(() => explicitTotalCap)
    const activeJobsToCopy = plan.jobs
      .map((job, index) => ({ job, cap: jobCaps[index] ?? null }))
      .filter((entry) => entry.cap == null || entry.cap > 0)
    const texts = await Promise.all(activeJobsToCopy.map(({ job, cap }) => buildJobPrompt(
      job,
      job.sourceIds.map(sourceQuestion).filter((q): q is PalaceQuizQuestion => q != null),
      allStates,
      docRef.current,
      avoidStems,
      session,
      cap,
    )))
    try {
      if (!navigator.clipboard?.writeText) throw new Error('当前环境不支持写入剪贴板')
      await navigator.clipboard.writeText(texts.join('\n\n---\n\n'))
    } catch (error) {
      // 手机主屏 PWA 偶尔会拒绝写剪贴板：说清楚，别让弹窗卡住。
      toast.error(`没复制上：${error instanceof Error ? error.message : '剪贴板不可用'}`)
      return false
    }
    void mutate((d) => ({ ...d, manual_pack: { batch_number: batch.number, root_ids: plan.chains.map((c) => c.rootId), copied_at: new Date().toISOString() } }))
    return true
  }, [allChains, batch.number, jobs, mutate, roots, session, sourceQuestion, states, store])

  return {
    doc, mutate, changeSettings, jobs, chains, allChains, roots, outOfScope, scope, palaceTitle, batch, batchChains, summary, overall, activeJobs,
    generate, updateState, dispose, advanceBatch, carryForNextRound, docReady, redo, previewImport, commitImport, copyPrompt,
    aiLabel: ai.config?.label ?? null, refreshJobs, switchMode, changeModel,
    /** 自动出题会用的模型（确认过的）；没有时第一次出题会弹窗选 */
    aiModelText: ai.remembered?.route ? `${ai.remembered.route.model} · ${EFFORT_NAME[ai.remembered.effort] ?? ''}` : null,
  }
}

export type RemediationController = ReturnType<typeof useRemediationController>
