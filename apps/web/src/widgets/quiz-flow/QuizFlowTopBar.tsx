import { useEffect, useRef, useState, type ReactNode } from 'react'
import { BookOpen, CloudOff, Crosshair, LoaderCircle, MoreHorizontal, Settings2, X } from 'lucide-react'
import type { SyncState } from '@/modules/quiz-flow/public'
import { AiTaskCenterButton } from '@/shared/ai-tasks/AiTaskCenterButton'
import { QuizFlowCoins } from './QuizFlowCoins'
import { cn } from '@/shared/lib/utils'

export type QuizStage = 'preview' | 'main' | 'remediation'

export interface MenuItem {
  label: string
  onSelect: () => void
  danger?: boolean
  disabled?: boolean
}

function Stage({ active, onClick, children, tone }: { active: boolean; onClick: () => void; children: ReactNode; tone: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'flex h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold transition',
        active ? 'bg-qf-elevated text-qf-ink shadow-[inset_0_1px_0_var(--color-qf-highlight),0_6px_16px_-8px_var(--color-qf-shadow)]' : 'text-qf-muted hover:bg-qf-glass-hover hover:text-qf-ink',
      )}
    >
      <span className={cn('size-1.5 rounded-full', tone)} />
      {children}
    </button>
  )
}

function SyncChip({ sync, pending }: { sync: SyncState; pending: number }) {
  if (sync === 'offline' || sync === 'error') {
    return (
      <span className="flex items-center gap-1 rounded-full bg-qf-bad/15 px-2 py-1 text-[11px] text-qf-bad" title="作答已存在本机，联网后自动补发">
        <CloudOff className="size-3" /> {pending} 条待送达
      </span>
    )
  }
  if (pending || sync === 'sending') {
    return (
      <span className="flex items-center gap-1 text-[11px] text-qf-faint">
        <LoaderCircle className="size-3 animate-spin" /> 同步中
      </span>
    )
  }
  return <span className="text-[11px] text-qf-faint">已同步</span>
}

/** 当前做题范围：预习、真题、补漏三段共用（右侧章节地图勾选）。 */
export function ScopeChip({ label, scoped, onClear, compact = false }: { label: string; scoped: boolean; onClear: () => void; compact?: boolean }) {
  return (
    <span
      data-testid="quiz-flow-scope-chip"
      title={scoped ? `预习、真题、补漏都只做：${label}` : '预习、真题、补漏覆盖本轮全部题目；在章节地图勾选可缩小范围'}
      className={cn(
        'flex h-8 min-w-0 items-center gap-1.5 rounded-full border pl-2.5 text-[11.5px]',
        scoped ? 'border-qf-amber/50 bg-qf-amber/10 pr-1 text-qf-amber' : 'border-qf-border pr-2.5 text-qf-muted',
        compact && 'h-7',
      )}
    >
      <Crosshair className="size-3.5 shrink-0" />
      <span className="shrink-0 text-qf-muted">范围</span>
      <span className={cn('min-w-0 truncate font-semibold', compact ? 'max-w-[52vw]' : 'max-w-[260px]')}>{label}</span>
      {scoped ? (
        <button type="button" aria-label="做全部题目" title="做全部题目" onClick={onClear} className="flex size-6 shrink-0 items-center justify-center rounded-full text-qf-amber hover:bg-qf-amber/20">
          <X className="size-3.5" />
        </button>
      ) : null}
    </span>
  )
}

export function QuizFlowTopBar({
  stage,
  onStage,
  counts,
  sync,
  pending,
  onLookup,
  onSettings,
  menu,
  scope,
  onClearScope,
  aiSlot,
}: {
  /** 「AI 问」 for the question on screen (真题 stage only). */
  aiSlot?: ReactNode
  scope?: { label: string; all: boolean } | null
  onClearScope?: () => void
  stage: QuizStage
  onStage: (stage: QuizStage) => void
  counts: { preview: string; main: string; remediation: string }
  sync: SyncState
  pending: number
  onLookup: () => void
  onSettings: () => void
  menu: MenuItem[]
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    if (!open) return
    const close = (event: PointerEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false)
    }
    window.addEventListener('pointerdown', close)
    return () => window.removeEventListener('pointerdown', close)
  }, [open])
  const iconButton = 'flex size-9 items-center justify-center rounded-xl border border-qf-border text-qf-muted transition hover:-translate-y-px hover:text-qf-ink'
  return (
    <header className="flex flex-wrap items-center gap-2">
      <h1 className="mr-1 font-serif text-lg font-semibold tracking-wide text-qf-ink-strong">刷题流</h1>
      <nav className="flex items-center gap-1 rounded-2xl bg-qf-glass p-1" aria-label="学习阶段">
        <Stage active={stage === 'preview'} onClick={() => onStage('preview')} tone="bg-qf-sky">预习 {counts.preview}</Stage>
        <Stage active={stage === 'main'} onClick={() => onStage('main')} tone="bg-qf-amber">真题 {counts.main}</Stage>
        <Stage active={stage === 'remediation'} onClick={() => onStage('remediation')} tone="bg-qf-bad">补漏 {counts.remediation}</Stage>
      </nav>
      {scope ? <ScopeChip label={scope.label} scoped={!scope.all} onClear={() => onClearScope?.()} /> : null}
      <span className="flex-1" />
      <SyncChip sync={sync} pending={pending} />
      <QuizFlowCoins />
      <AiTaskCenterButton />
      {aiSlot}
      <button type="button" aria-label="查看宫殿" onClick={onLookup} className={iconButton}>
        <BookOpen className="size-4" />
      </button>
      <button type="button" aria-label="做题配置" title="题单与做题配置" onClick={onSettings} className={iconButton}>
        <Settings2 className="size-4" />
      </button>
      <div ref={ref} className="relative">
        <button type="button" aria-label="更多操作" aria-expanded={open} onClick={() => setOpen((value) => !value)} className={iconButton}>
          <MoreHorizontal className="size-4" />
        </button>
        {open ? (
          <div role="menu" className="absolute right-0 top-11 z-50 min-w-[180px] rounded-2xl border border-qf-border-strong bg-qf-sheet p-1.5 shadow-[0_24px_60px_-20px_var(--color-qf-shadow)]">
            {menu.map((item) => (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                disabled={item.disabled}
                onClick={() => {
                  setOpen(false)
                  item.onSelect()
                }}
                className={cn(
                  'block w-full rounded-xl px-3 py-2 text-left text-[13px] transition disabled:opacity-40',
                  item.danger ? 'text-qf-bad hover:bg-qf-bad/10' : 'text-qf-ink-soft hover:bg-qf-glass-hover',
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </header>
  )
}
