import { useEffect, useRef, useState } from 'react'
import { CheckCircle2, LoaderCircle, RotateCcw, Sparkles, XCircle } from 'lucide-react'
import { cn } from '@/shared/lib/utils'
import { clearFinishedAiTasks, isAiTaskActive, useAiTasks, type AiTask } from './aiTaskCenter'

function elapsed(task: AiTask) {
  const end = task.finishedAt ?? Date.now()
  const seconds = Math.max(0, Math.round((end - task.startedAt) / 1000))
  return seconds < 60 ? `${seconds} 秒` : `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`
}

function TaskRow({ task }: { task: AiTask }) {
  const active = isAiTaskActive(task)
  const icon = task.status === 'succeeded'
    ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-qf-ok" />
    : task.status === 'failed'
      ? <XCircle className="mt-0.5 size-4 shrink-0 text-qf-bad" />
      : <LoaderCircle className="mt-0.5 size-4 shrink-0 animate-spin text-qf-amber" />
  return (
    <li className="rounded-xl border border-qf-border bg-qf-glass p-3">
      <div className="flex items-start gap-2">
        {icon}
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-semibold text-qf-ink">{task.title}</p>
          {task.detail ? <p className="mt-0.5 text-xs text-qf-muted">{task.detail}</p> : null}
          {active && task.total ? (
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-qf-border">
              <div
                className="h-full rounded-full bg-qf-amber transition-[width]"
                style={{ width: `${Math.round(((task.done ?? 0) / task.total) * 100)}%` }}
              />
            </div>
          ) : null}
          {task.outcome ? <p className="mt-1 text-xs text-qf-ok">{task.outcome}</p> : null}
          {task.error ? <p className="mt-1 text-xs text-qf-bad">{task.error}</p> : null}
          <p className="mt-1 text-[11px] text-qf-faint">
            {task.status === 'queued' ? '排队中' : active ? `生成中 · ${elapsed(task)}` : `用时 ${elapsed(task)}`}
            {active && task.total ? ` · ${task.done ?? 0}/${task.total}` : ''}
          </p>
        </div>
      </div>
      {(task.retry && task.status === 'failed') || task.open || (task.cancel && active) ? (
        <div className="mt-2 flex justify-end gap-2">
          {task.cancel && active ? (
            <button type="button" onClick={task.cancel} className="rounded-lg px-2 py-1 text-xs text-qf-muted hover:bg-qf-glass-hover">停止</button>
          ) : null}
          {task.open ? (
            <button type="button" onClick={task.open} className="rounded-lg px-2 py-1 text-xs text-qf-sky hover:bg-qf-glass-hover">去看看</button>
          ) : null}
          {task.retry && task.status === 'failed' ? (
            <button
              type="button"
              onClick={task.retry}
              className="flex items-center gap-1 rounded-lg bg-qf-amber/90 px-2 py-1 text-xs font-semibold text-qf-ink-on-accent"
            >
              <RotateCcw className="size-3" /> 重试
            </button>
          ) : null}
        </div>
      ) : null}
    </li>
  )
}

/** 顶栏上的 AI 任务按钮：有任务在跑时转圈并显示数量，点开看每个任务的进度与结果。 */
export function AiTaskCenterButton({ className, compact = false, hideWhenIdle = false }: { className?: string; compact?: boolean; hideWhenIdle?: boolean }) {
  const tasks = useAiTasks()
  const [open, setOpen] = useState(false)
  const [, tick] = useState(0)
  const ref = useRef<HTMLDivElement | null>(null)
  const running = tasks.filter(isAiTaskActive).length
  const failed = tasks.filter((task) => task.status === 'failed').length
  useEffect(() => {
    if (!running) return
    const timer = window.setInterval(() => tick((value) => value + 1), 1000)
    return () => window.clearInterval(timer)
  }, [running])
  useEffect(() => {
    if (!open) return
    const onDown = (event: PointerEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false)
    }
    window.addEventListener('pointerdown', onDown)
    return () => window.removeEventListener('pointerdown', onDown)
  }, [open])
  // 窄屏顶栏寸土寸金：没有进行中或失败的任务时不占位（所有 hooks 已在上面调用）。
  if (hideWhenIdle && !running && !failed && !open) return null
  const tone = running
    ? 'border-qf-amber/50 bg-qf-amber/10 text-qf-amber'
    : failed
      ? 'border-qf-bad/50 text-qf-bad'
      : 'border-qf-border text-qf-muted hover:text-qf-ink'
  return (
    <div ref={ref} className={cn('relative', className)}>
      <button
        type="button"
        aria-label={running ? `AI 任务：${running} 个进行中` : 'AI 任务'}
        onClick={() => setOpen((value) => !value)}
        className={cn('flex h-9 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition hover:-translate-y-px', tone)}
      >
        {running ? <LoaderCircle className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
        {running ? `AI ${running}` : failed ? `失败 ${failed}` : compact ? null : 'AI'}
      </button>
      {open ? (
        <div className="absolute right-0 top-11 z-50 w-[340px] max-w-[90vw] max-sm:fixed max-sm:inset-x-2 max-sm:top-[calc(var(--safe-top)+3.25rem)] max-sm:w-auto max-sm:max-w-none rounded-2xl border border-qf-border-strong bg-qf-sheet p-3 shadow-[0_24px_60px_-20px_var(--color-qf-shadow)]">
          <div className="mb-2 flex items-center justify-between px-1">
            <span className="text-sm font-semibold text-qf-ink">AI 任务</span>
            {tasks.some((task) => !isAiTaskActive(task)) ? (
              <button type="button" onClick={clearFinishedAiTasks} className="text-xs text-qf-muted hover:text-qf-ink">清除已完成</button>
            ) : null}
          </div>
          {tasks.length ? (
            <ul className="max-h-[60vh] space-y-2 overflow-y-auto">
              {tasks.map((task) => <TaskRow key={task.id} task={task} />)}
            </ul>
          ) : (
            <p className="px-1 py-6 text-center text-xs text-qf-muted">还没有 AI 任务。答错后的自动补漏、简答点评都会出现在这里。</p>
          )}
        </div>
      ) : null}
    </div>
  )
}
