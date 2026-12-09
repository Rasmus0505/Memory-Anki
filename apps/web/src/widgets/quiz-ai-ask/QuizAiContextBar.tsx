import type { ReactNode } from 'react'
import { Check, Map as MapIcon, Sparkles, X } from 'lucide-react'
import { cn } from '@/shared/lib/utils'
import type { QuizAiQuickPrompt } from './quizAiAskContext'
import type { ExtraPalaceRef, ExtraQuestionRef } from './quizAiAskTypes'

function ContextToggle({
  on,
  disabled,
  onClick,
  icon,
  children,
  title,
  ariaLabel,
}: {
  on: boolean
  disabled?: boolean
  onClick: () => void
  icon: ReactNode
  children: ReactNode
  title?: string
  ariaLabel?: string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={ariaLabel}
      disabled={disabled}
      title={title}
      onClick={onClick}
      className={cn(
        'flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-[12.5px] transition disabled:opacity-40',
        on ? 'border-qf-sky/50 bg-qf-sky/15 text-qf-ink' : 'border-qf-border text-qf-muted hover:text-qf-ink',
      )}
    >
      <span className={cn('flex size-4 items-center justify-center rounded-[5px] border', on ? 'border-qf-sky bg-qf-sky text-qf-ink-on-accent' : 'border-qf-border-strong')}>
        {on ? <Check className="size-3" strokeWidth={3} /> : null}
      </span>
      {icon}
      {children}
    </button>
  )
}

/** 输入框上方的一行上下文开关与已选参考芯片（零多余占位）。 */
export function QuizAiContextBar({
  hasTarget,
  hasPalace,
  includeQuestion,
  includeMindmap,
  autoRecall,
  extraPalaces,
  extraQuestions,
  customNote,
  prompts,
  showPrompts,
  busy,
  onToggleQuestion,
  onToggleMindmap,
  onToggleAutoRecall,
  onRemovePalace,
  onRemoveQuestion,
  onClearNote,
  onPrompt,
}: {
  hasTarget: boolean
  hasPalace: boolean
  includeQuestion: boolean
  includeMindmap: boolean
  autoRecall: boolean
  extraPalaces: readonly ExtraPalaceRef[]
  extraQuestions: readonly ExtraQuestionRef[]
  customNote: string
  prompts: readonly QuizAiQuickPrompt[]
  showPrompts: boolean
  busy: boolean
  onToggleQuestion: () => void
  onToggleMindmap: () => void
  onToggleAutoRecall: () => void
  onRemovePalace: (item: ExtraPalaceRef) => void
  onRemoveQuestion: (item: ExtraQuestionRef) => void
  onClearNote: () => void
  onPrompt: (text: string) => void
}) {
  return (
    <div className="qf-no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-2">
      <ContextToggle
        on={includeQuestion}
        disabled={!hasTarget}
        onClick={onToggleQuestion}
        icon={null}
        ariaLabel="题目+选项"
        title="题干、选项、答案、解析和你的作答"
      >
        本题
      </ContextToggle>
      <ContextToggle
        on={includeMindmap && hasPalace}
        disabled={!hasPalace}
        onClick={onToggleMindmap}
        icon={<MapIcon className="size-3.5" />}
        ariaLabel="附带本宫殿导图"
        title={hasPalace ? '把这道题所属宫殿的整张导图一起发给 AI（会记住你的选择）' : '这道题没有所属宫殿'}
      >
        本宫殿
      </ContextToggle>
      <ContextToggle
        on={autoRecall}
        disabled={!hasTarget}
        onClick={onToggleAutoRecall}
        icon={<Sparkles className="size-3.5 text-qf-amber" />}
        ariaLabel="智能关联"
        title="提问时自动检索同学科其他宫殿导图与相关题库真题（跨章节对比、回忆之前做过的题）"
      >
        智能关联
      </ContextToggle>
      {extraPalaces.map((palace) => (
        <span key={`p-${palace.id}`} className="flex h-8 shrink-0 items-center gap-1 rounded-full border border-qf-amber/40 bg-qf-amber/10 pl-2.5 pr-1.5 text-[12px] text-qf-ink">
          <MapIcon className="size-3 text-qf-amber" />
          <span className="max-w-28 truncate">{palace.title}</span>
          <button type="button" aria-label={`移除 ${palace.title}`} onClick={() => onRemovePalace(palace)} className="rounded-full p-0.5 text-qf-muted hover:text-qf-ink">
            <X className="size-3" />
          </button>
        </span>
      ))}
      {extraQuestions.map((q) => (
        <span key={`q-${q.id}`} className="flex h-8 shrink-0 items-center gap-1 rounded-full border border-qf-amber/40 bg-qf-amber/10 pl-2.5 pr-1.5 text-[12px] text-qf-ink">
          <span className="max-w-28 truncate">题·{q.stem}</span>
          <button type="button" aria-label="移除参考题" onClick={() => onRemoveQuestion(q)} className="rounded-full p-0.5 text-qf-muted hover:text-qf-ink">
            <X className="size-3" />
          </button>
        </span>
      ))}
      {customNote.trim() ? (
        <span className="flex h-8 shrink-0 items-center gap-1 rounded-full border border-qf-amber/40 bg-qf-amber/10 pl-2.5 pr-1.5 text-[12px] text-qf-ink">
          笔记（{customNote.trim().length}字）
          <button type="button" aria-label="清空补充笔记" onClick={onClearNote} className="rounded-full p-0.5 text-qf-muted hover:text-qf-ink">
            <X className="size-3" />
          </button>
        </span>
      ) : null}
      {showPrompts
        ? prompts.slice(0, 4).map((prompt) => (
          <button
            key={prompt.label}
            type="button"
            disabled={busy}
            onClick={() => onPrompt(prompt.text)}
            className="h-8 shrink-0 rounded-full bg-qf-glass px-3 text-[12.5px] text-qf-muted transition hover:text-qf-ink disabled:opacity-40"
          >
            {prompt.label}
          </button>
        ))
        : null}
    </div>
  )
}
