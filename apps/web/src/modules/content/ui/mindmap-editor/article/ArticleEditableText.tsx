import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react'
import { Check, Highlighter, X } from 'lucide-react'
import {
  hasHighlightMarkup,
  hasMindMapRichMarkup,
  highlightEntireNodeText,
  sanitizeMindMapRichHtml,
  serializeContentEditable,
  stripMindMapHtml,
  toggleHighlightOnDomSelection,
} from '@/shared/lib/mindmapRichText'
import { cn } from '@/shared/lib/utils'

const ENGLISH_WORD_SPLIT = /(\b[A-Za-z][A-Za-z'-]*\b)/g

interface ArticleEditableTextProps {
  nodeUid: string
  plainText: string
  storedText: string
  isRichText: boolean
  editing: boolean
  canEdit: boolean
  englishInteractionActive?: boolean
  onEnglishWordClick?: (word: string, event: ReactMouseEvent<HTMLElement>) => void
  onCommit: (nodeUid: string, nextText: string) => void
  onCancel: () => void
  onDraftChange?: (nodeUid: string, draftText: string) => void
  className?: string
}

function renderEnglishWords(
  text: string,
  onWordClick: (word: string, event: ReactMouseEvent<HTMLElement>) => void,
) {
  return String(text || '')
    .split(ENGLISH_WORD_SPLIT)
    .map((part, index) => {
      if (!part) return null
      if (/^[A-Za-z][A-Za-z'-]*$/.test(part)) {
        return (
          <span
            key={`${part}-${index}`}
            role="button"
            tabIndex={0}
            data-reading-word="true"
            className="mindmap-reading-word"
            onClick={(event) => {
              event.preventDefault()
              event.stopPropagation()
              onWordClick(part, event)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                event.stopPropagation()
              }
            }}
          >
            {part}
          </span>
        )
      }
      return <span key={`sep-${index}`}>{part}</span>
    })
}

export function ArticleEditableText({
  nodeUid,
  plainText,
  storedText,
  isRichText,
  editing,
  canEdit,
  englishInteractionActive = false,
  onEnglishWordClick,
  onCommit,
  onCancel,
  onDraftChange,
  className,
}: ArticleEditableTextProps) {
  const editableRef = useRef<HTMLDivElement | null>(null)
  const composingRef = useRef(false)
  const finishedRef = useRef(false)
  const [hasDomHighlight, setHasDomHighlight] = useState(
    () => hasHighlightMarkup(storedText),
  )

  useLayoutEffect(() => {
    if (!editing) return
    finishedRef.current = false
    const el = editableRef.current
    if (!el) return
    const source = storedText || plainText
    const rich = hasHighlightMarkup(source) || hasMindMapRichMarkup(source)
    if (rich) {
      el.innerHTML = sanitizeMindMapRichHtml(source)
    } else {
      el.textContent = stripMindMapHtml(source) || plainText
    }
    setHasDomHighlight(hasHighlightMarkup(el.innerHTML))
    el.focus()
    try {
      const range = document.createRange()
      range.selectNodeContents(el)
      range.collapse(false)
      const selection = window.getSelection()
      selection?.removeAllRanges()
      selection?.addRange(range)
    } catch {
      // Ignore caret placement errors in jsdom.
    }
  }, [editing, nodeUid, plainText, storedText])

  const commitCurrent = useCallback(() => {
    if (finishedRef.current) return
    finishedRef.current = true
    const el = editableRef.current
    if (!el) {
      onCancel()
      return
    }
    const serialized = serializeContentEditable(el)
    const cleanNext = serialized.trim()
    if (!cleanNext || stripMindMapHtml(cleanNext) === '') {
      onCancel()
      return
    }
    onCommit(nodeUid, cleanNext)
  }, [nodeUid, onCancel, onCommit])

  const cancelCurrent = useCallback(() => {
    if (finishedRef.current) return
    finishedRef.current = true
    onCancel()
  }, [onCancel])

  const handleToggleHighlight = useCallback(() => {
    const el = editableRef.current
    if (!el) return
    const changed = toggleHighlightOnDomSelection(el)
    if (!changed) {
      // No text range selected: toggle full-block yellow emphasis cleanly.
      const currentHtml = sanitizeMindMapRichHtml(el.innerHTML)
      if (hasHighlightMarkup(currentHtml)) {
        el.textContent = stripMindMapHtml(currentHtml)
      } else {
        const wrapped = highlightEntireNodeText(currentHtml || el.textContent || '')
        if (wrapped) el.innerHTML = wrapped
      }
    }
    const serialized = serializeContentEditable(el)
    setHasDomHighlight(hasHighlightMarkup(serialized))
    onDraftChange?.(nodeUid, serialized)
    el.focus()
  }, [nodeUid, onDraftChange])

  const handleKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (composingRef.current || event.nativeEvent.isComposing) return
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        cancelCurrent()
        return
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'h') {
        event.preventDefault()
        event.stopPropagation()
        handleToggleHighlight()
        return
      }
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault()
        event.stopPropagation()
        commitCurrent()
      }
    },
    [cancelCurrent, commitCurrent, handleToggleHighlight],
  )

  const handleInput = useCallback(() => {
    const el = editableRef.current
    if (!el) return
    const serialized = serializeContentEditable(el)
    setHasDomHighlight(hasHighlightMarkup(serialized))
    onDraftChange?.(nodeUid, serialized)
  }, [nodeUid, onDraftChange])

  useEffect(() => {
    if (!editing) {
      setHasDomHighlight(hasHighlightMarkup(storedText))
    }
  }, [editing, storedText])

  if (editing && canEdit) {
    return (
      <div
        className="relative min-w-0 flex-1"
        data-article-editing="true"
        onClick={(event) => event.stopPropagation()}
        onDoubleClick={(event) => event.stopPropagation()}
      >
        <div
          className="mb-1.5 inline-flex items-center gap-1 rounded-lg border border-border bg-popover px-1.5 py-1 text-xs text-popover-foreground shadow-[var(--shadow-popover)]"
          role="toolbar"
          aria-label="文字编辑工具"
        >
          <button
            type="button"
            onMouseDown={(event) => event.preventDefault()}
            onClick={handleToggleHighlight}
            title="涂/取消黄色重点 (Ctrl+H)"
            className={cn(
              'inline-flex h-6 items-center gap-1 rounded-md px-2 font-medium transition-colors',
              hasDomHighlight
                ? 'bg-warning-soft text-warning-strong'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground',
            )}
          >
            <Highlighter className="size-3.5" aria-hidden />
            <span>重点</span>
          </button>
          <div className="h-3.5 w-px bg-border" />
          <button
            type="button"
            onMouseDown={(event) => event.preventDefault()}
            onClick={commitCurrent}
            title="保存修改 (Enter)"
            className="inline-flex h-6 items-center gap-1 rounded-md bg-primary px-2 font-medium text-primary-foreground transition-colors hover:bg-primary-strong"
          >
            <Check className="size-3.5" aria-hidden />
            <span>完成</span>
          </button>
          <button
            type="button"
            onMouseDown={(event) => event.preventDefault()}
            onClick={cancelCurrent}
            title="取消编辑 (Esc)"
            className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <X className="size-3.5" aria-hidden />
          </button>
        </div>
        <div
          ref={editableRef}
          contentEditable
          suppressContentEditableWarning
          role="textbox"
          aria-label="编辑知识点文本"
          aria-multiline="true"
          data-testid={`article-editor-${nodeUid}`}
          onInput={handleInput}
          onKeyDown={handleKeyDown}
          onCompositionStart={() => {
            composingRef.current = true
          }}
          onCompositionEnd={() => {
            composingRef.current = false
          }}
          onBlur={() => {
            // Defer one tick so toolbar button clicks with preventDefault stay intact.
            window.setTimeout(() => {
              if (finishedRef.current) return
              if (document.activeElement === editableRef.current) return
              commitCurrent()
            }, 0)
          }}
          className={cn(
            'mindmap-rich-text min-h-[1.6em] w-full whitespace-pre-wrap break-words rounded-lg border border-primary/60 bg-background/90 px-2.5 py-1.5 text-foreground outline-none ring-2 ring-primary/20',
            className,
          )}
        />
      </div>
    )
  }

  if (englishInteractionActive && onEnglishWordClick && !isRichText) {
    return (
      <span className={cn('whitespace-pre-wrap break-words', className)}>
        {renderEnglishWords(plainText, onEnglishWordClick)}
      </span>
    )
  }

  if (isRichText) {
    const html = sanitizeMindMapRichHtml(storedText)
    return (
      <span
        className={cn('mindmap-rich-text whitespace-pre-wrap break-words', className)}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    )
  }

  return (
    <span className={cn('whitespace-pre-wrap break-words', className)}>
      {plainText}
    </span>
  )
}
