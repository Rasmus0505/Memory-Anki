import { useCallback, useEffect, useRef, useState } from 'react'
import { LoaderCircle, MessageSquareText, Search, Trash2 } from 'lucide-react'
import { appConfirm } from '@/shared/components/ui/native-dialog'
import { toast } from '@/shared/feedback/toast'
import { cn } from '@/shared/lib/utils'
import { deleteQuizAiThreads, listQuizAiThreads, type QuizAiThreadSummary } from './quizAiAskApi'

const PAGE = 30

export function formatAiTime(value: string | null) {
  if (!value) return ''
  const date = new Date(value.endsWith('Z') || value.includes('+') ? value : `${value}Z`)
  if (Number.isNaN(date.getTime())) return ''
  const now = new Date()
  const hm = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
  if (date.toDateString() === now.toDateString()) return `今天 ${hm}`
  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  if (date.toDateString() === yesterday.toDateString()) return `昨天 ${hm}`
  const md = `${date.getMonth() + 1}-${date.getDate()}`
  return date.getFullYear() === now.getFullYear() ? `${md} ${hm}` : `${date.getFullYear()}-${md}`
}

/**
 * 历史记录：本题 / 全部，可搜索（标题、题干、宫殿、对话内容），逐条删除或清空。
 * 删除是真删除（带确认），因为这是自己的问答草稿，不需要回收站。
 */
export function QuizAiHistoryList({
  questionId,
  activeThreadId,
  refreshKey,
  onOpen,
  onDeleted,
}: {
  questionId: number | null
  activeThreadId: string | null
  /** Changing value re-reads the list (e.g. after a reply finished and a thread was added). */
  refreshKey?: unknown
  onOpen: (thread: QuizAiThreadSummary) => void
  onDeleted: (threadIds: string[] | 'all') => void
}) {
  const [scope, setScope] = useState<'question' | 'all'>(questionId != null ? 'question' : 'all')
  const [query, setQuery] = useState('')
  const [items, setItems] = useState<QuizAiThreadSummary[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const seq = useRef(0)

  const load = useCallback(async (offset: number) => {
    const run = ++seq.current
    setLoading(true)
    try {
      const result = await listQuizAiThreads({
        questionId: scope === 'question' ? questionId : null,
        q: query,
        limit: PAGE,
        offset,
      })
      if (run !== seq.current) return
      setItems((current) => (offset ? [...current, ...result.items] : result.items))
      setTotal(result.total)
    } catch (error) {
      if (run === seq.current) toast.error(error instanceof Error ? error.message : '读取历史失败')
    } finally {
      if (run === seq.current) setLoading(false)
    }
  }, [query, questionId, scope])

  useEffect(() => {
    const timer = window.setTimeout(() => void load(0), query ? 250 : 0)
    return () => window.clearTimeout(timer)
  }, [load, query, refreshKey])

  const remove = async (item: QuizAiThreadSummary) => {
    const ok = await appConfirm(`删除这段对话？\n「${item.title || item.question_stem || '未命名'}」\n删除后不能恢复。`, {
      title: '删除对话', confirmText: '删除', tone: 'danger',
    })
    if (!ok) return
    try {
      await deleteQuizAiThreads({ threadIds: [item.id] })
      setItems((current) => current.filter((row) => row.id !== item.id))
      setTotal((value) => Math.max(0, value - 1))
      onDeleted([item.id])
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '删除失败')
    }
  }

  const clear = async () => {
    const thisQuestion = scope === 'question' && questionId != null
    const ok = await appConfirm(
      thisQuestion ? `清空这道题的全部 ${total} 段 AI 对话？删除后不能恢复。` : `清空全部 ${total} 段 AI 对话（所有题目）？删除后不能恢复。`,
      { title: '清空记录', confirmText: '清空', tone: 'danger' },
    )
    if (!ok) return
    try {
      const { deleted } = await deleteQuizAiThreads(thisQuestion ? { questionId } : { all: true })
      toast.success(`已删除 ${deleted} 段对话`)
      onDeleted(thisQuestion ? items.map((item) => item.id) : 'all')
      void load(0)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '清空失败')
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-col gap-2 px-4 pb-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-full bg-qf-glass p-0.5 text-[12.5px]">
            {questionId != null ? (
              <button type="button" aria-pressed={scope === 'question'} onClick={() => setScope('question')} className={cn('rounded-full px-3 py-1.5', scope === 'question' ? 'bg-qf-elevated text-qf-ink' : 'text-qf-muted')}>本题</button>
            ) : null}
            <button type="button" aria-pressed={scope === 'all'} onClick={() => setScope('all')} className={cn('rounded-full px-3 py-1.5', scope === 'all' ? 'bg-qf-elevated text-qf-ink' : 'text-qf-muted')}>全部题目</button>
          </div>
          <span className="text-[12px] tabular-nums text-qf-faint">{total} 段</span>
          <span className="flex-1" />
          {total > 0 ? (
            <button type="button" onClick={() => void clear()} className="rounded-lg px-2 py-1 text-[12px] text-qf-bad hover:bg-qf-bad/10">
              {scope === 'question' && questionId != null ? '清空本题' : '清空全部'}
            </button>
          ) : null}
        </div>
        <label className="flex h-10 items-center gap-2 rounded-xl border border-qf-border bg-qf-glass px-3 text-qf-muted focus-within:border-qf-border-strong">
          <Search className="size-4 shrink-0" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索问题、题干、宫殿或回答内容"
            className="min-w-0 flex-1 bg-transparent text-[14px] text-qf-ink outline-none placeholder:text-qf-faint"
          />
        </label>
      </div>
      <div className="qf-ai-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-3">
        {items.length === 0 && !loading ? (
          <div className="flex flex-col items-center gap-2 py-14 text-center text-[13px] text-qf-muted">
            <MessageSquareText className="size-6 text-qf-faint" />
            {query ? '没有找到匹配的对话' : scope === 'question' ? '这道题还没有问过 AI' : '还没有 AI 问答记录'}
          </div>
        ) : null}
        <ul className="flex flex-col gap-1.5">
          {items.map((item) => (
            <li key={item.id} className="group relative">
              <button
                type="button"
                onClick={() => onOpen(item)}
                className={cn(
                  'flex w-full flex-col gap-1 rounded-2xl border px-3.5 py-2.5 pr-11 text-left transition',
                  item.id === activeThreadId ? 'border-qf-amber/50 bg-qf-amber/10' : 'border-qf-border bg-qf-glass hover:bg-qf-glass-hover',
                )}
              >
                <span className="line-clamp-2 text-[14px] font-medium text-qf-ink-strong">{item.title || '（未命名对话）'}</span>
                {item.question_stem ? <span className="line-clamp-1 text-[12px] text-qf-muted">题：{item.question_stem}</span> : null}
                {item.last_reply_preview ? <span className="line-clamp-2 text-[12px] text-qf-faint">{item.last_reply_preview}</span> : null}
                <span className="flex flex-wrap gap-x-2 text-[11px] tabular-nums text-qf-faint">
                  <span>{formatAiTime(item.updated_at)}</span>
                  {item.palace_title ? <span>· {item.palace_title}</span> : null}
                  <span>· {Math.ceil(item.message_count / 2)} 轮</span>
                </span>
              </button>
              <button
                type="button"
                aria-label="删除这段对话"
                onClick={() => void remove(item)}
                className="absolute right-1.5 top-1.5 flex size-9 items-center justify-center rounded-xl text-qf-faint hover:bg-qf-bad/10 hover:text-qf-bad"
              >
                <Trash2 className="size-4" />
              </button>
            </li>
          ))}
        </ul>
        {loading ? <div className="flex justify-center py-4"><LoaderCircle className="size-4 animate-spin text-qf-muted" /></div> : null}
        {!loading && items.length < total ? (
          <button type="button" onClick={() => void load(items.length)} className="mx-auto mt-2 block rounded-xl px-4 py-2 text-[13px] text-qf-sky">加载更多</button>
        ) : null}
      </div>
    </div>
  )
}
