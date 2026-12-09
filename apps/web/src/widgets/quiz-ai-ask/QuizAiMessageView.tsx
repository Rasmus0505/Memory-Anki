import { useEffect, useMemo, useState, type MouseEvent } from 'react'
import { AlertTriangle, BookOpenCheck, Check, ClipboardCopy, FilePlus2, GitCompareArrows, Lightbulb, ListChecks, CalendarRange, Table2, LoaderCircle, Map as MapIcon, Paperclip, Pencil, RotateCcw, Undo2, Sparkles, SquareCheckBig, Target, type LucideIcon } from 'lucide-react'
import { toast } from '@/shared/feedback/toast'
import { cn } from '@/shared/lib/utils'
import { renderAiMarkdown } from './aiMarkdown'
import { renderStructuredBody } from './AiBlockViews'
import { aiBlocksToPlainText, hasAiBlocks, parseAiBlocks, type AiBlockKind } from './aiBlocks'
import type { QuizAiMessage } from './quizAiAskApi'
import type { ReplyMeta, RunState } from './quizAiAskStore'

function openLinksOutside(event: MouseEvent<HTMLDivElement>) {
  const anchor = (event.target as HTMLElement).closest('a')
  if (!anchor?.href) return
  event.preventDefault()
  window.open(anchor.href, '_blank', 'noopener,noreferrer')
}

export function AiMarkdown({ text, streaming = false, className }: { text: string; streaming?: boolean; className?: string }) {
  const html = useMemo(() => renderAiMarkdown(text), [text])
  return (
    <div
      className={cn('qf-ai-md', streaming && 'qf-ai-md-streaming', className)}
      onClick={openLinksOutside}
      // Sanitized by DOMPurify in renderAiMarkdown.
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
}

const BLOCK_STYLE: Record<AiBlockKind, { icon: LucideIcon; accent: string; card: string }> = {
  conclusion: { icon: SquareCheckBig, accent: 'text-qf-ok-ink', card: 'border-qf-ok/45 bg-qf-ok/10' },
  options: { icon: ListChecks, accent: 'text-qf-sky', card: 'border-qf-border bg-qf-glass' },
  table: { icon: Table2, accent: 'text-qf-violet', card: 'border-qf-border bg-qf-glass' },
  timeline: { icon: CalendarRange, accent: 'text-qf-amber', card: 'border-qf-border bg-qf-glass' },
  points: { icon: BookOpenCheck, accent: 'text-qf-sky', card: 'border-qf-border bg-qf-glass' },
  wrong: { icon: Target, accent: 'text-qf-bad', card: 'border-qf-bad/40 bg-qf-bad/10' },
  compare: { icon: GitCompareArrows, accent: 'text-qf-violet', card: 'border-qf-border bg-qf-glass' },
  mindmap: { icon: MapIcon, accent: 'text-qf-sky', card: 'border-qf-border bg-qf-glass' },
  mnemonic: { icon: Lightbulb, accent: 'text-qf-amber', card: 'border-qf-amber/40 bg-qf-amber/10' },
  exam: { icon: Sparkles, accent: 'text-qf-gold-ink', card: 'border-qf-border bg-qf-glass' },
  warn: { icon: AlertTriangle, accent: 'text-qf-amber', card: 'border-qf-amber/45 bg-qf-amber/10' },
  other: { icon: Sparkles, accent: 'text-qf-muted', card: 'border-qf-border bg-qf-glass' },
}

const BODY_CLASS: Partial<Record<AiBlockKind, string>> = {
  conclusion: 'qf-ai-conclusion',
  mnemonic: 'qf-ai-mnemonic',
}

/** 按约定的块格式把回答渲染成卡片；没有块标记就当普通 Markdown。 */
export function AiAnswer({ text, streaming = false }: { text: string; streaming?: boolean }) {
  const segments = useMemo(() => parseAiBlocks(text), [text])
  if (!hasAiBlocks(segments)) return <AiMarkdown text={text} streaming={streaming} />
  return (
    <div className="flex flex-col gap-2" data-testid="quiz-ai-blocks">
      {segments.map((segment, index) => {
        if (segment.type === 'text') return <AiMarkdown key={index} text={segment.text} />
        const style = BLOCK_STYLE[segment.meta.kind]
        const Icon = style.icon
        const last = index === segments.length - 1
        return (
          <section key={index} className={cn('rounded-2xl border px-3 py-2.5', style.card)} data-block={segment.meta.kind}>
            <h4 className={cn('mb-1 flex items-center gap-1.5 text-[12px] font-semibold tracking-wide', style.accent)}>
              <Icon className="size-3.5" />
              {segment.meta.label}
            </h4>
            {segment.body ? (renderStructuredBody(segment.meta.kind, segment.body) ?? (
              <AiMarkdown text={segment.body} streaming={streaming && last && segment.open} className={BODY_CLASS[segment.meta.kind]} />
            )) : null}
          </section>
        )
      })}
    </div>
  )
}

/** 发出去的消息：复制、编辑重发、撤回（和它之后的回答一起撤掉），像 Claude 那样。 */
export function UserBubble({
  message,
  busy = false,
  onEdit,
  onWithdraw,
}: {
  message: QuizAiMessage
  busy?: boolean
  onEdit?: (text: string) => Promise<boolean>
  onWithdraw?: () => Promise<boolean>
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(message.content)
  const [confirming, setConfirming] = useState(false)
  // 还没拿到服务器编号（正在发送）的消息不能操作。
  const settled = message.id > 0 && !busy

  useEffect(() => {
    if (!confirming) return undefined
    const timer = window.setTimeout(() => setConfirming(false), 3500)
    return () => window.clearTimeout(timer)
  }, [confirming])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(message.content)
      toast.success('已复制')
    } catch {
      toast.error('当前环境不支持写入剪贴板')
    }
  }
  const submitEdit = async () => {
    const text = draft.trim()
    if (!text || !onEdit) return
    setEditing(false)
    if (text === message.content.trim()) return
    await onEdit(text)
  }

  return (
    <div className="group flex flex-col items-end gap-1">
      {message.attachments.length ? (
        <div className="flex flex-wrap justify-end gap-1">
          {message.attachments.map((item, idx) => (
            <span
              key={`${item.kind}-${item.label}-${idx}`}
              title={item.repeated ? '这段背景之前已经发给 AI，这次没有重复发送' : `${item.chars} 字`}
              className="flex items-center gap-1 rounded-full border border-qf-border bg-qf-glass px-2 py-0.5 text-[11px] text-qf-muted"
            >
              {item.kind === 'auto_recall' ? <Sparkles className="size-3 text-qf-amber" /> : <Paperclip className="size-3" />}
              {item.label}
              {item.repeated ? <span className="text-qf-faint">· 已在对话中</span> : null}
            </span>
          ))}
        </div>
      ) : null}
      {editing ? (
        <div className="flex w-full max-w-[94%] flex-col gap-1.5">
          <textarea
            autoFocus
            value={draft}
            rows={Math.min(8, Math.max(2, draft.split('\n').length))}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.stopPropagation()
                setEditing(false)
              } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                event.preventDefault()
                void submitEdit()
              }
            }}
            className="resize-none rounded-2xl border border-qf-border-strong bg-qf-glass px-3.5 py-2.5 text-[14px] leading-relaxed text-qf-ink-strong outline-none"
            aria-label="编辑消息"
          />
          <div className="flex items-center justify-end gap-2">
            <span className="mr-auto text-[11px] text-qf-faint">重发会撤掉这条之后的所有回答 · Ctrl+Enter 发送</span>
            <button type="button" onClick={() => { setEditing(false); setDraft(message.content) }} className="qf-ai-action">取消</button>
            <button type="button" disabled={!draft.trim()} onClick={() => void submitEdit()} className="rounded-full bg-qf-amber px-3 py-1 text-[12.5px] font-medium text-qf-ink-on-accent disabled:opacity-50">
              重新发送
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="max-w-[88%] whitespace-pre-wrap break-words rounded-[18px] rounded-br-md bg-qf-elevated px-3.5 py-2 text-[14px] leading-relaxed text-qf-ink-strong shadow-[inset_0_1px_0_var(--color-qf-highlight)]">
            {message.content}
          </div>
          <div className="flex items-center gap-0.5 text-[12px] text-qf-muted opacity-70 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
            <button type="button" onClick={() => void copy()} className="qf-ai-action" aria-label="复制这条消息">
              <ClipboardCopy className="size-3.5" /> 复制
            </button>
            {onEdit ? (
              <button type="button" disabled={!settled} onClick={() => { setDraft(message.content); setEditing(true) }} className="qf-ai-action" aria-label="编辑这条消息">
                <Pencil className="size-3.5" /> 编辑
              </button>
            ) : null}
            {onWithdraw ? (
              <button
                type="button"
                disabled={!settled}
                onClick={() => {
                  if (!confirming) setConfirming(true)
                  else void onWithdraw()
                }}
                className={cn('qf-ai-action', confirming && 'text-qf-bad')}
                aria-label="撤回这条消息"
                title="撤回这条消息和它之后的所有回答"
              >
                <Undo2 className="size-3.5" /> {confirming ? '再点一次确认' : '撤回'}
              </button>
            ) : null}
          </div>
        </>
      )}
    </div>
  )
}

const EFFORT_SHORT: Record<string, string> = {
  off: '思考关',
  low: '思考低',
  medium: '思考中',
  high: '思考高',
}

export function AssistantBubble({
  message,
  meta,
  isLast,
  canAppend,
  appended,
  busy,
  onAppend,
  onRetry,
}: {
  message: QuizAiMessage
  meta?: ReplyMeta
  isLast: boolean
  canAppend: boolean
  appended: boolean
  busy: boolean
  onAppend: () => Promise<void>
  onRetry: () => void
}) {
  const [appending, setAppending] = useState(false)
  const [showThinking, setShowThinking] = useState(false)
  const hasText = message.content.trim().length > 0
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(aiBlocksToPlainText(message.content))
      toast.success('已复制回答')
    } catch {
      toast.error('当前环境不支持写入剪贴板')
    }
  }
  const metaParts: string[] = []
  if (message.model) metaParts.push(message.model)
  if (meta?.effort && EFFORT_SHORT[meta.effort]) metaParts.push(EFFORT_SHORT[meta.effort])
  if (meta?.reasoningTokens && meta.reasoningTokens > 0) metaParts.push(`${meta.reasoningTokens} tok`)
  return (
    <div className="flex flex-col gap-1.5">
      {meta?.thinking ? (
        <div className="flex flex-col gap-1">
          <button
            type="button"
            onClick={() => setShowThinking((v) => !v)}
            className="self-start rounded-full border border-qf-border bg-qf-glass px-2.5 py-0.5 text-[11.5px] text-qf-muted transition hover:text-qf-ink"
          >
            {showThinking ? '收起思考过程' : `思考过程（${meta.thinking.length} 字）`}
          </button>
          {showThinking ? (
            <div className="max-h-48 overflow-y-auto whitespace-pre-wrap rounded-xl bg-qf-glass px-3 py-2 text-[12px] leading-relaxed text-qf-faint">
              {meta.thinking}
            </div>
          ) : null}
        </div>
      ) : null}
      {hasText ? <AiAnswer text={message.content} /> : null}
      {message.status === 'stopped' ? <p className="text-[12px] text-qf-amber">已停止{hasText ? '（以上是停止前生成的部分）' : ''}</p> : null}
      {message.status === 'streaming' ? <p className="text-[12px] text-qf-faint">这条回答没有完整收到（服务重启或生成中断了），可以点重试</p> : null}
      {message.status === 'error' ? (
        <p className="whitespace-pre-wrap rounded-xl border border-qf-bad/35 bg-qf-bad/10 px-3 py-2 text-[12.5px] leading-relaxed text-qf-ink">
          <span className="font-semibold text-qf-bad">回答失败：</span>{message.error || 'AI 回答失败'}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-1 text-[12px] text-qf-muted">
        {hasText ? (
          <button type="button" onClick={() => void copy()} className="qf-ai-action">
            <ClipboardCopy className="size-3.5" /> 复制
          </button>
        ) : null}
        {hasText && canAppend ? (
          <button
            type="button"
            disabled={appended || appending}
            onClick={() => {
              setAppending(true)
              void onAppend().finally(() => setAppending(false))
            }}
            className="qf-ai-action"
            title="把这段回答追加到本题解析末尾，以后做到这题能看到"
          >
            {appending ? <LoaderCircle className="size-3.5 animate-spin" /> : appended ? <Check className="size-3.5" /> : <FilePlus2 className="size-3.5" />}
            {appended ? '已追加到解析' : '追加到解析'}
          </button>
        ) : null}
        {isLast && !busy ? (
          <button type="button" onClick={onRetry} className="qf-ai-action">
            <RotateCcw className="size-3.5" /> {message.status === 'done' ? '重新回答' : '重试'}
          </button>
        ) : null}
        {metaParts.length ? <span className="ml-auto text-[11px] tabular-nums text-qf-faint">{metaParts.join(' · ')}</span> : null}
      </div>
    </div>
  )
}

export function useNow(active: boolean, intervalMs = 1000) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return undefined
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs)
    return () => window.clearInterval(timer)
  }, [active, intervalMs])
  return now
}

export function formatElapsed(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}分${String(seconds % 60).padStart(2, '0')}秒`
}

export function runStatusLabel(run: RunState) {
  if (run.stopping) return '正在停止'
  if (run.reconnecting) return '重新连接中'
  switch (run.stage) {
    case 'preparing': return '整理题目和导图'
    case 'connecting': return '等模型响应'
    case 'thinking': return 'AI 思考中'
    case 'switching': return '这条线路出错，换备用线路重试'
    case 'waiting_full': return '等整段回答'
    default: return 'AI 正在回答'
  }
}

/** Why the wait is long and what to do — shown under the spinner as time passes. */
function waitHint(run: RunState, elapsed: number) {
  if (run.reconnecting) return '和服务器的连接断了，正在重新连上；回答在服务器上继续生成，不会丢。'
  if (run.stage === 'waiting_full') return '这个中转站不支持流式输出，回答会一次性出现，需要多等一会儿。'
  if (run.stage === 'connecting' && elapsed > 90_000) return '模型很久都没有响应，可能是中转站拥堵；等满 180 秒还没动静会自动报错并说明原因。'
  if (elapsed > 15_000) return '可以把面板拖下去先做下一题，答好了底部会提醒你；只有点 ■ 才会停止。'
  return ''
}

/** The reply being generated: stage + timer, the model's thinking if it streams it, then the text. */
export function RunBubble({ run }: { run: RunState }) {
  const now = useNow(true)
  const [showThinking, setShowThinking] = useState(false)
  const elapsed = now - run.startedAt
  const hint = waitHint(run, elapsed)
  const status = (
    <div className="flex items-center gap-2 text-[12.5px] text-qf-muted">
      <LoaderCircle className="size-3.5 animate-spin text-qf-sky" />
      <span>{runStatusLabel(run)}</span>
      <span className="tabular-nums text-qf-faint">{formatElapsed(elapsed)}</span>
      {run.thinking ? (
        <button type="button" onClick={() => setShowThinking((v) => !v)} className="ml-auto text-[12px] text-qf-sky">
          {showThinking ? '收起思考过程' : `看思考过程（${run.thinking.length} 字）`}
        </button>
      ) : null}
    </div>
  )
  return (
    <div className="flex flex-col gap-1.5" data-testid="quiz-ai-run">
      {run.text ? <AiAnswer text={run.text} streaming /> : null}
      {status}
      {showThinking && run.thinking ? (
        <div className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded-xl bg-qf-glass px-3 py-2 text-[12px] leading-relaxed text-qf-faint">{run.thinking}</div>
      ) : null}
      {!run.text && hint ? <p className="text-[12px] leading-relaxed text-qf-faint">{hint}</p> : null}
    </div>
  )
}
