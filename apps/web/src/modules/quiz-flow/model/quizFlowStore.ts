import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import { getPalaceQuizQuestionsByIdsApi } from '@/modules/quiz/public'
import {
  getQuizFlowSessionApi,
  postQuizFlowEventsApi,
  putQuizFlowSettingsApi,
  startNextQuizFlowRoundApi,
} from '../api/quizFlowApi'
import { applyQuizFlowEvents } from './roundReducer'
import { newEventId, readOutbox, writeOutbox } from './outbox'
import type { EngineCoachNote, EngineGoal, EngineMoment } from '@/modules/learning-engine/public'
import type {
  QuizFlowEvent,
  QuizFlowEventsResponse,
  QuizFlowProgress,
  QuizFlowSession,
  QuizFlowSettings,
  QuizFlowUnitRatingChange,
  QuizPoolSettings,
} from './types'

export type SyncState = 'idle' | 'sending' | 'offline' | 'error'

export interface QuizFlowSnapshot {
  status: 'loading' | 'ready' | 'error'
  error: string | null
  session: QuizFlowSession | null
  /** 服务器进度 + 还没送达的事件 = 你现在看到的进度。 */
  progress: QuizFlowProgress | null
  pendingCount: number
  sync: SyncState
  questions: ReadonlyMap<number, PalaceQuizQuestion>
  /** 本次打开以来每道题最近一次作答的“答后瞬间” */
  moments: ReadonlyMap<number, EngineMoment>
  /** 最新的今日达标进度（答题后由服务器带回；没有就用会话里的） */
  engineGoal: EngineGoal | null
  /** 最近一次教练提醒；界面显示过一次就不再理会。 */
  coachNote: EngineCoachNote | null
  version: number
}

type Listener = () => void
type RatingListener = (changes: QuizFlowUnitRatingChange[]) => void

const RETRY_DELAYS = [800, 2000, 5000, 10000, 30000]
const CHUNK = 40
const DEVICE = typeof navigator !== 'undefined' && /Mobi|Android|iPhone/i.test(navigator.userAgent) ? 'phone' : 'desktop'

export class QuizFlowStore {
  private snapshot: QuizFlowSnapshot = {
    status: 'loading',
    error: null,
    session: null,
    progress: null,
    pendingCount: 0,
    sync: 'idle',
    questions: new Map(),
    moments: new Map(),
    engineGoal: null,
    coachNote: null,
    version: 0,
  }
  private serverProgress: QuizFlowProgress | null = null
  /** serverProgress 对应的服务器事件序号：晚到的旧快照（序号更小）不许盖掉新的。 */
  private serverSeq = -1
  private pending: QuizFlowEvent[] = []
  private listeners = new Set<Listener>()
  private ratingListeners = new Set<RatingListener>()
  private inflight: Promise<void> | null = null
  private flushTimer: ReturnType<typeof setTimeout> | null = null
  private retryIndex = 0
  private loadingIds = new Set<number>()

  private readonly workspace: string

  constructor(workspace = 'primary') {
    this.workspace = workspace
  }

  subscribe = (listener: Listener) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  getSnapshot = () => this.snapshot

  onUnitRatings(listener: RatingListener) {
    this.ratingListeners.add(listener)
    return () => this.ratingListeners.delete(listener)
  }

  private emit(patch: Partial<QuizFlowSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch, version: this.snapshot.version + 1 }
    for (const listener of this.listeners) listener()
  }

  private recompute(extra: Partial<QuizFlowSnapshot> = {}) {
    const progress = this.serverProgress ? applyQuizFlowEvents(this.serverProgress, this.pending) : null
    this.emit({ progress, pendingCount: this.pending.length, ...extra })
  }

  private roundId() {
    return this.snapshot.session?.round.round_id ?? ''
  }

  private adoptSession(session: QuizFlowSession) {
    const questions = new Map(this.snapshot.questions)
    for (const question of session.questions) questions.set(question.id, question)
    const sameRound = session.round.round_id === this.roundId()
    if (!sameRound) {
      this.pending = readOutbox(session.round.round_id)
      this.serverSeq = -1
    }
    // 打开/刷新的请求和上传作答的请求可能交错：先发出的会话读取晚回来时，
    // 里面的进度比刚上传完的旧，不能用它（否则刚跳过的宫殿、刚清掉的作答会闪回来）。
    if (!sameRound || session.last_seq >= this.serverSeq || !this.serverProgress) {
      this.serverProgress = session.progress
      this.serverSeq = session.last_seq
    }
    this.snapshot = { ...this.snapshot, session, questions, engineGoal: session.engine?.goal ?? this.snapshot.engineGoal }
    this.recompute({ status: 'ready', error: null })
    if (this.pending.length) this.scheduleFlush(0)
  }

  async load() {
    try {
      this.adoptSession(await getQuizFlowSessionApi(this.workspace))
    } catch (error) {
      this.emit({ status: 'error', error: error instanceof Error ? error.message : '刷题流打开失败' })
    }
  }

  /** 先把没送达的作答送完，再重读会话（地图上的已做/错题数跟着更新）。 */
  async refresh() {
    await this.flush()
    await this.load()
  }

  dispatch(event: Omit<QuizFlowEvent, 'event_id'>, options: { immediate?: boolean } = {}) {
    const roundId = this.roundId()
    if (!roundId || !this.serverProgress) return
    // 连续翻题只留最后一次「翻到第几题」，事件流不被翻页刷屏。
    const base = event.kind === 'moved' && this.pending.at(-1)?.kind === 'moved' ? this.pending.slice(0, -1) : this.pending
    this.pending = [...base, { ...event, event_id: newEventId() }]
    writeOutbox(roundId, this.pending)
    const stale = event.kind === 'cleared' ? this.snapshot.moments.size > 0
      : event.kind === 'answer_undone' && event.question_id != null && this.snapshot.moments.has(event.question_id)
    if (stale) {
      const moments = new Map(this.snapshot.moments)
      if (event.kind === 'cleared') moments.clear()
      else moments.delete(event.question_id as number)
      this.recompute({ moments })
      this.scheduleFlush(options.immediate ? 0 : 400)
      return
    }
    this.recompute()
    this.scheduleFlush(options.immediate ? 0 : 400)
  }

  private scheduleFlush(delay: number) {
    if (this.flushTimer) clearTimeout(this.flushTimer)
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null
      void this.flush()
    }, delay)
  }

  async flush(): Promise<void> {
    if (this.inflight) return this.inflight
    const roundId = this.roundId()
    const batch = this.pending.slice(0, 100)
    if (!roundId || !batch.length) return
    this.inflight = (async () => {
      this.emit({ sync: 'sending' })
      try {
        const response = await postQuizFlowEventsApi(roundId, batch, DEVICE)
        if (roundId !== this.roundId()) return
        const sent = new Set(batch.map((event) => event.event_id))
        this.pending = this.pending.filter((event) => !sent.has(event.event_id))
        writeOutbox(roundId, this.pending)
        if (response.last_seq >= this.serverSeq) {
          this.serverProgress = response.progress
          this.serverSeq = response.last_seq
        }
        this.retryIndex = 0
        this.recompute({ sync: 'idle', ...this.engineUpdates(batch, response) })
        if (response.unit_ratings.length) {
          for (const listener of this.ratingListeners) listener(response.unit_ratings)
        }
      } catch (error) {
        const status = (error as { status?: number }).status
        if (status === 409) {
          await this.load()
          return
        }
        if (status === 400) {
          // 服务器拒收（极少见，如题目已被删除后的旧事件）：丢掉这一批，免得卡死后面的事件。
          const sent = new Set(batch.map((event) => event.event_id))
          this.pending = this.pending.filter((event) => !sent.has(event.event_id))
          writeOutbox(roundId, this.pending)
          this.recompute({ sync: 'error', error: error instanceof Error ? error.message : '同步失败' })
          return
        }
        const delay = RETRY_DELAYS[Math.min(this.retryIndex, RETRY_DELAYS.length - 1)]
        this.retryIndex += 1
        this.emit({ sync: typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'error' })
        this.scheduleFlush(delay)
      }
    })()
    try {
      await this.inflight
    } finally {
      this.inflight = null
    }
    if (this.pending.length && this.snapshot.sync === 'idle') this.scheduleFlush(0)
  }

  private engineUpdates(batch: QuizFlowEvent[], response: QuizFlowEventsResponse): Partial<QuizFlowSnapshot> {
    const patch: Partial<QuizFlowSnapshot> = {}
    const found = response.moments ?? {}
    const hits = batch.filter((event) => event.question_id != null && found[event.event_id])
    if (hits.length) {
      const moments = new Map(this.snapshot.moments)
      for (const event of hits) moments.set(event.question_id as number, found[event.event_id])
      patch.moments = moments
    }
    if (response.engine_goal) patch.engineGoal = response.engine_goal
    if (response.coach) patch.coachNote = response.coach
    return patch
  }

  async ensureQuestions(ids: readonly number[]) {
    const missing = ids.filter((id) => !this.snapshot.questions.has(id) && !this.loadingIds.has(id))
    if (!missing.length) return
    for (const id of missing) this.loadingIds.add(id)
    try {
      for (let start = 0; start < missing.length; start += CHUNK) {
        const chunk = missing.slice(start, start + CHUNK)
        const response = await getPalaceQuizQuestionsByIdsApi(chunk)
        const questions = new Map(this.snapshot.questions)
        for (const question of response.items) questions.set(question.id, question)
        this.emit({ questions })
      }
    } finally {
      for (const id of missing) this.loadingIds.delete(id)
    }
  }

  putQuestion(question: PalaceQuizQuestion) {
    const questions = new Map(this.snapshot.questions)
    questions.set(question.id, { ...questions.get(question.id), ...question })
    this.emit({ questions })
  }

  async updateSettings(patch: { quiz?: Partial<QuizPoolSettings>; flow?: Partial<QuizFlowSettings> }) {
    const session = this.snapshot.session
    if (!session) return
    // 先在界面上生效，再等服务器重算题池。
    this.emit({
      session: {
        ...session,
        settings: {
          quiz: { ...session.settings.quiz, ...patch.quiz },
          flow: { ...session.settings.flow, ...patch.flow },
        },
      },
    })
    try {
      await this.flush()
      const result = await putQuizFlowSettingsApi(session.round.round_id, patch)
      this.adoptSession(result)
      return result
    } catch (error) {
      // 服务器没收下：界面退回原来的设置，不然看着改了、其实没改（刷新后又变回去）。
      const current = this.snapshot.session
      if (current && current.round.round_id === session.round.round_id) {
        this.emit({ session: { ...current, settings: session.settings } })
      }
      throw error
    }
  }

  /** expectedRoundId：只在服务器上的当前轮还是它时才换（自动换轮用，避免多设备重复换）。 */
  async startNextRound(carryRemediation?: unknown, expectedRoundId?: string) {
    await this.flush()
    this.adoptSession(await startNextQuizFlowRoundApi(this.workspace, carryRemediation, expectedRoundId))
  }
}

const stores = new Map<string, QuizFlowStore>()

export function getQuizFlowStore(workspace = 'primary') {
  let store = stores.get(workspace)
  if (!store) {
    store = new QuizFlowStore(workspace)
    stores.set(workspace, store)
  }
  return store
}
