import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { getQuizFlowHistoryApi, type QuizFlowHistoryItem } from '@/modules/quiz-flow/public'

function day(iso: string | null) {
  if (!iso) return ''
  const date = new Date(iso)
  return `${date.getMonth() + 1}月${date.getDate()}日 ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

/** 历史战绩：每一轮做了多少、错了多少。 */
export function QuizFlowHistorySheet({ onClose }: { onClose: () => void }) {
  const [items, setItems] = useState<QuizFlowHistoryItem[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    getQuizFlowHistoryApi().then((response) => setItems(response.items)).catch((reason) => setError(reason instanceof Error ? reason.message : '读取失败'))
  }, [])
  return (
    <div className="qf-phone-layer qf-m-scrim fixed inset-0 z-[120] flex justify-end bg-qf-scrim" onClick={onClose} role="presentation">
      <div role="dialog" aria-label="历史战绩" onClick={(event) => event.stopPropagation()} style={{ paddingTop: 'var(--safe-top)', paddingBottom: 'var(--safe-bottom)' }} className="qf-m-drawer flex h-full w-full max-w-[420px] flex-col border-l border-qf-border bg-qf-sheet text-qf-ink">
        <header className="flex items-center justify-between px-5 py-4">
          <h2 className="text-base font-semibold">历史战绩与错题</h2>
          <button type="button" aria-label="关闭" onClick={onClose} className="rounded-lg p-2 text-qf-muted hover:bg-qf-glass-hover"><X className="size-4" /></button>
        </header>
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-5 pb-6">
          {error ? <p className="text-sm text-qf-bad">{error}</p> : null}
          {items == null && !error ? <p className="text-sm text-qf-muted">读取中…</p> : null}
          {items?.length === 0 ? <p className="text-sm text-qf-muted">还没有结束过的轮次。结束本轮后会出现在这里。</p> : null}
          {items?.map((item) => (
            <div key={item.round_id} className="rounded-2xl border border-qf-border bg-qf-glass p-3">
              <div className="flex items-baseline justify-between">
                <span className="text-sm font-semibold">{day(item.settled_at)}</span>
                <span className="text-xs text-qf-muted">{day(item.created_at)} 开始</span>
              </div>
              <div className="mt-1 text-xs text-qf-ink-soft">
                做了 {item.answered}/{item.total} 题 · <span className="text-qf-bad">错 {item.wrong_question_ids.length}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
