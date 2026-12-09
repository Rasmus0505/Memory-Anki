import { useEffect, useRef, useState } from 'react'
import { Check, FileQuestion, LoaderCircle, Map as MapIcon, Plus, Search, StickyNote, X } from 'lucide-react'
import { cn } from '@/shared/lib/utils'
import {
  searchQuizAiContextPicker,
  type QuizAiContextPickerPalace,
  type QuizAiContextPickerQuestion,
} from './quizAiAskApi'
import type { ExtraPalaceRef, ExtraQuestionRef } from './quizAiAskStore'

type PickerTab = 'palace' | 'question' | 'note'

/**
 * 「+ 加参考」轻量选择器：
 * 电脑端弹在按钮上方，手机端居中弹层。不用打字直接推荐同章其他宫殿和本宫殿相关题，
 * 输入关键词即可全库搜索任意宫殿导图或题库题目，也可贴一段临时笔记。
 */
export function QuizAiContextPicker({
  palaceId,
  questionId,
  selectedPalaces,
  selectedQuestions,
  customNote,
  phone = false,
  disabled = false,
  onTogglePalace,
  onToggleQuestion,
  onCustomNoteChange,
}: {
  palaceId: number | null
  questionId: number | null
  selectedPalaces: readonly ExtraPalaceRef[]
  selectedQuestions: readonly ExtraQuestionRef[]
  customNote: string
  phone?: boolean
  disabled?: boolean
  onTogglePalace: (item: ExtraPalaceRef) => void
  onToggleQuestion: (item: ExtraQuestionRef) => void
  onCustomNoteChange: (value: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<PickerTab>('palace')
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(false)
  const [palaces, setPalaces] = useState<QuizAiContextPickerPalace[]>([])
  const [questions, setQuestions] = useState<QuizAiContextPickerQuestion[]>([])
  const [mode, setMode] = useState<'recommended' | 'search'>('recommended')
  const rootRef = useRef<HTMLDivElement | null>(null)
  const searchRef = useRef<HTMLInputElement | null>(null)

  const totalSelected = selectedPalaces.length + selectedQuestions.length + (customNote.trim() ? 1 : 0)

  useEffect(() => {
    if (!open) return undefined
    const onPointer = (event: PointerEvent) => {
      if (!phone && rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        setOpen(false)
      }
    }
    document.addEventListener('pointerdown', onPointer, true)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('pointerdown', onPointer, true)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [open, phone])

  useEffect(() => {
    if (!open || tab === 'note') return undefined
    let alive = true
    const delay = query.trim() ? 220 : 0
    const timer = window.setTimeout(() => {
      setLoading(true)
      void searchQuizAiContextPicker({
        palaceId,
        questionId,
        q: query.trim(),
        kind: tab,
        limit: 14,
      })
        .then((res) => {
          if (!alive) return
          setPalaces(res.palaces)
          setQuestions(res.questions)
          setMode(res.mode)
        })
        .catch(() => undefined)
        .finally(() => {
          if (alive) setLoading(false)
        })
    }, delay)
    return () => {
      alive = false
      window.clearTimeout(timer)
    }
  }, [open, tab, query, palaceId, questionId])

  useEffect(() => {
    if (open && tab !== 'note' && !phone) searchRef.current?.focus()
  }, [open, tab, phone])

  const selectedPalaceIds = new Set(selectedPalaces.map((p) => p.id))
  const selectedQuestionIds = new Set(selectedQuestions.map((q) => q.id))

  const body = (
    <div
      role="dialog"
      aria-label="添加参考上下文"
      className={cn(
        'flex flex-col overflow-hidden rounded-2xl border border-qf-border-strong bg-qf-sheet text-qf-ink shadow-2xl',
        phone
          ? 'max-h-[72vh] w-[min(24rem,calc(100vw-1.5rem))]'
          : 'absolute bottom-full left-0 z-20 mb-2 max-h-[26rem] w-[min(23rem,calc(100vw-2rem))]',
      )}
    >
      <div className="flex items-center justify-between border-b border-qf-border px-3 py-2">
        <div role="tablist" aria-label="参考类型" className="flex items-center gap-1">
          {([
            ['palace', '其他导图', MapIcon],
            ['question', '其他题目', FileQuestion],
            ['note', '贴笔记', StickyNote],
          ] as const).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={cn(
                'flex items-center gap-1 rounded-lg px-2.5 py-1 text-[12px] font-medium transition',
                tab === id ? 'bg-qf-elevated text-qf-ink-strong' : 'text-qf-muted hover:text-qf-ink',
              )}
            >
              <Icon className="size-3.5" />
              {label}
            </button>
          ))}
        </div>
        <button type="button" aria-label="关闭参考选择器" onClick={() => setOpen(false)} className="qf-icon-btn size-7">
          <X className="size-3.5" />
        </button>
      </div>

      {tab === 'note' ? (
        <div className="flex flex-col gap-2 p-3">
          <p className="text-[12px] text-qf-muted">贴一段教材原文、课堂笔记或对比资料，随下次提问一起发给 AI。</p>
          <textarea
            value={customNote}
            rows={5}
            maxLength={8000}
            onChange={(event) => onCustomNoteChange(event.target.value)}
            placeholder="例如：教材原话、笔记片段…"
            className="resize-none rounded-xl border border-qf-border bg-qf-glass px-3 py-2 text-[13.5px] leading-relaxed text-qf-ink-strong outline-none placeholder:text-qf-faint focus:border-qf-border-strong"
          />
          <div className="flex items-center justify-between text-[11.5px] text-qf-faint">
            <span>{customNote.trim().length} / 8000 字</span>
            {customNote.trim() ? (
              <button type="button" onClick={() => onCustomNoteChange('')} className="text-qf-muted hover:text-qf-bad">清空</button>
            ) : null}
          </div>
        </div>
      ) : (
        <>
          <div className="border-b border-qf-border px-3 py-2">
            <div className="flex items-center gap-2 rounded-xl border border-qf-border bg-qf-glass px-2.5 py-1.5">
              <Search className="size-3.5 shrink-0 text-qf-faint" />
              <input
                ref={searchRef}
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={tab === 'palace' ? '搜宫殿名或导图知识点…' : '搜题干、选项或解析关键词…'}
                className="min-w-0 flex-1 bg-transparent text-[13px] text-qf-ink-strong outline-none placeholder:text-qf-faint"
              />
              {loading ? <LoaderCircle className="size-3.5 shrink-0 animate-spin text-qf-sky" /> : null}
            </div>
          </div>

          <div className="qf-ai-scroll min-h-0 flex-1 overflow-y-auto p-2">
            <p className="px-1.5 pb-1 text-[11px] text-qf-faint">
              {mode === 'search'
                ? `搜索结果（点选加入本次对话）`
                : tab === 'palace'
                  ? '同章与同学科宫殿（可点选最多 5 座）'
                  : '本宫殿相关题目（优先显示错题，最多 6 题）'}
            </p>
            {tab === 'palace' ? (
              palaces.length ? (
                <ul className="flex flex-col gap-1">
                  {palaces.map((item) => {
                    const checked = selectedPalaceIds.has(item.id)
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => onTogglePalace({ id: item.id, title: item.title })}
                          className={cn(
                            'flex w-full items-start gap-2 rounded-xl px-2.5 py-2 text-left transition',
                            checked ? 'bg-qf-sky/15 text-qf-ink-strong' : 'hover:bg-qf-glass',
                          )}
                        >
                          <span className={cn('mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-[5px] border', checked ? 'border-qf-sky bg-qf-sky text-qf-ink-on-accent' : 'border-qf-border-strong')}>
                            {checked ? <Check className="size-3" strokeWidth={3} /> : null}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[13px] font-medium text-qf-ink-strong">{item.title}</span>
                            <span className="block truncate text-[11px] text-qf-faint">
                              {[item.subject, item.match_snippet || item.chapter].filter(Boolean).join(' · ')}
                            </span>
                          </span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              ) : !loading ? (
                <p className="py-6 text-center text-[12.5px] text-qf-faint">没找到匹配的宫殿导图</p>
              ) : null
            ) : questions.length ? (
              <ul className="flex flex-col gap-1">
                {questions.map((item) => {
                  const checked = selectedQuestionIds.has(item.id)
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => onToggleQuestion({ id: item.id, stem: item.stem })}
                        className={cn(
                          'flex w-full items-start gap-2 rounded-xl px-2.5 py-2 text-left transition',
                          checked ? 'bg-qf-sky/15 text-qf-ink-strong' : 'hover:bg-qf-glass',
                        )}
                      >
                        <span className={cn('mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-[5px] border', checked ? 'border-qf-sky bg-qf-sky text-qf-ink-on-accent' : 'border-qf-border-strong')}>
                          {checked ? <Check className="size-3" strokeWidth={3} /> : null}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="line-clamp-2 text-[12.5px] leading-snug text-qf-ink-strong">{item.stem}</span>
                          <span className="mt-0.5 flex items-center gap-1.5 text-[11px] text-qf-faint">
                            {item.wrong_before ? <span className="text-qf-bad">曾答错</span> : null}
                            <span className="truncate">{item.palace_title || item.subject}</span>
                          </span>
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            ) : !loading ? (
              <p className="py-6 text-center text-[12.5px] text-qf-faint">没找到匹配的题目</p>
            ) : null}
          </div>
        </>
      )}
    </div>
  )

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        type="button"
        disabled={disabled}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((v) => !v)}
        title="手动添加其他宫殿导图、其他题目或补充笔记作为参考"
        className={cn(
          'flex h-8 shrink-0 items-center gap-1 rounded-full border px-2.5 text-[12.5px] transition disabled:opacity-40',
          totalSelected > 0 || open
            ? 'border-qf-amber/50 bg-qf-amber/15 text-qf-ink-strong'
            : 'border-dashed border-qf-border-strong text-qf-muted hover:text-qf-ink',
        )}
      >
        <Plus className="size-3.5" />
        加参考
        {totalSelected > 0 ? (
          <span className="rounded-full bg-qf-amber px-1.5 text-[10.5px] font-semibold text-qf-ink-on-accent">{totalSelected}</span>
        ) : null}
      </button>
      {open ? (
        phone ? (
          <div className="fixed inset-0 z-[340] flex items-center justify-center bg-black/55 p-3" onClick={() => setOpen(false)}>
            <div onClick={(event) => event.stopPropagation()}>{body}</div>
          </div>
        ) : body
      ) : null}
    </div>
  )
}
