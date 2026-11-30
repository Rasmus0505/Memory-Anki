import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from '@/shared/feedback/toast'
import { getCardSessionApi, rateCardApi, type CardItem, type CardRateResponse, type CardSession } from './cardFlowApi'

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

function nextOpen(queue: readonly CardItem[], from: number) {
  for (let step = 1; step < queue.length; step += 1) {
    const index = (from + step) % queue.length
    if (queue[index].status === 'unrated' || queue[index].status === 'due') return index
  }
  return null
}

/**
 * 刷卡状态：服务器给队列；评分先在界面生效并立刻翻到下一张，后台送达，
 * 失败的评分存本机、联网后自动补发。
 */
export function useCardFlow() {
  const [session, setSession] = useState<CardSession | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [index, setIndex] = useState(0)
  const [pendingCount, setPendingCount] = useState(() => readPending().length)
  const sending = useRef(false)

  const load = useCallback(async (options: { keepIndex?: boolean } = {}) => {
    try {
      const next = await getCardSessionApi()
      setSession(next)
      if (!options.keepIndex) setIndex(next.open_index)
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
    void load().then(() => flush())
    const online = () => void flush()
    window.addEventListener('online', online)
    const timer = window.setInterval(() => void flush(), 15000)
    return () => {
      window.removeEventListener('online', online)
      window.clearInterval(timer)
    }
  }, [flush, load])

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
      const next = nextOpen(queue, index)
      if (next != null) setIndex(next)
    }
    void flush()
  }, [flush, index, session])

  return { session, error, index, setIndex, rate, load, pendingCount }
}
