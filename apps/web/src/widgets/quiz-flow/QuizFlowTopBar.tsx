import type { ReactNode, Ref } from 'react'
import { BookOpen, CloudOff, Crosshair, LoaderCircle, Settings2, X } from 'lucide-react'
import type { SyncState } from '@/modules/quiz-flow/public'
import { AiTaskCenterButton } from '@/shared/ai-tasks/AiTaskCenterButton'
import { QuizFlowCoins } from './QuizFlowCoins'
import { cn } from '@/shared/lib/utils'
import { PopMenu, useStageSlider, type PopMenuItem } from './QuizFlowMotion'

export type QuizStage = 'preview' | 'main' | 'remediation'

export interface MenuItem {
  label: string
  onSelect: () => void
  danger?: boolean
  disabled?: boolean
}

function Stage({ ref, active, onClick, children, tone }: { ref?: Ref<HTMLButtonElement>; active: boolean; onClick: () => void; children: ReactNode; tone: string }) {
  // 选中态的底色由外层滑块画，这里只换字色，切换时底色会滑过去。
  return (
    <button
      ref={ref}
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'relative z-[1] flex h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-semibold tabular-nums transition-colors duration-200 active:scale-95',
        active ? 'text-qf-ink' : 'text-qf-muted hover:text-qf-ink',
      )}
    >
      <span className={cn('size-1.5 rounded-full transition-transform duration-300', tone, active && 'scale-125')} />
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
  // 一切正常时只留一颗安静的小点，出问题才说话。
  return <span role="status" aria-label="已同步" title="作答已同步" className="size-1.5 shrink-0 rounded-full bg-qf-ok/60" />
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
  const slider = useStageSlider(stage)
  // 低频的「查看宫殿 / 做题配置」收进 ⋯，顶栏只留每题都可能用到的东西。
  const items: PopMenuItem[] = [
    { label: '查看宫殿', icon: <BookOpen className="size-4" />, onSelect: onLookup },
    { label: '做题配置', icon: <Settings2 className="size-4" />, onSelect: onSettings },
    ...menu,
  ]
  return (
    <header className="flex min-h-10 items-center gap-2">
      <h1 className="mr-1 shrink-0 font-serif text-lg font-semibold tracking-wide text-qf-ink-strong">刷题流</h1>
      <nav className="relative flex shrink-0 items-center gap-1 rounded-2xl bg-qf-glass p-1" aria-label="学习阶段">
        <span aria-hidden className="qf-m-slider rounded-xl bg-qf-elevated shadow-[inset_0_1px_0_var(--color-qf-highlight),0_6px_16px_-8px_var(--color-qf-shadow)]" style={slider.style} />
        <Stage ref={slider.register('preview')} active={stage === 'preview'} onClick={() => onStage('preview')} tone="bg-qf-sky">预习 {counts.preview}</Stage>
        <Stage ref={slider.register('main')} active={stage === 'main'} onClick={() => onStage('main')} tone="bg-qf-amber">真题 {counts.main}</Stage>
        <Stage ref={slider.register('remediation')} active={stage === 'remediation'} onClick={() => onStage('remediation')} tone="bg-qf-bad">补漏 {counts.remediation}</Stage>
      </nav>
      {scope ? <ScopeChip label={scope.label} scoped={!scope.all} onClear={() => onClearScope?.()} /> : null}
      <span className="min-w-0 flex-1" />
      <SyncChip sync={sync} pending={pending} />
      <QuizFlowCoins />
      <AiTaskCenterButton />
      {aiSlot}
      <PopMenu items={items} buttonClassName="qf-press flex size-9 items-center justify-center rounded-xl border border-qf-border text-qf-muted hover:text-qf-ink" />
    </header>
  )
}
