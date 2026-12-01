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
import type {
  QuizFlowEvent,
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
    version: 0,
  }
  private serverProgress: QuizFlowProgress | null = null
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
    if (session.round.round_id !== this.roundId()) this.pending = readOutbox(session.round.round_id)
    this.serverProgress = session.progress
    this.snapshot = { ...this.snapshot, session, questions }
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

  dispatch(event: Omit<QuizFlowEvent, 'event_id'>, options: { immediate?: boolean } = {}) {
    const roundId = this.roundId()
    if (!roundId || !this.serverProgress) return
    // 连续翻题只留最后一次「翻到第几题」，事件流不被翻页刷屏。
    const base = event.kind === 'moved' && this.pending.at(-1)?.kind === 'moved' ? this.pending.slice(0, -1) : this.pending
    this.pending = [...base, { ...event, event_id: newEventId() }]
    writeOutbox(roundId, this.pending)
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
        this.serverProgress = response.progress
        this.retryIndex = 0
        this.recompute({ sync: 'idle' })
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
    await this.flush()
    const result = await putQuizFlowSettingsApi(session.round.round_id, patch)
    this.adoptSession(result)
    return result
  }

  async startNextRound(carryRemediation?: unknown) {
    await this.flush()
    this.adoptSession(await startNextQuizFlowRoundApi(this.workspace, carryRemediation))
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
