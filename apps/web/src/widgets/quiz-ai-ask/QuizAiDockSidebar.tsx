import { MessageSquarePlus, PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { QuizAiHistoryList } from './QuizAiHistoryList'
import type { QuizAiThreadSummary } from './quizAiAskApi'

const HISTORY_COLLAPSED_KEY = 'memory_anki.quiz_ai_ask.history_collapsed.v1'

/** null = the learner has never chosen: decided by screen width (see QuizAiAskPanel). */
export function readHistoryCollapsed(): boolean | null {
  try {
    const value = window.localStorage.getItem(HISTORY_COLLAPSED_KEY)
    return value == null ? null : value === '1'
  } catch {
    return null
  }
}

export function writeHistoryCollapsed(value: boolean) {
  try {
    window.localStorage.setItem(HISTORY_COLLAPSED_KEY, value ? '1' : '0')
  } catch {
    // private mode: remembered for this session only
  }
}

/**
 * 电脑端 AI 问 左侧历史栏：常显，可收成一条窄栏（只剩展开和新对话两个按钮）。
 * 历史列表和手机端的历史页是同一个组件，只是这里始终可见。
 */
export function QuizAiDockSidebar({
  collapsed,
  onToggle,
  questionId,
  activeThreadId,
  refreshKey,
  canNew,
  onNew,
  onOpen,
  onDeleted,
}: {
  collapsed: boolean
  onToggle: () => void
  questionId: number | null
  activeThreadId: string | null
  refreshKey: unknown
  canNew: boolean
  onNew: () => void
  onOpen: (item: QuizAiThreadSummary) => void
  onDeleted: (threadIds: string[] | 'all') => void
}) {
  if (collapsed) {
    return (
      <aside aria-label="AI 问历史记录" className="flex w-[52px] shrink-0 flex-col items-center gap-2 border-r border-qf-border py-3">
        <button type="button" aria-label="展开历史记录" title="展开历史记录" onClick={onToggle} className="qf-icon-btn size-9">
          <PanelLeftOpen className="size-4" />
        </button>
        <button type="button" aria-label="新对话" title="新对话" disabled={!canNew} onClick={onNew} className="qf-icon-btn size-9">
          <MessageSquarePlus className="size-4" />
        </button>
      </aside>
    )
  }
  return (
    <aside aria-label="AI 问历史记录" className="flex w-[260px] shrink-0 flex-col border-r border-qf-border">
      <div className="flex shrink-0 items-center gap-1 px-3 pb-2 pt-3">
        <h3 className="min-w-0 flex-1 px-1 text-[13px] font-semibold text-qf-ink-strong">历史记录</h3>
        <button type="button" aria-label="新对话" title="新对话" disabled={!canNew} onClick={onNew} className="qf-icon-btn size-8">
          <MessageSquarePlus className="size-4" />
        </button>
        <button type="button" aria-label="收起历史记录" title="收起历史记录" onClick={onToggle} className="qf-icon-btn size-8">
          <PanelLeftClose className="size-4" />
        </button>
      </div>
      <QuizAiHistoryList
        questionId={questionId}
        activeThreadId={activeThreadId}
        refreshKey={refreshKey}
        onOpen={onOpen}
        onDeleted={onDeleted}
      />
    </aside>
  )
}
