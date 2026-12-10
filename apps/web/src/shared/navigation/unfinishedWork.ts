import { useEffect, useSyncExternalStore } from 'react'
import { useRouteResidency } from '@/shared/routing/RouteResidency'

/**
 * 「做到一半」登记处。
 *
 * 页面在有未完成的事（刷题刷到一半、听写写到一半）时登记一句人话描述。
 * 外壳据此做两件事：
 * 1. 这个页面常驻内存，切走再回来原封不动（不会被常驻名额挤掉）；
 * 2. 离开时轻提示「进度已保存」，并给一个「回去继续」。
 */
export interface UnfinishedWork {
  /** 人话描述，比如「听写 · Unit 3」。 */
  label: string
}

const registry = new Map<string, UnfinishedWork>()
const listeners = new Set<() => void>()
let version = 0

function emit() {
  version += 1
  for (const listener of listeners) listener()
}

export function readUnfinishedWork(pathname: string): UnfinishedWork | null {
  return registry.get(pathname) ?? null
}

export function listUnfinishedPathnames(): string[] {
  return Array.from(registry.keys())
}

export function setUnfinishedWork(pathname: string, work: UnfinishedWork | null) {
  const current = registry.get(pathname)
  if (!work) {
    if (!current) return
    registry.delete(pathname)
    emit()
    return
  }
  if (current?.label === work.label) return
  registry.set(pathname, work)
  emit()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/** 外壳用：登记表任何变化都会触发重渲染。 */
export function useUnfinishedWorkVersion() {
  return useSyncExternalStore(subscribe, () => version, () => version)
}

/**
 * 页面用：`label` 为 null 表示没有未完成的事。
 * 页面卸载时自动注销。
 */
export function useUnfinishedWork(label: string | null) {
  const { pathname } = useRouteResidency()
  useEffect(() => {
    setUnfinishedWork(pathname, label ? { label } : null)
  }, [label, pathname])
  useEffect(() => () => setUnfinishedWork(pathname, null), [pathname])
}

export function resetUnfinishedWorkForTest() {
  registry.clear()
  emit()
}
