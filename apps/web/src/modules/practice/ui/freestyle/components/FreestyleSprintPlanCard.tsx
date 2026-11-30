import { useState } from 'react'
import { Check, ChevronDown, ChevronUp, RefreshCw } from 'lucide-react'
import type { FreestyleSprintPlanResponse } from '@/modules/practice/ui/freestyle/api/freestyleApi'
import { cn } from '@/shared/lib/utils'

interface FreestyleSprintPlanCardProps {
  plan: FreestyleSprintPlanResponse | null
  loading?: boolean
  rebalancing?: boolean
  error?: string
  onRetry: () => void
  onStartToday: () => void
  onRebalance: () => void
}

const PACE_BADGE: Record<FreestyleSprintPlanResponse['pace_status'], { label: string; className: string }> = {
  ahead: {
    label: '已超前',
    className: 'border-success/30 bg-success-soft text-success-strong',
  },
  on_track: {
    label: '进度正常',
    className: 'border-stage-line bg-surface-stage text-stage-glow',
  },
  behind: {
    label: '落后 · 需追赶',
    className: 'border-warning/35 bg-warning-soft text-warning-strong',
  },
}

function shortDate(iso: string): string {
  return iso.slice(5).replace('-', '/')
}

export function FreestyleSprintPlanCard({
  plan,
  loading = false,
  rebalancing = false,
  error = '',
  onRetry,
  onStartToday,
  onRebalance,
}: FreestyleSprintPlanCardProps) {
  const [scheduleOpen, setScheduleOpen] = useState(false)

  if (loading && !plan) {
    return (
      <section
        aria-label="新宫殿冲刺"
        aria-busy="true"
        className="rounded-xl border border-stage-line bg-surface-stage-raised p-5 text-ink-stage"
      >
        <p className="text-sm text-ink-stage-muted">正在加载新宫殿排期…</p>
      </section>
    )
  }

  if (!plan) {
    return error ? (
      <section role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-stage-line bg-surface-stage-raised p-5 text-ink-stage">
        <span className="text-sm">{error}</span>
        <button type="button" onClick={onRetry} className="text-sm text-stage-glow">重试</button>
      </section>
    ) : null
  }
  if (plan.total_palaces === 0 && plan.due_review_palaces.length === 0) return null

  const badge = PACE_BADGE[plan.pace_status]
  const progressPct = plan.total_questions > 0
    ? Math.min(100, Math.round((plan.attempted_questions / plan.total_questions) * 100))
    : 0
  const todayDay = plan.days.find((d) => d.is_today) ?? null
  const backlogCount = plan.backlog_palace_ids.length
  const newLaunchCount = plan.launch_palace_ids.length
  const dueReviewPalaces = plan.due_review_palaces
  const dueReviewCount = dueReviewPalaces.length
  const dueReviewQuestionCount = dueReviewPalaces.reduce((sum, p) => sum + p.question_count, 0)
  const combinedLaunchIds = plan.combined_launch_palace_ids
  const combinedCount = combinedLaunchIds.length

  return (
    <section
      aria-label="新宫殿冲刺"
      className="flex flex-col gap-3.5 rounded-xl border border-stage-line bg-surface-stage-raised p-5 text-ink-stage shadow-md"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h3 className="text-base font-semibold text-ink-stage">
            {shortDate(plan.target_date)} 新宫殿冲刺
          </h3>
          <span className={cn('rounded-md border px-2 py-0.5 text-xs font-medium', badge.className)}>
            {badge.label}
          </span>
        </div>
        <div className="flex items-center gap-3 text-xs tabular-nums text-ink-stage-muted">
          <span>
            {plan.completed_palaces}/{plan.total_palaces} 宫殿
          </span>
          <span>
            {plan.attempted_questions}/{plan.total_questions} 题
          </span>
          <span>余 {plan.days_remaining} 天</span>
        </div>
      </div>

      <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-stage">
        <div
          className="h-full rounded-full bg-stage-glow transition-[width] duration-300"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {todayDay ? (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between text-xs text-ink-stage-muted">
            <span>
              今日新宫殿（{todayDay.completed_palaces}/{todayDay.total_palaces} 宫 · {todayDay.attempted_questions}/{todayDay.total_questions} 题）
            </span>
            {backlogCount > 0 ? (
              <span className="text-warning-strong">另有往日未刷 {backlogCount} 宫</span>
            ) : null}
          </div>
          <div className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto pr-1">
            {todayDay.palaces.map((p) => (
              <span
                key={p.palace_id}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs',
                  p.completed
                    ? 'border-success/25 bg-success-soft text-success-strong'
                    : 'border-stage-line bg-surface-stage text-ink-stage',
                )}
              >
                {p.completed ? <Check className="size-3 shrink-0" /> : null}
                <span className="text-ink-stage-muted">{p.subject_name}</span>
                <span className="max-w-[11rem] truncate font-medium">{p.title}</span>
                <span className="tabular-nums text-ink-stage-muted">
                  {p.attempted_count}/{p.question_count}
                </span>
              </span>
            ))}
          </div>
        </div>
      ) : null}

      {dueReviewCount > 0 ? (
        <div className="flex flex-col gap-2 border-t border-stage-line pt-3">
          <div className="flex items-center justify-between text-xs text-ink-stage-muted">
            <span>今日待复习旧宫殿（{dueReviewCount} 宫 · {dueReviewQuestionCount} 题）</span>
          </div>
          <div className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto pr-1">
            {dueReviewPalaces.map((p) => (
              <span
                key={`due-${p.palace_id}`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-stage-line bg-surface-stage px-2.5 py-1 text-xs text-ink-stage"
              >
                <span className="text-ink-stage-muted">{p.subject_name}</span>
                <span className="max-w-[11rem] truncate font-medium">{p.title}</span>
                <span className="tabular-nums text-stage-glow">{p.question_count} 题</span>
              </span>
            ))}
          </div>
        </div>
      ) : null}

      {error ? <p role="alert" className="text-sm text-warning-strong">{error}</p> : null}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={combinedCount === 0}
            onClick={onStartToday}
            className="ma-pressable inline-flex h-10 items-center justify-center rounded-lg bg-stage-glow px-4 text-sm font-semibold text-stage shadow-sm hover:brightness-110 disabled:pointer-events-none disabled:opacity-40"
          >
            {combinedCount > 0
              ? `开始今日刷题（新 ${newLaunchCount} 宫 + 复习 ${dueReviewCount} 宫）`
              : '今日已全部刷完'}
          </button>
          <button
            type="button"
            disabled={rebalancing}
            onClick={onRebalance}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-stage-line bg-surface-stage px-3 text-xs font-medium text-ink-stage hover:border-stage-line-strong disabled:opacity-40"
          >
            <RefreshCw className={cn('size-3.5', rebalancing && 'animate-spin')} />
            重排剩余
          </button>
        </div>

        <button
          type="button"
          aria-expanded={scheduleOpen}
          onClick={() => setScheduleOpen((v) => !v)}
          className="inline-flex items-center gap-1 text-xs text-ink-stage-muted hover:text-ink-stage"
        >
          <span>{plan.days.length} 天排期</span>
          {scheduleOpen ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
        </button>
      </div>

      {scheduleOpen ? (
        <div className="grid max-h-56 grid-cols-1 gap-1.5 overflow-y-auto border-t border-stage-line pt-3 sm:grid-cols-2">
          {plan.days.map((day) => (
            <div
              key={day.date}
              className={cn(
                'flex items-center justify-between rounded-lg border px-3 py-2 text-xs',
                day.is_today
                  ? 'border-stage-glow/50 bg-stage-glow/10 text-ink-stage'
                  : 'border-stage-line bg-surface-stage/70 text-ink-stage-muted',
              )}
            >
              <span className="font-medium tabular-nums">
                {shortDate(day.date)}
                {day.is_today ? ' · 今天' : ''}
              </span>
              <span className="tabular-nums">
                {day.completed_palaces}/{day.total_palaces} 宫 · {day.attempted_questions}/{day.total_questions} 题
              </span>
            </div>
          ))}
        </div>
      ) : null}
    </section>
  )
}
