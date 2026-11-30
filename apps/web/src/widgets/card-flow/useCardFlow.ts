import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from '@/shared/feedback/toast'
import {
  addCardsEarlyApi,
  getCardSessionApi,
  rateCardApi,
  type CardFocusRequest,
  type CardItem,
  type CardRateResponse,
  type CardSession,
} from './cardFlowApi'

const PENDING_KEY = 'card-flow:pending-ratings'

interface PendingRating {
  roundId: string
  unit_id: string
  occurrence: number
  rating: number
  index: number
}

function readPending(): PendingRating[] {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(PENDING_KEY) || '[]')
    return Array.isArray(parsed) ? (parsed as PendingRating[]) : []
  } catch {
    return []
  }
}

function writePending(items: PendingRating[]) {
  try {
    if (items.length) window.localStorage.setItem(PENDING_KEY, JSON.stringify(items))
    else window.localStorage.removeItem(PENDING_KEY)
  } catch {
    // 存不下就只留在内存里
  }
}

function mergeLadder(units: CardSession['units'], ladder: CardRateResponse['ladder']) {
  if (!ladder) return units
  const next = { ...units }
  for (const [id, value] of Object.entries(ladder)) if (next[id]) next[id] = { ...next[id], ...value }
  return next
}

const isOpen = (card: CardItem) => card.status === 'unrated' || card.status === 'due'

/** 在可见的那些卡里，从 from 往后找第一张能做的；后面没有就回头找。 */
function nextOpen(queue: readonly CardItem[], visible: readonly number[], from: number) {
  const start = visible.indexOf(from)
  for (let step = 1; step < visible.length; step += 1) {
    const index = visible[(start + step + visible.length) % visible.length]
    if (isOpen(queue[index])) return index
  }
  return null
}

/** 打开时落在哪：最早一张到点的重练；没有就最早一张没评的（只在可见范围里找）。 */
function firstOpen(queue: readonly CardItem[], visible: readonly number[], fallback: number) {
  const retry = visible.find((i) => queue[i].kind !== 'source' && queue[i].status === 'due')
  if (retry != null) return retry
  const open = visible.find((i) => isOpen(queue[i]))
  return open ?? visible[visible.length - 1] ?? fallback
}

function visibleIndexes(session: CardSession | null, focusOn: boolean) {
  if (!session) return []
  const all = session.queue.map((_, i) => i)
  const ids = focusOn ? session.focus?.palace_ids : undefined
  if (!ids?.length) return all
  const wanted = new Set(ids)
  return all.filter((i) => wanted.has(session.units[session.queue[i].unit_id]?.palace_id ?? -1))
}

/**
 * 刷卡状态：服务器给队列；评分先在界面生效并立刻翻到下一张，后台送达，
 * 失败的评分存本机、联网后自动补发。
 * 从宫殿 / 章节进来时只看那几个宫殿的卡（随时可以取消，回到整轮）。
 */
export function useCardFlow(focus: CardFocusRequest = {}) {
  const [session, setSession] = useState<CardSession | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [index, setIndex] = useState(0)
  const [pendingCount, setPendingCount] = useState(() => readPending().length)
  const [focusOn, setFocusOn] = useState(true)
  const [addingEarly, setAddingEarly] = useState(false)
  const sending = useRef(false)
  const focusKey = `${focus.palaceIds?.join(',') ?? ''}|${focus.chapterId ?? ''}`
  const focusRef = useRef(focus)
  useEffect(() => {
    focusRef.current = focus
  })

  const visible = useMemo(() => visibleIndexes(session, focusOn), [focusOn, session])

  const load = useCallback(async (options: { keepIndex?: boolean } = {}) => {
    try {
      const next = await getCardSessionApi(focusRef.current)
      setSession(next)
      if (!options.keepIndex) {
        setIndex(firstOpen(next.queue, visibleIndexes(next, true), next.open_index))
      }
      setError(null)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '读取失败')
    }
  }, [])

  const flush = useCallback(async () => {
    if (sending.current) return
    sending.current = true
    try {
      let pending = readPending()
      while (pending.length) {
        const item = pending[0]
        try {
          const response = await rateCardApi(item.roundId, item)
          setSession((current) => (current && current.round.round_id === item.roundId
            ? {
                ...current,
                queue: response.queue,
                previews: { ...current.previews, ...response.previews },
                units: mergeLadder(current.units, response.ladder),
              }
            : current))
        } catch (reason) {
          const status = (reason as { status?: number }).status
          if (status === 409 || status === 400) {
            toast.error(reason instanceof Error ? reason.message : '这次评分没被接受')
          } else {
            break
          }
        }
        pending = readPending().slice(1)
        writePending(pending)
        setPendingCount(pending.length)
      }
    } finally {
      sending.current = false
    }
  }, [])

  useEffect(() => {
    focusRef.current = focus
    setFocusOn(true)
    void load().then(() => flush())
    // focusKey 变了才重新读（focus 对象每次渲染都是新的）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flush, focusKey, load])

  useEffect(() => {
    const online = () => void flush()
    window.addEventListener('online', online)
    const timer = window.setInterval(() => void flush(), 15000)
    return () => {
      window.removeEventListener('online', online)
      window.clearInterval(timer)
    }
  }, [flush])

  // 等待中的重练到点了：重读队列；当前停在评完的卡上就跳到它。
  const nextWaitingAt = useMemo(() => {
    const times = session?.queue.filter((c) => c.status === 'waiting' && c.available_at).map((c) => Date.parse(c.available_at as string)) ?? []
    return times.length ? Math.min(...times) : null
  }, [session])
  useEffect(() => {
    if (nextWaitingAt == null) return
    const delay = Math.max(1000, nextWaitingAt - Date.now() + 1500)
    const timer = window.setTimeout(() => {
      void getCardSessionApi(focusRef.current).then((next) => {
        setSession(next)
        setIndex((current) => {
          const card = next.queue[current]
          return card && isOpen(card) ? current : firstOpen(next.queue, visibleIndexes(next, true), current)
        })
      }).catch(() => undefined)
    }, Math.min(delay, 2 ** 31 - 1))
    return () => window.clearTimeout(timer)
  }, [nextWaitingAt])

  const rate = useCallback((rating: number, options: { autoAdvance: boolean }) => {
    if (!session) return
    const item = session.queue[index]
    if (!item || item.status === 'waiting') return
    const queue = session.queue.map((card, i) => (i === index ? { ...card, status: 'rated' as const, rating } : card))
    setSession({ ...session, queue })
    const pending = [...readPending(), { roundId: session.round.round_id, unit_id: item.unit_id, occurrence: item.occurrence, rating, index }]
    writePending(pending)
    setPendingCount(pending.length)
    if (options.autoAdvance) {
      const next = nextOpen(queue, visible, index)
      if (next != null) setIndex(next)
    }
    void flush()
  }, [flush, index, session, visible])

  /** 「提前复习」：把聚焦宫殿里还没到期的卡加进本轮。 */
  const addEarly = useCallback(async () => {
    const ids = session?.focus?.palace_ids
    if (!session || !ids?.length || addingEarly) return
    setAddingEarly(true)
    try {
      const next = await addCardsEarlyApi(session.round.round_id, ids)
      setSession(next)
      setFocusOn(true)
      setIndex(firstOpen(next.queue, visibleIndexes(next, true), next.open_index))
      toast.success(next.added ? `加进来 ${next.added} 张，评完照常排期` : '这些宫殿的卡都已经在本轮里了')
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : '没加进去，稍后再试')
    } finally {
      setAddingEarly(false)
    }
  }, [addingEarly, session])

  const step = useCallback((delta: number) => {
    setIndex((current) => {
      const at = visible.indexOf(current)
      if (at < 0) return visible[0] ?? current
      return visible[Math.max(0, Math.min(visible.length - 1, at + delta))]
    })
  }, [visible])

  const clearFocus = useCallback(() => setFocusOn(false), [])

  return {
    session,
    error,
    index,
    setIndex,
    step,
    visible,
    focus: focusOn ? session?.focus ?? null : null,
    clearFocus,
    addEarly,
    addingEarly,
    rate,
    load,
    pendingCount,
  }
}
