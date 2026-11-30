import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ensureFreestyleSprintPlanApi,
  rebalanceFreestyleSprintPlanApi,
  type FreestyleSprintPlanResponse,
} from '../api/freestyleApi'

export function useFreestyleSprintPlan(enabled = true, roundId: string | null = null) {
  const [plan, setPlan] = useState<FreestyleSprintPlanResponse | null>(null)
  const [pending, setPending] = useState<'load' | 'rebalance' | null>(enabled ? 'load' : null)
  const [error, setError] = useState('')
  const requestRef = useRef<{ controller: AbortController; kind: 'load' | 'rebalance' } | null>(null)

  const run = useCallback(async (kind: 'load' | 'rebalance') => {
    if (!enabled || requestRef.current?.kind === 'rebalance') return null
    requestRef.current?.controller.abort()
    const owner = { controller: new AbortController(), kind }
    requestRef.current = owner
    setPending(kind)
    setError('')
    try {
      // Match the queue's server-side study day (03:00 rollover), not the
      // browser's calendar midnight or timezone.
      const next = kind === 'rebalance'
        ? await rebalanceFreestyleSprintPlanApi()
        : await ensureFreestyleSprintPlanApi(undefined, { signal: owner.controller.signal })
      if (requestRef.current !== owner) return null
      setPlan(next)
      return next
    } catch (cause) {
      if (requestRef.current === owner) {
        setError(cause instanceof Error ? cause.message : '冲刺排期加载失败，请重试')
      }
      return null
    } finally {
      if (requestRef.current === owner) {
        requestRef.current = null
        setPending(null)
      }
    }
  }, [enabled])

  const reload = useCallback(() => run('load'), [run])
  const rebalance = useCallback(() => run('rebalance'), [run])

  useEffect(() => {
    if (enabled) void reload()
    return () => {
      requestRef.current?.controller.abort()
      requestRef.current = null
    }
  }, [enabled, roundId, reload])

  return {
    plan: enabled ? plan : null,
    loading: enabled && pending === 'load',
    rebalancing: enabled && pending === 'rebalance',
    error: enabled ? error : '',
    reload,
    rebalance,
  }
}
