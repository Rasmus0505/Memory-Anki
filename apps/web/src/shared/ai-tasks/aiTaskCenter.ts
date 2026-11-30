import { useSyncExternalStore } from 'react'

/**
 * AI 任务中心：所有后台 AI 工作（补漏出题、简答点评、预习出题……）都登记在这里，
 * 让人随时看到——在做什么、做到哪、结果插到了哪里、失败了怎么办。不是黑盒子。
 */
export type AiTaskStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled'

export interface AiTask {
  id: string
  title: string
  detail?: string
  status: AiTaskStatus
  done?: number
  total?: number
  startedAt: number
  finishedAt?: number
  /** 成功后的结果说明，比如「插入 6 题：主线第 31、44 题之后」 */
  outcome?: string
  error?: string
  retry?: () => void
  cancel?: () => void
  open?: () => void
}

type Listener = () => void
let tasks: AiTask[] = []
const listeners = new Set<Listener>()
const MAX_KEEP = 30

function emit() {
  for (const listener of listeners) listener()
}

export function upsertAiTask(task: Partial<AiTask> & { id: string }) {
  const existing = tasks.find((item) => item.id === task.id)
  const next: AiTask = existing
    ? { ...existing, ...task }
    : { title: 'AI 任务', status: 'queued', startedAt: Date.now(), ...task }
  if ((next.status === 'succeeded' || next.status === 'failed' || next.status === 'cancelled') && !next.finishedAt) {
    next.finishedAt = Date.now()
  }
  tasks = [next, ...tasks.filter((item) => item.id !== task.id)].slice(0, MAX_KEEP)
  emit()
  return next
}

export function removeAiTask(id: string) {
  tasks = tasks.filter((item) => item.id !== id)
  emit()
}

export function clearFinishedAiTasks() {
  tasks = tasks.filter((item) => item.status === 'queued' || item.status === 'running')
  emit()
}

export function getAiTasks() {
  return tasks
}

function subscribe(listener: Listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useAiTasks() {
  return useSyncExternalStore(subscribe, getAiTasks, getAiTasks)
}

export function isAiTaskActive(task: AiTask) {
  return task.status === 'queued' || task.status === 'running'
}
