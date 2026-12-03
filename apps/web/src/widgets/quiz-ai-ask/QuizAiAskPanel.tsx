import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { ArrowUp, Check, ChevronDown, ChevronUp, ChevronsRight, CornerUpLeft, History, LoaderCircle, Map as MapIcon, MessageCircleQuestion, MessageSquarePlus, Square, X } from 'lucide-react'
import { cn } from '@/shared/lib/utils'
import { quickPromptsFor } from './quizAiAskContext'
import { QuizAiDockSidebar, readHistoryCollapsed, writeHistoryCollapsed } from './QuizAiDockSidebar'
import { QuizAiHistoryList } from './QuizAiHistoryList'
import { AssistantBubble, RunBubble, UserBubble, formatElapsed, runStatusLabel, useNow } from './QuizAiMessageView'
import {
  SHEET_MAX,
  SHEET_MIN,
  closeSheet,
  forgetThreads,
  openSheet,
  peekSheet,
  setQuizAiView,
  setSheetHeight,
  useQuizAiStore,
} from './quizAiAskStore'
import { useQuizAiAsk } from './useQuizAiAsk'
import { aiBlocksToPlainText } from './aiBlocks'
import { QuizAiChoiceMenu } from './QuizAiChoiceMenu'

const PHONE_QUERY = '(max-width: 1023px)'
/** Released below this share of the screen → fold into the small bar. */
const FOLD_AT = 0.2
const PEEK_PX = 60
/** Below this width the history rail starts folded, so the quiz keeps room to read. */
const WIDE_SCREEN = 1680
/** 电脑端右侧停靠面板的宽度（px）：可拖动左边界调整，记住学习者的选择。 */
const DOCK_KEY = 'memory_anki.quiz_ai_ask.dock_width.v1'
const DOCK_MIN = 420
/** 给做题区至少留这么宽，拖得再宽也不会把题目挤没。 */
const QUIZ_MIN_RESERVE = 520

function clampDock(px: number) {
  const max = Math.max(DOCK_MIN, window.innerWidth - QUIZ_MIN_RESERVE)
  return Math.round(Math.min(max, Math.max(DOCK_MIN, px)))
}

function defaultDock() {
  return clampDock(Math.min(840, Math.max(600, window.innerWidth * 0.4)))
}

function readDock(): number {
  try {
    const value = Number(window.localStorage.getItem(DOCK_KEY))
    return value > 0 ? clampDock(value) : defaultDock()
  } catch {
    return defaultDock()
  }
}

function writeDock(px: number) {
  try {
    window.localStorage.setItem(DOCK_KEY, String(px))
  } catch {
    // private mode: remembered for this session only
  }
}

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
 * Phone keyboards shrink the visual viewport but not the layout viewport: keep
 * the sheet's bottom edge on top of the keyboard and its height inside what is left.
 */
function useViewport() {
  const read = () => {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null
    const full = typeof window !== 'undefined' ? window.innerHeight : 800
    if (!vv) return { full, visible: full, keyboard: 0 }
    return { full, visible: vv.height, keyboard: Math.max(0, full - (vv.offsetTop + vv.height)) }
  }
  const [box, setBox] = useState(read)
  useEffect(() => {
    const vv = window.visualViewport
    const update = () => setBox(read())
    window.addEventListener('resize', update)
    vv?.addEventListener('resize', update)
    vv?.addEventListener('scroll', update)
    return () => {
      window.removeEventListener('resize', update)
      vv?.removeEventListener('resize', update)
      vv?.removeEventListener('scroll', update)
    }
  }, [])
  return box
}

/**
 * System Back (phone PWA) folds the raised sheet into its small bar instead of
 * leaving 刷题流. Returns `collapse(mode)` for the sheet's own buttons: it pops
 * the entry pushed on raise, and the popstate listener applies the mode.
 */
function useBackToFold(raised: boolean) {
  const pending = useRef<'peek' | 'closed'>('peek')
  const raisedRef = useRef(raised)
  raisedRef.current = raised
  useEffect(() => {
    if (!raised) return undefined
    pending.current = 'peek'
    if (!window.history.state?.quizAiAsk) window.history.pushState({ ...(window.history.state ?? {}), quizAiAsk: true }, '')
    const onPop = () => (pending.current === 'closed' ? closeSheet() : peekSheet())
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [raised])
  return useCallback((mode: 'peek' | 'closed') => {
    pending.current = mode
    // Only the raised sheet owns a history entry (and listens for its pop).
    if (raisedRef.current && window.history.state?.quizAiAsk) window.history.back()
    else if (mode === 'closed') closeSheet()
    else peekSheet()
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

/**
 * 「AI 问」。
 * 电脑端：右侧整高停靠，左边是常显的历史记录（可收成窄栏），右边是聊天；做题区域在左边让出宽度。
 * 手机端：屏幕底部抽屉，可拖高拖低，拖到底收成一条小bar，回答在后台继续。
 * Only 停止 stops a reply; folding or closing never does.
 */
export function QuizAiAskPanel() {
  const phone = useIsPhone()
  const viewport = useViewport()
  const sheet = useQuizAiStore((s) => s.sheet)
  const view = useQuizAiStore((s) => s.view)
  const heightShare = useQuizAiStore((s) => s.height)
  const ai = useQuizAiAsk()
  const target = ai.target
  const raised = sheet === 'open'
  const collapse = useBackToFold(raised)
  const [draft, setDraft] = useState('')
  const [dragPx, setDragPx] = useState<number | null>(null)
  const [historyCollapsed, setHistoryCollapsed] = useState(() => readHistoryCollapsed() ?? window.innerWidth < WIDE_SCREEN)
  const [dockPx, setDockPx] = useState(readDock)
  const dockDrag = useRef<{ startX: number; startW: number; w: number } | null>(null)
  // Clamped at read time too, so a narrower window never leaves the quiz squeezed.
  const dockW = clampDock(dockPx)
  const panelRef = useRef<HTMLElement | null>(null)
  const inputRef = useRef<HTMLTextAreaElement | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const stickToBottom = useRef(true)
  const drag = useRef<{ startY: number; startH: number; lastY: number; lastT: number; v: number; moved: boolean } | null>(null)
  const messages = ai.thread?.messages ?? []
  const prompts = quickPromptsFor(target, ai.includeMindmap && target?.palaceId != null)
  const hasPalace = target?.palaceId != null
  const run = ai.run
  const visibleMessages = run?.messageId != null ? messages.filter((m) => m.id !== run.messageId) : messages
  const lastIndex = visibleMessages.length - 1
  const lastMessage = visibleMessages[lastIndex]

  const maxPx = Math.max(PEEK_PX + 120, Math.min(viewport.visible - 8, viewport.full * SHEET_MAX))
  const openPx = Math.min(maxPx, Math.max(viewport.full * SHEET_MIN, viewport.full * heightShare))
  const heightPx = dragPx ?? (raised ? openPx : PEEK_PX)
  // The folded bar sits on top of the home indicator, so it grows by the safe area.
  const heightStyle = dragPx == null && !raised ? `calc(${PEEK_PX}px + env(safe-area-inset-bottom, 0px))` : heightPx

  // Phone quiz pages keep the folded bar's height free (QuizAiSheetSpacer), so the bar
  // never covers 下一题. Desktop has no bar: the dock takes width instead (below).
  useEffect(() => {
    const root = document.documentElement
    root.style.setProperty('--qf-ai-sheet-h', phone ? `${PEEK_PX}px` : '0px')
    return () => {
      root.style.removeProperty('--qf-ai-sheet-h')
    }
  }, [phone])

  // Desktop dock: the quiz page gives up this much width on the right while it is open.
  useEffect(() => {
    if (phone || !raised) return undefined
    const root = document.documentElement
    root.style.setProperty('--qf-ai-dock-w', `${dockW}px`)
    return () => {
      root.style.removeProperty('--qf-ai-dock-w')
    }
  }, [phone, raised, dockW])

  // Raised on desktop: the cursor goes to the input. Folded: give the keyboard
  // back to 刷题流 so its shortcuts (下一题 …) work again right away.
  useEffect(() => {
    if (raised && !phone) inputRef.current?.focus()
    if (!raised && panelRef.current?.contains(document.activeElement)) (document.activeElement as HTMLElement | null)?.blur()
  }, [raised, phone])

  const hasConversation = messages.length > 0 || run != null
  useLayoutEffect(() => {
    const el = scrollRef.current
    // Empty chat starts at the top (intro + quick prompts); a conversation follows its newest line.
    if (el && hasConversation && stickToBottom.current) el.scrollTop = el.scrollHeight
  }, [messages.length, run?.text, run?.thinking, view, ai.loadingThread, raised, hasConversation])

  useLayoutEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 168)}px`
  }, [draft, view, raised])

  const submit = useCallback(async (text: string) => {
    if (!text.trim() || ai.busy) return
    stickToBottom.current = true
    const previous = draft
    setDraft('')
    const ok = await ai.send(text)
    if (!ok) setDraft(previous || text)
  }, [ai, draft])

  // ─── drag to resize / fold (phone sheet) ────────────────────────────────
  const onDragStart = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest('button, a, input, textarea')) return
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { startY: event.clientY, startH: heightPx, lastY: event.clientY, lastT: performance.now(), v: 0, moved: false }
  }
  const onDragMove = (event: ReactPointerEvent<HTMLElement>) => {
    const d = drag.current
    if (!d) return
    const dy = event.clientY - d.startY
    if (!d.moved && Math.abs(dy) < 5) return
    d.moved = true
    const now = performance.now()
    d.v = (event.clientY - d.lastY) / Math.max(1, now - d.lastT)
    d.lastY = event.clientY
    d.lastT = now
    setDragPx(Math.min(maxPx, Math.max(PEEK_PX, d.startH - dy)))
  }
  const onDragEnd = () => {
    const d = drag.current
    drag.current = null
    if (!d) return
    const px = dragPx
    setDragPx(null)
    if (!d.moved || px == null) {
      if (!raised) openSheet()
      return
    }
    const share = px / viewport.full
    if (d.v > 0.9 || share < FOLD_AT) {
      if (raised) collapse('peek')
      return
    }
    setSheetHeight(d.v < -0.9 ? SHEET_MAX : share)
    if (!raised) openSheet()
  }
  const dragProps = { onPointerDown: onDragStart, onPointerMove: onDragMove, onPointerUp: onDragEnd, onPointerCancel: onDragEnd }

  // ─── desktop: drag the left edge to change the dock width ───────────────
  const setDock = (px: number) => {
    const next = clampDock(px)
    setDockPx(next)
    writeDock(next)
  }
  const onDockDragStart = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    dockDrag.current = { startX: event.clientX, startW: dockW, w: dockW }
  }
  const onDockDragMove = (event: ReactPointerEvent<HTMLElement>) => {
    const d = dockDrag.current
    if (!d) return
    d.w = clampDock(d.startW + (d.startX - event.clientX))
    setDockPx(d.w)
  }
  const onDockDragEnd = () => {
    const d = dockDrag.current
    dockDrag.current = null
    if (d) writeDock(d.w)
  }
  const onDockHandleKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    setDock(dockW + (event.key === 'ArrowLeft' ? 16 : -16))
  }

  /** Desktop: hide the dock. Phone: fold to the small bar. Either way a reply keeps running. */
  const hide = () => collapse(phone ? 'peek' : 'closed')

  const onKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    if (phone && view === 'history') setQuizAiView('chat')
    else hide()
  }

  const onInputKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    // Desktop: Enter sends, Shift+Enter breaks the line. Phone: the keyboard's
    // return key inserts a newline; the round send button sends.
    if (event.key === 'Enter' && !event.shiftKey && !phone && !event.nativeEvent.isComposing) {
      event.preventDefault()
      void submit(draft)
    }
  }

  const showErrorBox = ai.lastError && !ai.busy && !(lastMessage?.role === 'assistant' && lastMessage.status === 'error' && lastMessage.error === ai.lastError)

  // Desktop has no folded bar: a closed dock renders nothing (the 「AI 问」 button still shows running / unread).
  if (!phone && !raised) return null

  const chatBody = (
    <>
      {ai.foreignThread ? (
        <div className="mx-3 mb-1 flex shrink-0 items-center gap-2 rounded-xl bg-qf-glass px-3 py-1.5 text-[12px] text-qf-muted">
          <span className="min-w-0 flex-1 truncate">另一道题的对话 · {ai.thread?.question_stem || ai.thread?.title}</span>
          {target ? (
            <button type="button" onClick={() => void ai.backToCurrentQuestion()} className="flex shrink-0 items-center gap-1 text-qf-sky">
              <CornerUpLeft className="size-3.5" /> 问当前这题
            </button>
          ) : null}
        </div>
      ) : null}
      <div
        ref={scrollRef}
        onScroll={(event) => {
          const el = event.currentTarget
          stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48
        }}
        className={cn('qf-ai-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-3', !phone && 'pt-1')}
      >
        {visibleMessages.length === 0 && !ai.loadingThread && !run ? (
          <div className="flex flex-col gap-3 pt-1">
            <p className="text-[13px] leading-relaxed text-qf-muted">
              针对这道题问 AI，会带上题目、选项、答案解析和你的作答。
              {phone ? '等回答时可以把面板拖下去继续做题，答好了会提醒你。' : '可以继续在左边做题，答好了会提醒你。'}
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
          {visibleMessages.map((message, index) => (message.role === 'user' ? (
            <UserBubble
              key={message.id}
              message={message}
              busy={ai.busy}
              onEdit={ai.foreignThread ? undefined : (text) => ai.editAndResend(message.id, text)}
              onWithdraw={() => ai.withdraw(message.id)}
            />
          ) : (
            <AssistantBubble
              key={message.id}
              message={message}
              isLast={index === lastIndex}
              canAppend={ai.canAppend}
              appended={ai.appendedIds[message.id] != null}
              busy={ai.busy}
              onAppend={() => ai.appendToAnalysis(message)}
              onRetry={ai.retry}
            />
          )))}
          {run ? <RunBubble run={run} /> : null}
          {showErrorBox ? (
            <div className="whitespace-pre-wrap rounded-2xl border border-qf-bad/40 bg-qf-bad/10 px-3 py-2 text-[12.5px] leading-relaxed text-qf-ink">
              {ai.lastError}
              <Link to="/profile/ai" onClick={() => (phone ? peekSheet() : closeSheet())} className="ml-2 text-qf-sky underline-offset-2 hover:underline">去设置模型</Link>
            </div>
          ) : null}
        </div>
      </div>

      <footer className="shrink-0 border-t border-qf-border px-3 pt-2">
        <div className="flex pb-2">
          <QuizAiChoiceMenu disabled={ai.busy} />
        </div>
        {ai.foreignThread ? null : (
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
            {visibleMessages.length > 0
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
              window.setTimeout(() => {
                const el = scrollRef.current
                if (el && stickToBottom.current) el.scrollTop = el.scrollHeight
              }, 250)
            }}
            placeholder={visibleMessages.length ? '继续追问…' : '想问这道题什么？'}
            enterKeyHint={phone ? 'enter' : 'send'}
            className="max-h-[168px] min-h-11 min-w-0 flex-1 resize-none rounded-2xl border border-qf-border bg-qf-glass px-3.5 py-2.5 text-[15px] leading-relaxed text-qf-ink-strong outline-none placeholder:text-qf-faint focus:border-qf-border-strong"
          />
          {run ? (
            <button
              type="button"
              aria-label="停止生成"
              title="停止生成（收起或关闭面板不会停止）"
              disabled={run.stopping}
              onClick={() => void ai.stop()}
              className="flex size-11 shrink-0 items-center justify-center rounded-full bg-qf-elevated text-qf-ink disabled:opacity-50"
            >
              {run.stopping ? <LoaderCircle className="size-4 animate-spin" /> : <Square className="size-4 fill-current" />}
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
        {!phone ? <p className="px-1 pb-1 text-[11px] text-qf-faint">Enter 发送 · Shift+Enter 换行 · Esc 收起</p> : null}
      </footer>
    </>
  )

  const content = (
    <div
      className={cn(
        'qf-ink-scope pointer-events-none fixed z-[300] flex',
        phone ? 'inset-x-0 justify-center' : 'inset-y-0 right-0 justify-end',
      )}
      style={phone ? { bottom: viewport.keyboard } : undefined}
    >
      <section
        ref={panelRef}
        role="dialog"
        aria-modal="false"
        aria-label="AI 问"
        tabIndex={-1}
        data-quiz-shortcut-settings=""
        data-testid="quiz-ai-ask-panel"
        data-sheet={sheet}
        onKeyDown={onKeyDown}
        style={phone ? { height: heightStyle } : { width: dockW }}
        className={cn(
          'pointer-events-auto relative flex min-h-0 overflow-hidden bg-qf-sheet text-qf-ink outline-none',
          phone
            ? cn(
              'qf-ai-sheet w-full flex-col rounded-t-[22px] border border-b-0 border-qf-border-strong shadow-[0_-18px_50px_-24px_var(--color-qf-shadow)]',
              dragPx == null && 'qf-ai-sheet-settle',
              raised ? 'pb-[max(env(safe-area-inset-bottom,0px),0.5rem)]' : 'pb-[env(safe-area-inset-bottom,0px)]',
            )
            : 'qf-ai-dock h-full flex-row border-l border-qf-border-strong shadow-[-18px_0_50px_-24px_var(--color-qf-shadow)]',
        )}
      >
        {!phone ? (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="拖动调整 AI 问的宽度"
            aria-valuemin={DOCK_MIN}
            aria-valuenow={dockW}
            tabIndex={0}
            title="拖动调整宽度（双击恢复默认）"
            onPointerDown={onDockDragStart}
            onPointerMove={onDockDragMove}
            onPointerUp={onDockDragEnd}
            onPointerCancel={onDockDragEnd}
            onDoubleClick={() => setDock(defaultDock())}
            onKeyDown={onDockHandleKeyDown}
            className="group absolute inset-y-0 left-0 z-10 flex w-2 cursor-col-resize touch-none items-center justify-center outline-none"
          >
            <span className="h-12 w-0.5 rounded-full bg-qf-border-strong transition group-hover:bg-qf-amber group-focus-visible:bg-qf-amber" />
          </div>
        ) : null}
        {!phone ? (
          <>
            <QuizAiDockSidebar
              collapsed={historyCollapsed}
              onToggle={() => {
                const next = !historyCollapsed
                setHistoryCollapsed(next)
                writeHistoryCollapsed(next)
              }}
              questionId={target?.bankQuestionId ?? null}
              activeThreadId={ai.thread?.id ?? null}
              refreshKey={ai.questionThreads}
              canNew={!!ai.thread && !ai.busy}
              onNew={() => { ai.newThread(); inputRef.current?.focus() }}
              onOpen={(item) => {
                stickToBottom.current = true
                void ai.openThread(item.id)
              }}
              onDeleted={(ids) => {
                forgetThreads(ids)
                void ai.refreshQuestionThreads()
              }}
            />
            <div className="flex min-h-0 min-w-0 flex-1 flex-col">
              <header className="flex items-center gap-2 px-4 pb-2 pt-3">
                <MessageCircleQuestion className="size-4 shrink-0 text-qf-amber" />
                <div className="min-w-0 flex-1">
                  <h2 className="text-[15px] font-semibold text-qf-ink-strong">AI 问</h2>
                  {target && !ai.foreignThread ? (
                    <p className="truncate text-[11.5px] text-qf-faint">{`${target.palaceTitle ? `${target.palaceTitle} · ` : ''}${target.question.stem}`}</p>
                  ) : null}
                </div>
                <button type="button" aria-label="收起 AI 问" title={ai.busy ? '收起（回答会在后台继续，答好了会提醒）' : '收起'} onClick={hide} className="qf-icon-btn size-9">
                  <ChevronsRight className="size-4" />
                </button>
              </header>
              {chatBody}
            </div>
          </>
        ) : raised ? (
          <>
            <div {...dragProps} className="qf-ai-grab shrink-0 cursor-row-resize touch-none select-none" title="拖动调整高度，拖到底收起">
              <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-qf-border-strong" />
              <header className="flex items-center gap-1 px-3 pb-2 pt-1.5">
                <MessageCircleQuestion className="ml-1 size-4 shrink-0 text-qf-amber" />
                <div className="min-w-0 flex-1 px-1">
                  <h2 className="text-[15px] font-semibold text-qf-ink-strong">{view === 'history' ? 'AI 问答记录' : 'AI 问'}</h2>
                  {view === 'chat' && target && !ai.foreignThread ? (
                    <p className="truncate text-[11.5px] text-qf-faint">{`${target.palaceTitle ? `${target.palaceTitle} · ` : ''}${target.question.stem}`}</p>
                  ) : null}
                </div>
                {view === 'chat' ? (
                  <>
                    <button type="button" aria-label="历史记录" title="历史记录" onClick={() => setQuizAiView('history')} className="qf-icon-btn relative size-9">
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
                  <button type="button" onClick={() => setQuizAiView('chat')} className="rounded-xl px-3 py-2 text-[13px] text-qf-sky">返回对话</button>
                )}
                <button type="button" aria-label="收起 AI 问" title={ai.busy ? '收起（回答会在后台继续，答好了会提醒）' : '收起'} onClick={() => collapse('peek')} className="qf-icon-btn size-9">
                  <ChevronDown className="size-4" />
                </button>
                <button type="button" aria-label="关闭 AI 问" title={ai.busy ? '关闭（回答会在后台继续，答好了会提醒）' : '关闭'} onClick={() => collapse('closed')} className="qf-icon-btn size-9">
                  <X className="size-4" />
                </button>
              </header>
            </div>

            {view === 'history' ? (
              <QuizAiHistoryList
                questionId={target?.bankQuestionId ?? null}
                activeThreadId={ai.thread?.id ?? null}
                onOpen={(item) => {
                  setQuizAiView('chat')
                  stickToBottom.current = true
                  void ai.openThread(item.id)
                }}
                onDeleted={(ids) => {
                  forgetThreads(ids)
                  void ai.refreshQuestionThreads()
                }}
              />
            ) : chatBody}
          </>
        ) : (
          <PeekBar dragProps={dragProps} onClose={() => collapse('closed')} />
        )}
      </section>
    </div>
  )
  return createPortal(content, document.body)
}

/** One plain line of a markdown answer for the folded bar. */
function plainPreview(text: string, end: 'head' | 'tail' = 'head') {
  const plain = aiBlocksToPlainText(text).replace(/[【】]/g, ' ').replace(/[*_`#>|]+/g, '').replace(/\s+/g, ' ').trim()
  return end === 'tail' ? plain.slice(-80) : plain.slice(0, 80)
}

/** Folded sheet: one line that says what the AI is doing; tap or drag up to raise. */
function PeekBar({ dragProps, onClose }: { dragProps: Record<string, (event: ReactPointerEvent<HTMLElement>) => void>; onClose: () => void }) {
  const ai = useQuizAiAsk()
  const run = ai.run
  const now = useNow(run != null)
  const messages = ai.thread?.messages ?? []
  const lastReply = [...messages].reverse().find((m) => m.role === 'assistant')
  let title = 'AI 问'
  let detail = ai.target?.question.stem ?? ''
  let tone: 'busy' | 'ready' | 'bad' | 'idle' = 'idle'
  if (run) {
    tone = 'busy'
    title = `${runStatusLabel(run)} · ${formatElapsed(now - run.startedAt)}`
    detail = run.text ? plainPreview(run.text, 'tail') : '可以先去做下一题，答好了这里会提醒'
  } else if (ai.lastError) {
    tone = 'bad'
    title = '回答失败 · 上拉看原因'
    detail = ai.lastError.split('\n')[0]
  } else if (ai.unread && lastReply) {
    tone = 'ready'
    title = '回答好了 · 上拉查看'
    detail = plainPreview(lastReply.content)
  } else if (lastReply?.content) {
    detail = plainPreview(lastReply.content)
  }
  return (
    <div
      {...dragProps}
      role="button"
      tabIndex={0}
      aria-label="展开 AI 问"
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          openSheet()
        }
      }}
      className="flex h-full cursor-pointer touch-none select-none items-center gap-2.5 px-3"
    >
      <span className={cn('relative flex size-8 shrink-0 items-center justify-center rounded-full', tone === 'bad' ? 'bg-qf-bad/15 text-qf-bad' : 'bg-qf-amber/15 text-qf-amber')}>
        {tone === 'busy' ? <LoaderCircle className="size-4 animate-spin" /> : <MessageCircleQuestion className="size-4" />}
        {tone === 'ready' ? <span className="absolute -right-0.5 -top-0.5 size-2.5 rounded-full bg-qf-amber ring-2 ring-qf-sheet" /> : null}
      </span>
      <span className="min-w-0 flex-1">
        <span className={cn('block truncate text-[13px] font-semibold', tone === 'bad' ? 'text-qf-bad' : 'text-qf-ink-strong')}>
          {title}
          {ai.otherRuns ? <span className="ml-1.5 font-normal text-qf-faint">另有 {ai.otherRuns} 个在后台回答</span> : null}
        </span>
        <span className="block truncate text-[11.5px] text-qf-faint">{detail}</span>
      </span>
      {run ? (
        <button type="button" aria-label="停止生成" title="停止生成" disabled={run.stopping} onClick={() => void ai.stop()} className="qf-icon-btn size-9">
          {run.stopping ? <LoaderCircle className="size-4 animate-spin" /> : <Square className="size-3.5 fill-current" />}
        </button>
      ) : null}
      <button type="button" aria-label="展开 AI 问" onClick={() => openSheet()} className="qf-icon-btn size-9">
        <ChevronUp className="size-4" />
      </button>
      <button type="button" aria-label="关闭 AI 问" title={run ? '关闭（回答会在后台继续，答好了会提醒）' : '关闭'} onClick={onClose} className="qf-icon-btn size-9">
        <X className="size-4" />
      </button>
    </div>
  )
}
