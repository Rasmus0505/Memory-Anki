import { useEffect, type ReactNode } from 'react'
import {
  ArrowUpToLine,
  BookOpen,
  Copy,
  History,
  ListChecks,
  LoaderCircle,
  Pencil,
  RotateCcw,
  Settings2,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
  Zap,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import { useQuizAnswerMode, type QuizRuntimeState } from '@/modules/quiz/public'
import { QuizCopyQuestionsMenu } from '@/widgets/quiz-wrong-export/QuizCopyQuestionsMenu'

function PwaQuizBottomSheet({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean
  title: string
  onClose: () => void
  children: ReactNode
}) {
  useEffect(() => {
    if (!open) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      onClose()
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [onClose, open])

  if (!open) return null
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-[260] flex flex-col justify-end"
    >
      <div
        className="qf-sheet-scrim absolute inset-0"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="qf-sheet-panel relative z-10 flex max-h-[80dvh] flex-col rounded-t-[26px] pb-[max(env(safe-area-inset-bottom,0px),1rem)]">
        <div className="mx-auto mt-2.5 h-1 w-9 shrink-0 rounded-full bg-[var(--color-qf-border-strong)]" />
        <div className="flex shrink-0 items-center justify-between px-5 pb-2 pt-3">
          <h3 className="text-[14px] font-semibold text-[var(--color-qf-ink-strong)]">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭抽屉"
            className="qf-icon-btn size-8"
          >
            <X className="size-4" />
          </button>
        </div>
        <div className="qf-scroll-panel qf-no-scrollbar min-h-0 flex-1 px-4 pb-2 pt-1">
          {children}
        </div>
      </div>
    </div>
  )
}

export function PwaQuizJumpSheet({
  open,
  onClose,
  questions,
  questionStates,
  currentIndex,
  answeredCount,
  disabled,
  onSelect,
}: {
  open: boolean
  onClose: () => void
  questions: readonly PalaceQuizQuestion[]
  questionStates: Readonly<Record<number, QuizRuntimeState>>
  currentIndex: number
  answeredCount: number
  disabled?: boolean
  onSelect: (nextIndex: number) => void
}) {
  return (
    <PwaQuizBottomSheet
      open={open}
      title={`题目导航 · ${answeredCount}/${questions.length}`}
      onClose={onClose}
    >
      <div className="grid grid-cols-6 gap-2 py-2">
        {questions.map((question, itemIndex) => {
          const state = questionStates[question.id]
          const done = Boolean(state?.resolved)
          const wrong = done && state?.correct === false
          const marked = Boolean(question.marked)
          const active = itemIndex === currentIndex

          let borderColor = 'var(--color-qf-border)'
          let backgroundColor = 'var(--color-qf-glass)'
          let color = 'var(--color-qf-ink)'
          if (wrong) {
            borderColor = 'var(--color-qf-bad)'
            backgroundColor = 'color-mix(in srgb, var(--color-qf-bad) 20%, transparent)'
            color = 'var(--color-qf-bad)'
          } else if (marked) {
            borderColor = 'var(--color-qf-rose)'
            backgroundColor = 'color-mix(in srgb, var(--color-qf-rose) 20%, transparent)'
            color = 'var(--color-qf-rose)'
          } else if (done) {
            borderColor = 'color-mix(in srgb, var(--color-qf-ok) 55%, transparent)'
            backgroundColor = 'color-mix(in srgb, var(--color-qf-ok) 15%, transparent)'
            color = 'var(--color-qf-ok)'
          }
          if (active) {
            borderColor = 'var(--color-qf-sky)'
            backgroundColor = 'var(--color-qf-sky)'
            color = 'var(--color-qf-ink-on-accent)'
          }

          return (
            <button
              key={question.id}
              type="button"
              disabled={disabled}
              aria-current={active ? 'true' : undefined}
              onClick={() => {
                onSelect(itemIndex)
                onClose()
              }}
              className="flex h-10 items-center justify-center rounded-xl border font-mono text-[13px] font-semibold tabular-nums transition-transform active:scale-95 disabled:opacity-40"
              style={{ borderColor, backgroundColor, color }}
            >
              {itemIndex + 1}
            </button>
          )
        })}
      </div>
    </PwaQuizBottomSheet>
  )
}

function SheetActionRow({
  icon,
  label,
  trailing,
  danger = false,
  disabled = false,
  onClick,
}: {
  icon: ReactNode
  label: string
  trailing?: ReactNode
  danger?: boolean
  disabled?: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="flex min-h-12 w-full items-center justify-between gap-3 rounded-xl px-3 text-left text-[14px] font-medium transition-colors active:bg-[var(--color-qf-glass-hover)] disabled:opacity-35"
      style={{
        color: danger ? 'var(--color-qf-bad)' : 'var(--color-qf-ink)',
      }}
    >
      <span className="flex items-center gap-3">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[var(--color-qf-glass)]">
          {icon}
        </span>
        <span>{label}</span>
      </span>
      {trailing}
    </button>
  )
}

export function PwaQuizMoreSheet({
  open,
  onClose,
  isDirect,
  actionsDisabled,
  canEditCurrent,
  canDeleteCurrent = true,
  editingQuestion,
  showConfig = false,
  configDisabled = false,
  onToggleConfig,
  prioritizeWrong,
  onPrioritizeWrongChange,
  hasSyncRatings,
  canSyncRatings,
  autoSyncRatings = false,
  autoSyncingRatings = false,
  onAutoSyncRatingsChange,
  onOpenSyncRatings,
  lookupPalaceId,
  copyPalaceId,
  copyingOutline,
  onOpenPalace,
  onCopyOutline,
  onToggleEdit,
  onOpenPalaceSkip,
  onOpenClearProgress,
  onOpenDeleteConfirm,
  onOpenStatusSheet,
  onPreviewCurrentUnit,
  onOpenClearAi,
  pendingArchiveCount = 0,
  historyLabel,
  onOpenHistory,
  questions,
  currentQuestion,
  wrongQuestions,
  questionStates,
  presentation = 'embedded',
}: {
  open: boolean
  onClose: () => void
  isDirect: boolean
  actionsDisabled: boolean
  canEditCurrent: boolean
  canDeleteCurrent?: boolean
  editingQuestion: boolean
  showConfig?: boolean
  configDisabled?: boolean
  onToggleConfig?: () => void
  prioritizeWrong: boolean
  onPrioritizeWrongChange?: (enabled: boolean) => void
  hasSyncRatings: boolean
  canSyncRatings: boolean
  autoSyncRatings?: boolean
  autoSyncingRatings?: boolean
  onAutoSyncRatingsChange?: (enabled: boolean) => void
  onOpenSyncRatings: () => void
  lookupPalaceId: number | null
  copyPalaceId: number | null
  copyingOutline: boolean
  onOpenPalace: () => void
  onCopyOutline: (palaceId: number) => void
  onToggleEdit: () => void
  onOpenPalaceSkip: () => void
  onOpenClearProgress: () => void
  onOpenDeleteConfirm: () => void
  onOpenStatusSheet?: () => void
  onPreviewCurrentUnit?: () => void
  onOpenClearAi?: () => void
  pendingArchiveCount?: number
  historyLabel?: string
  onOpenHistory?: () => void
  questions: readonly PalaceQuizQuestion[]
  currentQuestion: PalaceQuizQuestion | null
  wrongQuestions: readonly PalaceQuizQuestion[]
  questionStates: Readonly<Record<number, QuizRuntimeState>>
  presentation?: 'page' | 'dialog' | 'embedded'
}) {
  const { mode: answerMode, updateMode: updateAnswerMode } = useQuizAnswerMode()
  return (
    <PwaQuizBottomSheet open={open} title="更多" onClose={onClose}>
      <div className="flex flex-col gap-1">
        {presentation === 'page' ? (
          <div className="mb-1 grid grid-cols-2 gap-1 border-b border-[var(--color-qf-border)] pb-2">
            <Link to="/freestyle/quiz" onClick={onClose} aria-current="page" className="qf-action-tile justify-center text-center">刷题流</Link>
            <Link to="/freestyle" onClick={onClose} className="qf-action-tile justify-center text-center">思维导图</Link>
            <Link to="/palaces" onClick={onClose} className="qf-action-tile justify-center text-center">知识</Link>
            <Link to="/english" onClick={onClose} className="qf-action-tile justify-center text-center">英语</Link>
            <Link to="/dashboard" onClick={onClose} className="qf-action-tile justify-center text-center">进度</Link>
          </div>
        ) : null}
        <SheetActionRow
          icon={<SlidersHorizontal className="size-4" />}
          label="选择题答题方式"
          trailing={
            <span
              className="rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold"
              style={{
                backgroundColor: answerMode === 'subjective'
                  ? 'color-mix(in srgb, var(--color-qf-variant) 22%, transparent)'
                  : 'color-mix(in srgb, var(--color-qf-sky) 22%, transparent)',
                color: answerMode === 'subjective' ? 'var(--color-qf-variant)' : 'var(--color-qf-sky)',
              }}
            >
              {answerMode === 'subjective' ? '主观' : '选择'}
            </span>
          }
          onClick={() => updateAnswerMode(answerMode === 'subjective' ? 'choice' : 'subjective')}
        />
        {onToggleConfig ? (
          <SheetActionRow
            icon={<Settings2 className="size-4" />}
            label={showConfig ? '返回做题' : '做题配置'}
            disabled={configDisabled}
            onClick={() => {
              onClose()
              onToggleConfig()
            }}
          />
        ) : null}
        {!isDirect && onPrioritizeWrongChange ? (
          <SheetActionRow
            icon={<ArrowUpToLine className="size-4" />}
            label="错题优先"
            disabled={actionsDisabled}
            trailing={
              <span
                className="rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold"
                style={{
                  backgroundColor: prioritizeWrong
                    ? 'color-mix(in srgb, var(--color-qf-sky) 22%, transparent)'
                    : 'var(--color-qf-glass)',
                  color: prioritizeWrong ? 'var(--color-qf-sky)' : 'var(--color-qf-muted)',
                }}
              >
                {prioritizeWrong ? '已开' : '未开'}
              </span>
            }
            onClick={() => onPrioritizeWrongChange(!prioritizeWrong)}
          />
        ) : null}

        {hasSyncRatings && onAutoSyncRatingsChange ? (
          <SheetActionRow
            icon={autoSyncingRatings ? <LoaderCircle className="size-4 animate-spin" /> : <Zap className="size-4" />}
            label="自动评分"
            disabled={actionsDisabled}
            trailing={
              <span
                className="rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold"
                style={{
                  backgroundColor: autoSyncRatings
                    ? 'color-mix(in srgb, var(--color-qf-sky) 22%, transparent)'
                    : 'var(--color-qf-glass)',
                  color: autoSyncRatings ? 'var(--color-qf-sky)' : 'var(--color-qf-muted)',
                }}
              >
                {autoSyncRatings ? '已开' : '未开'}
              </span>
            }
            onClick={() => onAutoSyncRatingsChange(!autoSyncRatings)}
          />
        ) : null}

        {hasSyncRatings ? (
          <SheetActionRow
            icon={<ListChecks className="size-4" />}
            label="同步评分到单元"
            disabled={actionsDisabled || !canSyncRatings}
            onClick={() => {
              onClose()
              onOpenSyncRatings()
            }}
          />
        ) : null}

        {onOpenStatusSheet ? (
          <SheetActionRow
            icon={<Sparkles className="size-4" />}
            label="本轮宫殿战况"
            disabled={actionsDisabled}
            onClick={() => {
              onClose()
              onOpenStatusSheet()
            }}
          />
        ) : null}

        {onPreviewCurrentUnit ? (
          <SheetActionRow
            icon={<BookOpen className="size-4" />}
            label="先预习本节"
            disabled={actionsDisabled}
            onClick={() => {
              onClose()
              onPreviewCurrentUnit()
            }}
          />
        ) : null}

        {onOpenClearAi ? (
          <SheetActionRow
            icon={<Trash2 className="size-4" />}
            label="一键清除 AI 题"
            disabled={actionsDisabled}
            onClick={() => {
              onClose()
              onOpenClearAi()
            }}
          />
        ) : null}

        <SheetActionRow
          icon={<BookOpen className="size-4" />}
          label="查看宫殿"
          disabled={actionsDisabled || lookupPalaceId == null}
          onClick={() => {
            onClose()
            onOpenPalace()
          }}
        />

        {canEditCurrent ? (
          <SheetActionRow
            icon={<Pencil className="size-4" />}
            label={editingQuestion ? '退出编辑' : '编辑本题'}
            onClick={() => {
              onClose()
              onToggleEdit()
            }}
          />
        ) : null}

        <div className="flex items-center justify-between gap-3 rounded-xl px-3 py-2">
          <span className="flex items-center gap-3 text-[14px] font-medium text-[var(--color-qf-ink)]">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[var(--color-qf-glass)]">
              <Copy className="size-4" />
            </span>
            <span>复制与导出</span>
          </span>
          <div className="qf-answer-theme">
            <QuizCopyQuestionsMenu
              questions={questions}
              currentQuestion={currentQuestion}
              wrongQuestions={wrongQuestions}
              questionStates={questionStates}
              fallbackPalaceId={copyPalaceId}
              actionsDisabled={actionsDisabled}
            />
          </div>
        </div>

        <SheetActionRow
          icon={<Copy className="size-4" />}
          label="复制导图"
          disabled={actionsDisabled || copyingOutline || copyPalaceId == null}
          onClick={() => {
            if (copyPalaceId == null) return
            onClose()
            onCopyOutline(copyPalaceId)
          }}
        />

        {!isDirect && onOpenHistory ? (
          <SheetActionRow
            icon={<History className="size-4" />}
            label={historyLabel ?? (pendingArchiveCount > 0 ? `历史战绩与错题（待攻坚 ${pendingArchiveCount}）` : '历史战绩与错题')}
            onClick={() => {
              onClose()
              onOpenHistory()
            }}
          />
        ) : null}

        {!isDirect ? (
          <SheetActionRow
            icon={<SkipForward className="size-4" />}
            label="移除本宫殿"
            disabled={actionsDisabled}
            onClick={() => {
              onClose()
              onOpenPalaceSkip()
            }}
          />
        ) : null}

        <SheetActionRow
          icon={<RotateCcw className="size-4" />}
          label="清除进度"
          danger
          disabled={actionsDisabled}
          onClick={() => {
            onClose()
            onOpenClearProgress()
          }}
        />

        <SheetActionRow
          icon={<Trash2 className="size-4" />}
          label="删除本题"
          danger
          disabled={!canDeleteCurrent || !currentQuestion || editingQuestion}
          onClick={() => {
            onClose()
            onOpenDeleteConfirm()
          }}
        />
      </div>
    </PwaQuizBottomSheet>
  )
}
