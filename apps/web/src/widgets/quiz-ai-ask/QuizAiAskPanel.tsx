import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { ArrowUp, Check, History, Map as MapIcon, MessageCircleQuestion, MessageSquarePlus, Square, X } from 'lucide-react'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import { usePhoneOverlayLock } from '@/shared/lib/phoneOverlay'
import { cn } from '@/shared/lib/utils'
import { quickPromptsFor, type QuizAiAskTarget } from './quizAiAskContext'
import { QuizAiHistoryList } from './QuizAiHistoryList'
import { AssistantBubble, StreamingBubble, UserBubble } from './QuizAiMessageView'
import { useQuizAiAsk } from './useQuizAiAsk'

const PHONE_QUERY = '(max-width: 1023px)'

function useIsPhone() {
  const [phone, setPhone] = useState(() => typeof window !== 'undefined' && window.matchMedia(PHONE_QUERY).matches)
  useEffect(() => {
    const media = window.matchMedia(PHONE_QUERY)
    const update = () => setPhone(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  return phone
}

/**
 * Phone keyboards shrink the visual viewport but not the layout viewport: pin
 * the layer to the visual viewport so the input stays right above the keyboard.
 */
function useVisualViewportBox(active: boolean) {
  const [box, setBox] = useState<{ top: number; height: number } | null>(null)
  useEffect(() => {
    const vv = window.visualViewport
    if (!active || !vv) {
      setBox(null)
      return undefined
    }
    const update = () => setBox({ top: vv.offsetTop, height: vv.height })
    update()
    vv.addEventListener('resize', update)
    vv.addEventListener('scroll', update)
    return () => {
      vv.removeEventListener('resize', update)
      vv.removeEventListener('scroll', update)
    }
  }, [active])
  return box
}

/**
 * System Back (phone PWA) closes the panel first instead of leaving 刷题流.
 * Returns the close function the panel's own buttons use: it pops the entry it
 * pushed, and the popstate listener does the actual closing.
 */
function useBackToClose(onClose: () => void) {
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    window.history.pushState({ ...(window.history.state ?? {}), quizAiAsk: true }, '')
    const onPop = () => closeRef.current()
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  return useCallback(() => {
    if (window.history.state?.quizAiAsk) window.history.back()
    else closeRef.current()
  }, [])
}

function Toggle({ on, disabled, onClick, icon, children, title }: { on: boolean; disabled?: boolean; onClick: () => void; icon: React.ReactNode; children: React.ReactNode; title?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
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

export function QuizAiAskPanel({
  target,
  onClose,
  onQuestionUpdated,
}: {
  target: QuizAiAskTarget | null
  onClose: () => void
  onQuestionUpdated?: (question: PalaceQuizQuestion) => void
}) {
  const phone = useIsPhone()
  const viewport = useVisualViewportBox(phone)
  usePhoneOverlayLock(phone)
  const requestClose = useBackToClose(onClose)
  const ai = useQuizAiAsk({ open: true, target, onQuestionUpdated })
  const [view, setView] = useState<'chat' | 'history'>('chat')
  const [draft, setDraft] = useState('')
  const panelRef = useRef<HTMLElement | null>(null)
  const inputRef = useRef<HTMLTextAreaElement | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const stickToBottom = useRef(true)
  const messages = ai.thread?.messages ?? []
  const prompts = quickPromptsFor(target, ai.includeMindmap && target?.palaceId != null)
  const hasPalace = target?.palaceId != null

  // Keyboard focus lives inside the panel (data-quiz-shortcut-settings), so 做题
  // shortcuts such as Backspace = 删除本题 never fire while typing here.
  useEffect(() => {
    if (!phone) inputRef.current?.focus()
    else panelRef.current?.focus()
  }, [phone])

  useLayoutEffect(() => {
    const el = scrollRef.current
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight
  }, [messages.length, ai.streaming?.text, view, ai.loadingThread])

  // Auto-grow the textarea up to ~6 lines.
  useLayoutEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 168)}px`
  }, [draft, view])

  const submit = useCallback(async (text: string) => {
    if (!text.trim() || ai.busy) return
    stickToBottom.current = true
    const previous = draft
    setDraft('')
    const ok = await ai.send(text)
    if (!ok) setDraft(previous || text)
  }, [ai, draft])

  const onKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      if (ai.streaming) ai.stop()
      else if (view === 'history') setView('chat')
      else requestClose()
    }
  }

  const onInputKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    // Desktop: Enter sends, Shift+Enter breaks the line. Phone: the keyboard's
    // return key inserts a newline; the round send button sends.
    if (event.key === 'Enter' && !event.shiftKey && !phone && !event.nativeEvent.isComposing) {
      event.preventDefault()
      void submit(draft)
    }
  }

  const layerStyle = phone && viewport ? { top: viewport.top, height: viewport.height, bottom: 'auto' } : undefined
  const lastIndex = messages.length - 1

  const content = (
    <div
      className={cn('qf-ink-scope qf-phone-layer fixed inset-0 z-[300] flex bg-qf-scrim', phone ? 'flex-col justify-end' : 'justify-end')}
      style={layerStyle}
      onClick={requestClose}
      role="presentation"
    >
      <section
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="AI 问"
        tabIndex={-1}
        data-quiz-shortcut-settings=""
        data-testid="quiz-ai-ask-panel"
        onClick={(event) => event.stopPropagation()}
        onKeyDown={onKeyDown}
        className={cn(
          'qf-ai-panel flex min-h-0 flex-col bg-qf-sheet text-qf-ink outline-none',
          phone
            ? 'h-[94%] max-h-full w-full rounded-t-[24px] pb-[max(env(safe-area-inset-bottom,0px),0.5rem)]'
            : 'h-full w-[min(540px,100vw)] border-l border-qf-border-strong shadow-[-24px_0_60px_-30px_var(--color-qf-shadow)]',
        )}
      >
        {phone ? <div className="mx-auto mt-2 h-1 w-9 shrink-0 rounded-full bg-qf-border-strong" /> : null}
        <header className="flex shrink-0 items-center gap-1 px-3 pb-2 pt-2.5">
          <MessageCircleQuestion className="ml-1 size-4 shrink-0 text-qf-amber" />
          <div className="min-w-0 flex-1 px-1">
            <h2 className="text-[15px] font-semibold text-qf-ink-strong">{view === 'history' ? 'AI 问答记录' : 'AI 问'}</h2>
            {view === 'chat' ? (
              <p className="truncate text-[11.5px] text-qf-faint">
                {ai.foreignThread
                  ? `另一道题的对话 · ${ai.thread?.question_stem || ai.thread?.title || ''}`
                  : target ? `${target.palaceTitle ? `${target.palaceTitle} · ` : ''}${target.question.stem}` : ''}
              </p>
            ) : null}
          </div>
          {view === 'chat' ? (
            <>
              <button type="button" aria-label="历史记录" title="历史记录" onClick={() => setView('history')} className="qf-icon-btn relative size-9">
                <History className="size-4" />
                {ai.questionThreads.length > 1 ? (
                  <span className="absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-qf-amber px-1 text-[10px] font-semibold leading-4 text-qf-ink-on-accent">{ai.questionThreads.length}</span>
                ) : null}
              </button>
              <button type="button" aria-label="新对话" title="新对话" disabled={!ai.thread || ai.busy} onClick={() => { ai.newThread(); inputRef.current?.focus() }} className="qf-icon-btn size-9">
                <MessageSquarePlus className="size-4" />
              </button>
            </>
          ) : (
            <button type="button" onClick={() => setView('chat')} className="rounded-xl px-3 py-2 text-[13px] text-qf-sky">返回对话</button>
          )}
          <button type="button" aria-label="关闭 AI 问" onClick={requestClose} className="qf-icon-btn size-9">
            <X className="size-4" />
          </button>
        </header>

        {view === 'history' ? (
          <QuizAiHistoryList
            questionId={target?.bankQuestionId ?? null}
            activeThreadId={ai.thread?.id ?? null}
            onOpen={(item) => {
              setView('chat')
              stickToBottom.current = true
              void ai.openThread(item.id)
            }}
            onDeleted={(ids) => {
              if (ids === 'all' || (ai.thread && ids.includes(ai.thread.id))) ai.newThread()
              void ai.refreshQuestionThreads()
            }}
          />
        ) : (
          <>
            <div
              ref={scrollRef}
              onScroll={(event) => {
                const el = event.currentTarget
                stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48
              }}
              className="qf-ai-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-3"
            >
              {messages.length === 0 && !ai.loadingThread ? (
                <div className="flex flex-col gap-3 pt-2">
                  <p className="text-[13px] leading-relaxed text-qf-muted">
                    针对这道题问 AI。默认会把题目、选项、答案和解析、你的作答一起发过去；需要时打开「附带本宫殿导图」，让讲解对上你自己的笔记。
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {prompts.map((prompt) => (
                      <button
                        key={prompt.label}
                        type="button"
                        disabled={ai.busy || !target}
                        onClick={() => void submit(prompt.text)}
                        className="rounded-2xl border border-qf-border bg-qf-glass px-3 py-2.5 text-left text-[13px] text-qf-ink-soft transition hover:bg-qf-glass-hover active:scale-[0.98] disabled:opacity-40"
                      >
                        {prompt.label}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
              {ai.loadingThread ? <p className="py-6 text-center text-[13px] text-qf-muted">读取对话…</p> : null}
              <div className="flex flex-col gap-4 pt-1">
                {messages.map((message, index) => (message.role === 'user' ? (
                  <UserBubble key={message.id} message={message} />
                ) : (
                  <AssistantBubble
                    key={message.id}
                    message={message}
                    isLast={index === lastIndex}
                    canAppend={ai.canAppend}
                    appended={ai.appendedIds.has(message.id)}
                    busy={ai.busy}
                    onAppend={() => ai.appendToAnalysis(message)}
                    onRetry={ai.retry}
                  />
                )))}
                {ai.streaming || ai.preparing ? <StreamingBubble text={ai.streaming?.text ?? ''} preparing={ai.preparing} /> : null}
                {ai.lastError && !ai.busy ? (
                  <div className="rounded-2xl border border-qf-bad/40 bg-qf-bad/10 px-3 py-2 text-[12.5px] text-qf-ink">
                    {ai.lastError}
                    <Link to="/profile/ai" onClick={onClose} className="ml-2 text-qf-sky underline-offset-2 hover:underline">去设置模型</Link>
                  </div>
                ) : null}
              </div>
            </div>

            <footer className="shrink-0 border-t border-qf-border px-3 pt-2">
              {ai.foreignThread ? (
                <p className="px-1 pb-2 text-[12px] text-qf-faint">这是另一道题的对话，继续追问会沿用当时发给 AI 的背景。</p>
              ) : (
                <div className="qf-no-scrollbar flex gap-1.5 overflow-x-auto pb-2">
                  <Toggle on={ai.includeQuestion} disabled={!target} onClick={() => ai.setIncludeQuestion((v) => !v)} icon={null} title="题干、选项、答案、解析和你的作答">
                    题目+选项
                  </Toggle>
                  <Toggle
                    on={ai.includeMindmap && hasPalace}
                    disabled={!hasPalace}
                    onClick={() => ai.setIncludeMindmap((v) => !v)}
                    icon={<MapIcon className="size-3.5" />}
                    title={hasPalace ? '把这道题所属宫殿的整张导图一起发给 AI（会记住你的选择）' : '这道题没有所属宫殿'}
                  >
                    附带本宫殿导图
                  </Toggle>
                  {messages.length > 0
                    ? prompts.slice(0, 4).map((prompt) => (
                      <button key={prompt.label} type="button" disabled={ai.busy} onClick={() => void submit(prompt.text)} className="h-8 shrink-0 rounded-full bg-qf-glass px-3 text-[12.5px] text-qf-muted transition hover:text-qf-ink disabled:opacity-40">
                        {prompt.label}
                      </button>
                    ))
                    : null}
                </div>
              )}
              <div className="flex items-end gap-2 pb-1">
                <textarea
                  ref={inputRef}
                  value={draft}
                  rows={1}
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={onInputKeyDown}
                  onFocus={() => {
                    // Phone keyboard opening: keep the latest message in view.
                    window.setTimeout(() => {
                      const el = scrollRef.current
                      if (el && stickToBottom.current) el.scrollTop = el.scrollHeight
                    }, 250)
                  }}
                  placeholder={messages.length ? '继续追问…' : '想问这道题什么？'}
                  enterKeyHint={phone ? 'enter' : 'send'}
                  className="max-h-[168px] min-h-11 min-w-0 flex-1 resize-none rounded-2xl border border-qf-border bg-qf-glass px-3.5 py-2.5 text-[15px] leading-relaxed text-qf-ink-strong outline-none placeholder:text-qf-faint focus:border-qf-border-strong"
                />
                {ai.streaming ? (
                  <button type="button" aria-label="停止生成" onClick={ai.stop} className="flex size-11 shrink-0 items-center justify-center rounded-full bg-qf-elevated text-qf-ink">
                    <Square className="size-4 fill-current" />
                  </button>
                ) : (
                  <button
                    type="button"
                    aria-label="发送"
                    disabled={!draft.trim() || ai.busy}
                    onClick={() => void submit(draft)}
                    className="flex size-11 shrink-0 items-center justify-center rounded-full bg-qf-amber text-qf-ink-on-accent transition active:scale-95 disabled:bg-qf-glass disabled:text-qf-faint"
                  >
                    <ArrowUp className="size-5" strokeWidth={2.5} />
                  </button>
                )}
              </div>
              {!phone ? <p className="px-1 pb-1 text-[11px] text-qf-faint">Enter 发送 · Shift+Enter 换行 · Esc 关闭</p> : null}
            </footer>
          </>
        )}
      </section>
    </div>
  )
  return createPortal(content, document.body)
}
