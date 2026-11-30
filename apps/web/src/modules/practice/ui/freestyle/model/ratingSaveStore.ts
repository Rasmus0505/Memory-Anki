import type {
  rateReviewUnitApi,
  undoReviewUnitRatingApi,
  UnitRating,
} from '@/modules/practice/public'
import type {
  FreestyleRoundRatingRequest,
  FreestyleRoundStatePayload,
} from '@/shared/api/contracts'

/**
 * Round-scoped rating outbox. Framework-free: no React, no API imports.
 *
 * One entry per `round + card`. A tap becomes `saving`, and only a server
 * acknowledgement makes it `saved`. A failure is retried automatically inside a
 * short window (the entry stays `saving`, so the tapped grade and the card never
 * flicker); only a tap that fails every attempt becomes `failed` (未保存) and is
 * reported. A save is owned by this store, not by the card that asked for it, so
 * leaving the card, the page or the module does not cancel it.
 *
 * Each card has one serial lane: one request in flight, at most one newer
 * intent waiting (the latest tap wins). A retry of a failed save reuses the
 * same operation id so the server can de-duplicate it.
 */

/**
 * Budget of one attempt. With no answer inside it the attempt counts as failed,
 * the lane is freed, and the tap is retried automatically (see the retry policy
 * below). The request keeps running up to the transport cap
 * (`FREESTYLE_RATING_TRANSPORT_TIMEOUT_MS`), and a late success still upgrades
 * the item to saved without another tap.
 */
export const RATING_SAVE_TIMEOUT_MS = 2_000

/**
 * Automatic retry policy for one tap, measured from its first attempt. A failed
 * attempt does not surface 未保存: the entry stays `saving` (the tapped grade
 * stays lit, the rail does not) and the same operation id is sent again, so the
 * server de-duplicates it. Only a tap that is still unanswered after every
 * retry inside this window becomes 未保存, and only then is the learner told.
 */
export const RATING_SAVE_RETRY_ATTEMPTS = 3
export const RATING_SAVE_RETRY_DELAY_MS = 300
export const RATING_SAVE_RETRY_WINDOW_MS = 5_000

/** Failures worth another attempt. `stale`/`identity`/`conflict` cannot be fixed by resending. */
const RETRYABLE_FAILURES: ReadonlySet<RatingSaveFailure> = new Set([
  'network',
  'timeout',
  'no_result',
  'prepare',
])

export type RatedUnitResult = Awaited<ReturnType<typeof rateReviewUnitApi>>
export type UndoneUnitResult = Awaited<ReturnType<typeof undoReviewUnitRatingApi>>

export type RatingSaveStatus = 'saving' | 'saved' | 'failed'
export type RatingSaveFailure =
  | 'timeout'
  | 'network'
  | 'conflict'
  | 'identity'
  | 'stale'
  | 'no_result'
  | 'prepare'
  /** 这次尝试后面已经有更新的练习，服务端不再接受改写；重发没有任何意义。 */
  | 'superseded'

export interface RatingTarget {
  encounterId: string
  unitId: string
  sessionId: string
  unitRevision: number
  /** Canonical round id returned by the rating response, when available. */
  roundId?: string
}

export interface RatingRequest {
  roundId: string
  cardId: string
  /** Retry occurrence id, or '' for a source card. */
  occurrenceId: string
  rating: UnitRating
  /** Round plan version the caller saw. The store also tracks newer acknowledged versions. */
  planVersion: number
  /** Known open glance. When absent, `prepare` opens one first. */
  target?: RatingTarget | null
  prepare?: (() => Promise<RatingTarget>) | null
  /** Close the glance after the acknowledgement (background rating of a card not on screen). */
  closeAfterAck?: boolean
  /** Keep this acknowledgement from moving the visible feed card. */
  suppressAutoAdvance?: boolean
  /** Optional per-attempt timeout override (e.g. sequential batch sync). */
  timeoutMs?: number
}

export interface RatingJob extends RatingRequest {
  key: string
  operationId: string
  sequence: number
  /** 1-based attempt of this tap; automatic retries share the operation id. */
  attempt: number
  /** When attempt 1 started. The retry window is measured from here. */
  startedAt: number
}

export interface RatingAckedSchedule {
  intervalDays: number | null
  dueDate: string | null
  scheduleChanged: boolean | null
  intradayKind: 'retry' | 'step' | null
  retryAfterMinutes: number | null
}

function extractAckedSchedule(item: RatedUnitResult | null | undefined): RatingAckedSchedule | null {
  if (!item) return null
  const intervalDays = typeof item.unit?.interval_days === 'number' && Number.isFinite(item.unit.interval_days)
    ? item.unit.interval_days
    : null
  const dueDate = typeof item.unit?.due_date === 'string' && item.unit.due_date.trim()
    ? item.unit.due_date.trim()
    : null
  const scheduleChanged = typeof item.schedule_changed === 'boolean' ? item.schedule_changed : null
  const intradayKind = item.intraday_kind === 'retry' || item.intraday_kind === 'step' ? item.intraday_kind : null
  const retryAfterMinutes = typeof item.retry_after_minutes === 'number' && Number.isFinite(item.retry_after_minutes)
    ? item.retry_after_minutes
    : null
  if (intervalDays == null && dueDate == null && scheduleChanged == null && intradayKind == null && retryAfterMinutes == null) {
    return null
  }
  return { intervalDays, dueDate, scheduleChanged, intradayKind, retryAfterMinutes }
}

export interface RatingSaveEntry {
  key: string
  roundId: string
  cardId: string
  /** The intent being saved / last saved. Null after an acknowledged clear. */
  rating: UnitRating | null
  operationId: string
  /** Request that owns this entry. An older request with the same operation id may still succeed it, never fail it. */
  sequence: number
  status: RatingSaveStatus
  /** `undo` while a clear is on the wire. */
  pendingKind: 'rate' | 'undo' | null
  failure: RatingSaveFailure | null
  detail: string | null
  /** Identity the last request used (or will use on retry). */
  target: RatingTarget | null
  /** Last server-acknowledged rating for this card in this store. */
  ackedRating: UnitRating | null
  /** Operation id the server holds for that rating; the handle for undo. */
  ackedOperationId: string | null
  /** Schedule impact reported by the server when the rating landed. */
  ackedSchedule?: RatingAckedSchedule | null
}

export type RatingSaveEvent =
  | {
      type: 'acked'
      roundId: string
      cardId: string
      job: RatingJob
      target: RatingTarget
      item: RatedUnitResult | null
      round: FreestyleRoundStatePayload | null
      /** Duplicate operation: the server answered with `item: null` but a round. */
      replayed: boolean
      /** False when a newer tap for the same card already superseded this one. */
      current: boolean
    }
  | { type: 'round'; roundId: string; cardId: string; round: FreestyleRoundStatePayload }
  | {
      type: 'failed'
      roundId: string
      cardId: string
      job: RatingJob
      failure: RatingSaveFailure
      error: unknown
      current: boolean
    }
  | {
      type: 'undone'
      roundId: string
      cardId: string
      result: UndoneUnitResult
      undoneRating: UnitRating | null
    }
  | { type: 'undoFailed'; roundId: string; cardId: string; error: unknown; operationId: string }

export interface RatingPostResponse {
  item: unknown
  round: FreestyleRoundStatePayload | null | undefined
}

/** A 未保存 rating as stored on the server: the grade and the request that failed. */
export interface RatingIntentRecord {
  operation_id: string
  rating: UnitRating
  failure: string
  payload: Record<string, unknown>
}

/** An intent handed back by the server (or by this browser's local mirror) for one card. */
export interface HydratedRatingIntent {
  card_id: string
  operation_id: string
  rating: number
  failure: string
  payload: Record<string, unknown>
  /** False for a failure this browser has not yet managed to upload. */
  confirmed?: boolean
}

export interface RatingSaveDeps {
  post: (roundId: string, payload: FreestyleRoundRatingRequest) => Promise<RatingPostResponse>
  undo: (operationId: string, roundId: string) => Promise<UndoneUnitResult>
  /** Keep a 未保存 rating so another device or a reload can see and retry it. */
  persistIntent?: (roundId: string, cardId: string, intent: RatingIntentRecord) => Promise<unknown>
  /** The rating landed: remove its 未保存 record, but only for this operation id. */
  clearIntent?: (roundId: string, cardId: string, operationId: string) => Promise<unknown>
  close?: (target: RatingTarget, job: RatingJob) => Promise<unknown>
  isStaleError?: (error: unknown) => boolean
  /** The server rejected this attempt as already superseded by later practice (terminal). */
  isSupersededError?: (error: unknown) => boolean
  newOperationId: () => string
  setTimer: (callback: () => void, ms: number) => unknown
  clearTimer: (handle: unknown) => void
  timeoutMs?: number
  /** Overrides for the automatic retry policy (`RATING_SAVE_RETRY_*`). */
  autoRetry?: {
    maxAttempts?: number
    delayMs?: number
    windowMs?: number
  }
  /** Clock used for the retry window. Tests drive it; production uses `Date.now`. */
  now?: () => number
}

export type RatingResponseVerdict =
  | { kind: 'saved'; item: RatedUnitResult; round: FreestyleRoundStatePayload | null }
  | { kind: 'replayed'; round: FreestyleRoundStatePayload }
  | { kind: 'conflict'; round: FreestyleRoundStatePayload; version: number }
  | { kind: 'failed'; failure: 'identity' | 'no_result' }

/** Local pass rule: 记得 / 轻松 pass, 忘记 / 困难 do not. */
export function ratingPassed(rating: UnitRating): boolean {
  return rating >= 2
}

export function ratingSaveKey(roundId: string, cardId: string) {
  return `${roundId}::${cardId}`
}

/**
 * Cards whose latest tap the server has never acknowledged and that hold no
 * earlier acknowledged grade. Their score does not exist yet, so the progress
 * rail must keep them unfilled — a plan echo from another device or an
 * optimistic restudy must not light a grade that is not saved.
 */
export function unsavedRatingCardIds(
  entries: Record<string, RatingSaveEntry>,
): Set<string> {
  const ids = new Set<string>()
  for (const entry of Object.values(entries)) {
    // A superseded attempt will never be saved: unfilling its tick forever would
    // block 结算 and hide the score the unit really has.
    if (entry.failure === 'superseded') continue
    if (entry.status !== 'saved' && entry.ackedRating == null) ids.add(entry.cardId)
  }
  return ids
}

export function roundPlanVersionOf(round: Partial<FreestyleRoundStatePayload> | null | undefined) {
  const version = Number(round?.plan_version ?? round?.version)
  return Number.isInteger(version) && version > 0 ? version : 0
}

/**
 * - `conflict: true`: the server rolled the write back and returned its latest plan.
 * - `item: null` with a round: a replayed operation that was already applied. Success.
 * - An item for another unit is never adopted.
 */
export function classifyRatingResponse(
  response: RatingPostResponse | null | undefined,
  target: RatingTarget,
): RatingResponseVerdict {
  const round = response?.round ?? null
  if (round?.conflict) return { kind: 'conflict', round, version: roundPlanVersionOf(round) }
  const item = response?.item as RatedUnitResult | null | undefined
  if (item) {
    if (String(item.unit?.id || '') !== target.unitId) return { kind: 'failed', failure: 'identity' }
    return { kind: 'saved', item, round }
  }
  if (round) return { kind: 'replayed', round }
  return { kind: 'failed', failure: 'no_result' }
}

function asRating(value: unknown): UnitRating | null {
  return value === 1 || value === 2 || value === 3 || value === 4 ? value : null
}

function isTimeoutError(error: unknown) {
  return error instanceof Error && /timeout/i.test(error.name)
}

type LaneTask =
  | { kind: 'rate'; job: RatingJob }
  | { kind: 'undo'; roundId: string; cardId: string; operationId: string; clearAll: boolean }

interface Lane {
  inflight: LaneTask | null
  queued: LaneTask | null
  /** Undo the in-flight rate once it is acknowledged. */
  undoAfter: { clearAll: boolean } | null
  idle: Array<() => void>
}

function targetFromPayload(payload: Record<string, unknown>): RatingTarget | null {
  const encounterId = typeof payload.encounter_id === 'string' ? payload.encounter_id : ''
  const sessionId = typeof payload.study_session_id === 'string' ? payload.study_session_id : ''
  const unitId = typeof payload.unit_id === 'string' ? payload.unit_id : ''
  const unitRevision = Number(payload.unit_revision)
  if (!encounterId || !sessionId || !unitId || !Number.isInteger(unitRevision)) return null
  return { encounterId, unitId, sessionId, unitRevision }
}

function asFailure(value: unknown): RatingSaveFailure {
  const known: RatingSaveFailure[] = ['timeout', 'network', 'conflict', 'identity', 'stale', 'no_result', 'prepare', 'superseded']
  return known.includes(value as RatingSaveFailure) ? (value as RatingSaveFailure) : 'network'
}

export class RatingSaveStore {
  private entries = new Map<string, RatingSaveEntry>()
  private lanes = new Map<string, Lane>()
  private requests = new Map<string, RatingRequest>()
  private planVersions = new Map<string, number>()
  private listeners = new Set<() => void>()
  private eventListeners = new Set<(event: RatingSaveEvent) => void>()
  private sequence = 0
  private roundCache = new Map<string, { version: number; entries: Record<string, RatingSaveEntry> }>()
  private changeVersion = 0
  /** Keys whose 未保存 record the server is known to hold. */
  private serverIntents = new Set<string>()
  /** A tap waiting for its automatic retry, keyed like the entry. */
  private retryTimers = new Map<string, unknown>()

  private readonly deps: RatingSaveDeps

  constructor(deps: RatingSaveDeps) {
    this.deps = deps
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  listen = (listener: (event: RatingSaveEvent) => void) => {
    this.eventListeners.add(listener)
    return () => {
      this.eventListeners.delete(listener)
    }
  }

  getEntry = (roundId: string, cardId: string): RatingSaveEntry | null =>
    this.entries.get(ratingSaveKey(roundId, cardId)) ?? null

  /** Stable per change: safe as a `useSyncExternalStore` snapshot. */
  getRoundEntries = (roundId: string): Record<string, RatingSaveEntry> => {
    const cached = this.roundCache.get(roundId)
    if (cached && cached.version === this.changeVersion) return cached.entries
    const entries: Record<string, RatingSaveEntry> = {}
    for (const entry of this.entries.values()) {
      if (entry.roundId === roundId) entries[entry.cardId] = entry
    }
    const previous = cached?.entries
    const same = previous
      && Object.keys(previous).length === Object.keys(entries).length
      && Object.entries(entries).every(([id, entry]) => previous[id] === entry)
    const value = same && previous ? previous : entries
    this.roundCache.set(roundId, { version: this.changeVersion, entries: value })
    return value
  }

  failedCount = (roundId: string) => {
    let count = 0
    for (const entry of this.entries.values()) {
      if (entry.roundId !== roundId || entry.status !== 'failed') continue
      // 被后续练习取代的那条永远补不上：不要让它一直挂在「未保存」计数里。
      if (entry.failure === 'superseded') continue
      count += 1
    }
    return count
  }

  isBusy(roundId: string, cardId: string) {
    const key = ratingSaveKey(roundId, cardId)
    const lane = this.lanes.get(key)
    // A tap waiting for its quiet retry is still on its way: leave-close must
    // wait for it instead of cancelling the glance it is about to rate.
    return Boolean(lane?.inflight || lane?.queued || this.retryTimers.has(key))
  }

  /** Resolves once this card has nothing in flight, queued, or waiting for a quiet retry. */
  whenIdle(roundId: string, cardId: string): Promise<void> {
    if (!this.isBusy(roundId, cardId)) return Promise.resolve()
    const lane = this.lane(ratingSaveKey(roundId, cardId))
    return new Promise((resolve) => lane.idle.push(resolve))
  }

  /** Wait for every score in the round before invalidating a shared palace session. */
  async whenRoundIdle(roundId: string): Promise<void> {
    while (true) {
      const busyCards = [...this.entries.values()]
        .filter((entry) => entry.roundId === roundId && this.isBusy(roundId, entry.cardId))
        .map((entry) => entry.cardId)
      if (busyCards.length === 0) return
      await Promise.all(busyCards.map((cardId) => this.whenIdle(roundId, cardId)))
    }
  }

  notePlanVersion(roundId: string, version: number) {
    if (!roundId || !(version > 0)) return
    if (version > (this.planVersions.get(roundId) ?? 0)) this.planVersions.set(roundId, version)
  }

  /**
   * Save one card's rating. Same rating as a failed entry: retry with the same
   * operation id. Same rating already saving: nothing new to send.
   */
  submit(request: RatingRequest): RatingSaveEntry {
    const key = ratingSaveKey(request.roundId, request.cardId)
    const previous = this.entries.get(key)
    const lane = this.lane(key)
    if (
      previous?.status === 'saving'
      && previous.pendingKind === 'rate'
      && previous.rating === request.rating
    ) {
      return previous
    }
    // A newer tap owns this card from here on: a pending quiet retry is obsolete.
    this.cancelRetry(key)
    const retry = previous?.status === 'failed' && previous.rating === request.rating
    const job: RatingJob = {
      ...request,
      key,
      operationId: retry && previous ? previous.operationId : this.deps.newOperationId(),
      sequence: ++this.sequence,
      target: request.target ?? (retry ? previous?.target : null) ?? null,
      attempt: 1,
      startedAt: this.now(),
    }
    this.requests.set(key, request)
    lane.undoAfter = null
    const entry = this.setEntry({
      key,
      roundId: request.roundId,
      cardId: request.cardId,
      rating: request.rating,
      operationId: job.operationId,
      sequence: job.sequence,
      status: 'saving',
      pendingKind: 'rate',
      failure: null,
      detail: null,
      target: job.target ?? null,
      ackedRating: previous?.ackedRating ?? null,
      ackedOperationId: previous?.ackedOperationId ?? null,
    })
    if (lane.inflight) {
      lane.queued = { kind: 'rate', job }
    } else {
      this.run(key, { kind: 'rate', job })
    }
    return entry
  }

  /** Retry every 未保存 item of this round, each with its own original operation id. */
  retryFailed(roundId: string) {
    let count = 0
    for (const entry of [...this.entries.values()]) {
      if (entry.roundId !== roundId || entry.status !== 'failed' || entry.rating == null) continue
      // Terminal: the server answered `superseded`, so a resend is the same 400.
      if (entry.failure === 'superseded') continue
      const request = this.requests.get(entry.key)
      if (!request) continue
      this.submit({ ...request, rating: entry.rating })
      count += 1
    }
    return count
  }

  /**
   * Clear this card's acknowledged rating. With a rate still on the wire the
   * clear runs once that rate is acknowledged (it needs the server operation id).
   */
  requestUndo(input: { roundId: string; cardId: string; operationId?: string | null; clearAll: boolean }) {
    const key = ratingSaveKey(input.roundId, input.cardId)
    const lane = this.lane(key)
    const previous = this.entries.get(key)
    if (lane.inflight?.kind === 'rate') {
      lane.queued = null
      lane.undoAfter = { clearAll: input.clearAll }
      this.patchEntry(key, input, { status: 'saving', pendingKind: 'undo', failure: null, detail: null })
      return true
    }
    const operationId = input.operationId || previous?.ackedOperationId
    // Nothing to undo: keep a pending quiet retry alive, or the tap would sit 保存中 forever.
    if (!operationId) return false
    // The learner is overriding this card: do not resend the tap they moved past.
    this.cancelRetry(key)
    const task: LaneTask = {
      kind: 'undo',
      roundId: input.roundId,
      cardId: input.cardId,
      operationId,
      clearAll: input.clearAll,
    }
    this.patchEntry(key, input, { status: 'saving', pendingKind: 'undo', failure: null, detail: null })
    if (lane.inflight) lane.queued = task
    else this.run(key, task)
    return true
  }

  private now() {
    return this.deps.now ? this.deps.now() : Date.now()
  }

  private retryPolicy() {
    return {
      maxAttempts: this.deps.autoRetry?.maxAttempts ?? RATING_SAVE_RETRY_ATTEMPTS,
      delayMs: this.deps.autoRetry?.delayMs ?? RATING_SAVE_RETRY_DELAY_MS,
      windowMs: this.deps.autoRetry?.windowMs ?? RATING_SAVE_RETRY_WINDOW_MS,
    }
  }

  /** Is another attempt of this tap worth starting, inside its window? */
  private canAutoRetry(key: string, job: RatingJob, failure: RatingSaveFailure) {
    if (!RETRYABLE_FAILURES.has(failure)) return false
    // A clear waiting on this rate needs an answer, not another attempt.
    if (this.lane(key).undoAfter) return false
    const policy = this.retryPolicy()
    if (job.attempt >= policy.maxAttempts) return false
    const elapsed = Math.max(0, this.now() - job.startedAt)
    const attemptMs = job.timeoutMs ?? this.deps.timeoutMs ?? RATING_SAVE_TIMEOUT_MS
    const windowMs = job.timeoutMs != null
      ? Math.max(policy.windowMs, attemptMs * policy.maxAttempts + policy.delayMs * policy.maxAttempts)
      : policy.windowMs
    // Only start it if that attempt can still finish inside the window: the
    // learner is told 未保存 once the window is spent, not later.
    return elapsed + policy.delayMs + attemptMs <= windowMs
  }

  /**
   * Resend this tap once more, quietly: the entry stays `saving` (its grade stays
   * lit as 保存中) until an acknowledgement or the end of the window. Same
   * operation id, so the server de-duplicates a request that already landed.
   */
  private scheduleRetry(key: string, job: RatingJob) {
    this.cancelRetry(key)
    const retry: RatingJob = { ...job, attempt: job.attempt + 1 }
    const handle = this.deps.setTimer(() => {
      if (this.retryTimers.get(key) === handle) this.retryTimers.delete(key)
      const entry = this.entries.get(key)
      // Saved meanwhile, superseded by a newer tap, or retried by hand: nothing to do.
      if (
        !entry
        || entry.status !== 'saving'
        || entry.operationId !== retry.operationId
        || entry.sequence !== retry.sequence
      ) return
      // The attempt that failed may still be on the wire under a freed lane;
      // never run two attempts of one tap side by side.
      if (this.lane(key).inflight) return
      this.run(key, { kind: 'rate', job: retry })
    }, this.retryPolicy().delayMs)
    this.retryTimers.set(key, handle)
  }

  private cancelRetry(key: string) {
    const handle = this.retryTimers.get(key)
    if (handle == null) return
    this.retryTimers.delete(key)
    this.deps.clearTimer(handle)
  }

  private lane(key: string): Lane {
    let lane = this.lanes.get(key)
    if (!lane) {
      lane = { inflight: null, queued: null, undoAfter: null, idle: [] }
      this.lanes.set(key, lane)
    }
    return lane
  }

  private setEntry(entry: RatingSaveEntry) {
    this.entries.set(entry.key, entry)
    this.changed()
    return entry
  }

  private patchEntry(
    key: string,
    identity: { roundId: string; cardId: string },
    patch: Partial<RatingSaveEntry>,
  ) {
    const current = this.entries.get(key)
    return this.setEntry({
      key,
      roundId: identity.roundId,
      cardId: identity.cardId,
      rating: current?.rating ?? null,
      operationId: current?.operationId ?? '',
      sequence: current?.sequence ?? 0,
      status: current?.status ?? 'saved',
      pendingKind: current?.pendingKind ?? null,
      failure: current?.failure ?? null,
      detail: current?.detail ?? null,
      target: current?.target ?? null,
      ackedRating: current?.ackedRating ?? null,
      ackedOperationId: current?.ackedOperationId ?? null,
      ...patch,
    })
  }

  private changed() {
    this.changeVersion += 1
    for (const listener of [...this.listeners]) listener()
  }

  private emit(event: RatingSaveEvent) {
    for (const listener of [...this.eventListeners]) {
      try {
        listener(event)
      } catch {
        // One broken subscriber must not stop the ledger from hearing the ack.
      }
    }
  }

  private run(key: string, task: LaneTask) {
    const lane = this.lane(key)
    lane.inflight = task
    if (task.kind === 'rate') void this.runRate(key, task)
    else void this.runUndo(key, task)
  }

  /** Free the lane for this task (no-op if a timeout already freed it) and start the next one. */
  private release(key: string, task: LaneTask) {
    const lane = this.lane(key)
    if (lane.inflight !== task) return
    lane.inflight = null
    const next = lane.queued
    lane.queued = null
    if (next) {
      this.run(key, next)
      return
    }
    // Another quiet attempt is coming: this card is still saving.
    if (this.retryTimers.has(key)) return
    const waiters = lane.idle
    lane.idle = []
    waiters.forEach((resolve) => resolve())
  }

  private expectedVersion(job: RatingJob) {
    return Math.max(job.planVersion || 0, this.planVersions.get(job.roundId) ?? 0)
  }

  private payload(job: RatingJob, target: RatingTarget, expectedVersion: number): FreestyleRoundRatingRequest {
    return {
      operation_id: job.operationId,
      expected_version: expectedVersion,
      intent_sequence: job.sequence,
      card_id: job.cardId,
      occurrence_id: job.occurrenceId,
      encounter_id: target.encounterId,
      rating: job.rating,
      study_session_id: target.sessionId,
      unit_id: target.unitId,
      unit_revision: target.unitRevision,
    }
  }

  private async runRate(key: string, task: Extract<LaneTask, { kind: 'rate' }>) {
    const { job } = task
    const attemptMs = job.timeoutMs ?? this.deps.timeoutMs ?? RATING_SAVE_TIMEOUT_MS
    const timer = this.deps.setTimer(
      () => this.timeout(key, task),
      attemptMs,
    )
    try {
      let target = job.target ?? null
      if (!target) {
        try {
          target = job.prepare ? await job.prepare() : null
        } catch (error) {
          // Opening the glance is where a superseded earlier attempt answers now:
          // the card is readable but not writable, and resending never helps.
          this.fail(
            key,
            job,
            (this.deps.isSupersededError?.(error) ?? false) ? 'superseded' : 'prepare',
            error,
          )
          return
        }
        if (!target) {
          this.fail(key, job, 'prepare', new Error('rating target unavailable'))
          return
        }
        job.target = target
        const entry = this.entries.get(key)
        if (entry?.operationId === job.operationId) this.patchEntry(key, job, { target })
      }
      let response = await this.deps.post(job.roundId, this.payload(job, target, this.expectedVersion(job)))
      let verdict = classifyRatingResponse(response, target)
      if (verdict.kind === 'conflict') {
        // The write was rolled back. Adopt the latest plan, then send the same
        // operation once more against that version.
        this.notePlanVersion(job.roundId, verdict.version)
        this.emit({ type: 'round', roundId: job.roundId, cardId: job.cardId, round: verdict.round })
        response = await this.deps.post(job.roundId, this.payload(job, target, verdict.version || this.expectedVersion(job)))
        verdict = classifyRatingResponse(response, target)
      }
      if (verdict.kind === 'conflict') {
        this.notePlanVersion(job.roundId, verdict.version)
        this.emit({ type: 'round', roundId: job.roundId, cardId: job.cardId, round: verdict.round })
        this.fail(key, job, 'conflict', new Error('rating conflict after one re-send'))
      } else if (verdict.kind === 'failed') {
        this.fail(key, job, verdict.failure, new Error(`rating ${verdict.failure}`))
      } else {
        this.acknowledge(key, job, target, verdict)
      }
    } catch (error) {
      const stale = this.deps.isStaleError?.(error) ?? false
      // 服务端说这次尝试已经被后来的练习取代：再发多少次都是同一个 400。
      const superseded = this.deps.isSupersededError?.(error) ?? false
      this.fail(
        key,
        job,
        superseded ? 'superseded' : stale ? 'stale' : isTimeoutError(error) ? 'timeout' : 'network',
        error,
      )
    } finally {
      this.deps.clearTimer(timer)
      this.followUp(key, task)
    }
  }

  private timeout(key: string, task: Extract<LaneTask, { kind: 'rate' }>) {
    const lane = this.lane(key)
    if (lane.inflight !== task) return
    // A clear waiting on this rate needs its acknowledgement. It stays 保存中
    // until the transport cap answers either way.
    if (lane.undoAfter) return
    const entry = this.entries.get(key)
    const attemptMs = task.job.timeoutMs ?? this.deps.timeoutMs ?? RATING_SAVE_TIMEOUT_MS
    if (entry?.sequence === task.job.sequence && entry.status === 'saving') {
      this.fail(key, task.job, 'timeout', new Error(`rating not answered within ${attemptMs}ms`))
    }
    this.release(key, task)
  }

  private followUp(key: string, task: Extract<LaneTask, { kind: 'rate' }>) {
    const lane = this.lane(key)
    if (lane.inflight === task && lane.undoAfter) {
      const undoAfter = lane.undoAfter
      lane.undoAfter = null
      const entry = this.entries.get(key)
      const operationId = entry?.ackedOperationId
      if (operationId && entry?.ackedRating != null) {
        lane.inflight = null
        this.run(key, {
          kind: 'undo',
          roundId: task.job.roundId,
          cardId: task.job.cardId,
          operationId,
          clearAll: undoAfter.clearAll,
        })
        return
      }
      this.restoreAfterUndo(key, task.job)
    }
    this.release(key, task)
  }

  private restoreAfterUndo(key: string, job: RatingJob) {
    const entry = this.entries.get(key)
    if (entry?.pendingKind !== 'undo') return
    this.patchEntry(key, job, {
      status: 'saved',
      pendingKind: null,
      rating: entry.ackedRating,
    })
  }

  private acknowledge(
    key: string,
    job: RatingJob,
    target: RatingTarget,
    verdict: Extract<RatingResponseVerdict, { kind: 'saved' | 'replayed' }>,
  ) {
    const round = verdict.round
    if (round) this.notePlanVersion(job.roundId, roundPlanVersionOf(round))
    const item = verdict.kind === 'saved' ? verdict.item : null
    // A round rating can open the glance inside the same transaction when the
    // card was scored before its delayed session load returned. Carry the
    // server-issued session identity forward so leave-close can finish that
    // exact encounter even after this card unmounts.
    const effectiveTarget: RatingTarget = {
      ...target,
      encounterId: item?.encounter?.id || target.encounterId,
      sessionId: item?.study_session_id || target.sessionId,
      unitRevision: item?.unit?.revision ?? target.unitRevision,
      roundId: item?.encounter?.round_id || target.roundId || job.roundId,
    }
    const ackedRating = asRating(item?.rating) ?? job.rating
    const ackedOperationId = item?.operation_id || job.operationId
    const entry = this.entries.get(key)
    const ackedSchedule = extractAckedSchedule(item) ?? entry?.ackedSchedule ?? null
    // A retry with the same operation id can answer after the original already did.
    const duplicate = entry?.status === 'saved' && entry.ackedOperationId === ackedOperationId
    const current = entry?.operationId === job.operationId && !duplicate
    // A late answer for an attempt that already timed out needs no further retry.
    if (current) this.cancelRetry(key)
    if (current && entry) {
      this.setEntry({
        ...entry,
        // A clear requested while this was on the wire keeps showing 保存中.
        status: entry.pendingKind === 'undo' ? 'saving' : 'saved',
        pendingKind: entry.pendingKind === 'undo' ? 'undo' : null,
        rating: ackedRating,
        failure: null,
        detail: null,
        target: effectiveTarget,
        ackedRating,
        ackedOperationId,
        ackedSchedule,
      })
    } else if (entry) {
      // Superseded by a newer tap: still the saved baseline until that one lands.
      this.setEntry({ ...entry, target: effectiveTarget, ackedRating, ackedOperationId, ackedSchedule })
    }
    this.clearIntent(key, job)
    this.emit({
      type: 'acked',
      roundId: job.roundId,
      cardId: job.cardId,
      job,
      target: effectiveTarget,
      item,
      round,
      replayed: verdict.kind === 'replayed',
      current,
    })
    const lane = this.lane(key)
    if (current && job.closeAfterAck && !lane.queued && !lane.undoAfter && this.deps.close) {
      void this.deps.close(effectiveTarget, job).catch(() => undefined)
    }
  }

  /**
   * Put this card's 未保存 grade on the shared record. Fire and forget: a failed upload
   * leaves the local mirror holding it, and the next sync uploads it again.
   */
  private persistIntent(key: string, job: RatingJob, failure: RatingSaveFailure, target: RatingTarget | null) {
    const persist = this.deps.persistIntent
    if (!persist || !job.roundId) return
    const payload: Record<string, unknown> = {
      operation_id: job.operationId,
      rating: job.rating,
      card_id: job.cardId,
      occurrence_id: job.occurrenceId,
      expected_version: this.expectedVersion(job),
      intent_sequence: job.sequence,
    }
    if (target) {
      payload.encounter_id = target.encounterId
      payload.study_session_id = target.sessionId
      payload.unit_id = target.unitId
      payload.unit_revision = target.unitRevision
    }
    const record: RatingIntentRecord = {
      operation_id: job.operationId,
      rating: job.rating,
      failure,
      payload,
    }
    void Promise.resolve()
      .then(() => persist(job.roundId, job.cardId, record))
      .then(() => {
        this.serverIntents.add(key)
      }, () => undefined)
  }

  /** Clear by operation id: a newer 未保存 record for the same card is never touched. */
  private clearIntent(key: string, job: RatingJob) {
    const clear = this.deps.clearIntent
    if (!clear || !job.roundId) return
    this.serverIntents.delete(key)
    void Promise.resolve()
      .then(() => clear(job.roundId, job.cardId, job.operationId))
      .catch(() => undefined)
  }

  /** Mark an intent this browser uploaded after the fact as confirmed on the server. */
  confirmIntent(roundId: string, cardId: string) {
    this.serverIntents.add(ratingSaveKey(roundId, cardId))
  }

  /**
   * Show the round's 未保存 grades from the server (or the local mirror) and make them
   * retryable with their original operation id. A live save keeps priority. A failed
   * entry this browser knew the server held, but which is no longer listed, was saved
   * or cleared on another device, so it is dropped.
   */
  hydrateIntents(
    roundId: string,
    items: HydratedRatingIntent[],
    prepareFor: (cardId: string) => (() => Promise<RatingTarget>) | null,
  ) {
    const listed = new Set<string>()
    for (const item of items) {
      const rating = asRating(item.rating)
      if (!rating || !item.card_id) continue
      const key = ratingSaveKey(roundId, item.card_id)
      const current = this.entries.get(key)
      if (current?.status === 'saving') continue
      listed.add(key)
      const payload = item.payload ?? {}
      const target = targetFromPayload(payload)
      this.requests.set(key, {
        roundId,
        cardId: item.card_id,
        occurrenceId: typeof payload.occurrence_id === 'string' ? payload.occurrence_id : '',
        rating,
        planVersion: Number(payload.expected_version) || 0,
        target,
        prepare: target ? null : prepareFor(item.card_id),
        closeAfterAck: false,
        // Restored failures are background retries, never a fresh navigation gesture.
        suppressAutoAdvance: true,
      })
      if (item.confirmed !== false) this.serverIntents.add(key)
      this.setEntry({
        key,
        roundId,
        cardId: item.card_id,
        rating,
        operationId: item.operation_id,
        sequence: current?.sequence ?? 0,
        status: 'failed',
        pendingKind: null,
        failure: asFailure(item.failure),
        detail: null,
        target: target ?? current?.target ?? null,
        ackedRating: current?.ackedRating ?? null,
        ackedOperationId: current?.ackedOperationId ?? null,
      })
    }
    for (const key of [...this.serverIntents]) {
      if (!key.startsWith(`${roundId}::`) || listed.has(key)) continue
      this.serverIntents.delete(key)
      if (this.entries.get(key)?.status === 'failed') {
        this.entries.delete(key)
        this.requests.delete(key)
      }
    }
    this.changed()
  }

  /**
   * Adopt server-acknowledged ratings from a single batch sync request:
   * updates each card's saved state, clears any persisted failure intent,
   * emits per-card ledger acks, and emits one round update + one notify.
   */
  adoptBatchAcks(
    roundId: string,
    items: readonly {
      cardId: string
      occurrenceId: string
      rating: UnitRating
      operationId: string
      target: RatingTarget
      item: RatedUnitResult | null
      replayed: boolean
    }[],
    round: FreestyleRoundStatePayload | null,
  ) {
    if (round) this.notePlanVersion(roundId, roundPlanVersionOf(round))
    const now = this.now()
    for (const ack of items) {
      const key = ratingSaveKey(roundId, ack.cardId)
      const current = this.entries.get(key)
      if (current?.status === 'saving') continue
      const sequence = ++this.sequence
      const resolvedTarget: RatingTarget = {
        ...ack.target,
        sessionId: ack.item?.study_session_id || ack.target.sessionId,
        unitRevision: ack.item?.unit?.revision ?? ack.target.unitRevision,
        encounterId: ack.item?.encounter?.id || ack.target.encounterId,
      }
      this.entries.set(key, {
        key,
        roundId,
        cardId: ack.cardId,
        rating: ack.rating,
        operationId: ack.operationId,
        sequence,
        status: 'saved',
        pendingKind: null,
        failure: null,
        detail: null,
        target: resolvedTarget,
        ackedRating: ack.rating,
        ackedOperationId: ack.item?.operation_id ?? ack.operationId,
        ackedSchedule: extractAckedSchedule(ack.item) ?? current?.ackedSchedule ?? null,
      })
      const job: RatingJob = {
        key,
        roundId,
        cardId: ack.cardId,
        occurrenceId: ack.occurrenceId,
        rating: ack.rating,
        planVersion: this.planVersions.get(roundId) ?? 0,
        target: resolvedTarget,
        suppressAutoAdvance: true,
        operationId: ack.operationId,
        sequence,
        attempt: 1,
        startedAt: now,
      }
      this.clearIntent(key, job)
      this.emit({
        type: 'acked',
        roundId,
        cardId: ack.cardId,
        job,
        target: resolvedTarget,
        item: ack.item,
        round: null,
        replayed: ack.replayed,
        current: true,
      })
    }
    if (round) {
      this.emit({
        type: 'round',
        roundId,
        cardId: items[0]?.cardId ?? '',
        round,
      })
    }
    this.changed()
  }

  private fail(key: string, job: RatingJob, failure: RatingSaveFailure, error: unknown) {
    const entry = this.entries.get(key)
    const current = entry?.operationId === job.operationId
    // Already saved (a retry landed first), already reported (the timeout fired),
    // or a retry of the same operation now owns the entry: the late error adds nothing.
    if (current && (entry?.status !== 'saving' || entry.sequence !== job.sequence)) return
    // Still inside the window: keep the tap 保存中 and resend instead of reporting 未保存.
    // The learner is only told once every automatic attempt has failed.
    if (current && this.canAutoRetry(key, job, failure)) {
      this.scheduleRetry(key, job)
      return
    }
    if (current && entry) {
      const target = job.target ?? entry.target
      this.setEntry({
        ...entry,
        status: 'failed',
        pendingKind: null,
        rating: job.rating,
        failure,
        detail: error instanceof Error ? error.message : String(error ?? ''),
        target,
      })
      // A superseded attempt can never be saved: keeping it as 未保存 would make
      // every focus replay the same rejected write.
      if (failure === 'superseded') this.clearIntent(key, job)
      else this.persistIntent(key, job, failure, target)
    }
    this.emit({ type: 'failed', roundId: job.roundId, cardId: job.cardId, job, failure, error, current })
  }

  private async runUndo(key: string, task: Extract<LaneTask, { kind: 'undo' }>) {
    const previous = this.entries.get(key)
    const undoneRating = previous?.ackedRating ?? null
    try {
      let operationId: string | null = task.operationId
      let last: UndoneUnitResult | null = null
      const seen = new Set<string>()
      while (operationId && !seen.has(operationId)) {
        seen.add(operationId)
        const result: UndoneUnitResult = await this.deps.undo(operationId, task.roundId)
        last = result
        operationId = result.encounter.effective_operation_id
        if (!task.clearAll || result.encounter.selected_rating == null) break
      }
      if (!last) throw new Error('nothing to undo')
      const rating = asRating(last.encounter.selected_rating)
      this.patchEntry(key, task, {
        status: 'saved',
        pendingKind: null,
        rating,
        failure: null,
        detail: null,
        ackedRating: rating,
        ackedOperationId: last.encounter.effective_operation_id ?? null,
        ackedSchedule: rating == null ? null : previous?.ackedSchedule ?? null,
      })
      this.emit({ type: 'undone', roundId: task.roundId, cardId: task.cardId, result: last, undoneRating })
    } catch (error) {
      this.patchEntry(key, task, {
        status: 'saved',
        pendingKind: null,
        rating: previous?.ackedRating ?? null,
      })
      this.emit({
        type: 'undoFailed',
        roundId: task.roundId,
        cardId: task.cardId,
        error,
        operationId: task.operationId,
      })
    } finally {
      this.release(key, task)
    }
  }
}
