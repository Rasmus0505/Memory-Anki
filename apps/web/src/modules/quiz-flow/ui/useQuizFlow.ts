import { useEffect, useSyncExternalStore } from 'react'
import { toast } from '@/shared/feedback/toast'
import { getQuizFlowStore } from '../model/quizFlowStore'

export function useQuizFlow(workspace = 'primary') {
  const store = getQuizFlowStore(workspace)
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
  useEffect(() => {
    if (store.getSnapshot().status !== 'ready') void store.load()
    const stopRatings = store.onUnitRatings((changes) => {
      const changed = changes.filter((change) => change.changed)
      if (!changed.length) return
      const label = { 1: '忘记', 2: '困难', 3: '记得' } as Record<number, string>
      toast.success(
        changed.length === 1
          ? `「${changed[0].title}」按刷题结果记为${label[changed[0].rating] ?? changed[0].rating}，已入排期`
          : `${changed.length} 个单元按刷题结果写入排期`,
      )
    })
    const onOnline = () => void store.flush()
    const onVisible = () => {
      if (document.visibilityState === 'hidden') void store.flush()
      else void store.refresh()
    }
    window.addEventListener('online', onOnline)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      stopRatings()
      window.removeEventListener('online', onOnline)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [store])
  return { store, snapshot }
}
