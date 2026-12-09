import { useEffect, useRef, useState } from 'react'
import { Brain, Check, ChevronUp } from 'lucide-react'
import { AI_EFFORT_OPTIONS, effortLabel } from '@/modules/settings/ui/profile/ai/AiEffortControl'
import { cn } from '@/shared/lib/utils'
import { refreshQuizAiSettings, useQuizAiChoice, type QuizAiStyle } from './quizAiChoice'

const STYLES: ReadonlyArray<{ id: QuizAiStyle; label: string; hint: string }> = [
  { id: 'concise', label: '简洁', hint: '直给结论，短平快' },
  { id: 'balanced', label: '自然', hint: '随问题深度自适应展开（推荐）' },
  { id: 'detailed', label: '讲透', hint: '逐项拆解、跨章对照、附抓手' },
]

/** 输入框旁的小按钮：点开就能换模型、思考程度、回答风格（和设置里的默认无关，只影响这台设备）。 */
export function QuizAiChoiceMenu({ disabled = false }: { disabled?: boolean }) {
  const ai = useQuizAiChoice()
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!open) return undefined
    void refreshQuizAiSettings()
    const close = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        setOpen(false)
      }
    }
    document.addEventListener('pointerdown', close, true)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('pointerdown', close, true)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [open])

  const routes = ai.settings?.routes ?? []
  if (!ai.settings || !routes.length) return null
  const label = ai.route ? ai.route.model : '模型'

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        title="换模型 / 思考程度 / 回答风格"
        className="flex h-8 max-w-full items-center gap-1.5 rounded-full bg-qf-glass px-3 text-[12.5px] text-qf-muted transition hover:text-qf-ink disabled:opacity-40"
      >
        <Brain className="size-3.5 shrink-0" />
        <span className="truncate">{label}</span>
        <span className="shrink-0 text-qf-faint">· 思考{effortLabel(ai.effort)}</span>
        <ChevronUp className={cn('size-3 shrink-0 transition-transform', !open && 'rotate-180')} />
      </button>
      {open ? (
        <div role="menu" className="absolute bottom-full left-0 z-10 mb-2 w-[min(20rem,calc(100vw-2rem))] rounded-2xl border border-qf-border-strong bg-qf-sheet p-2 shadow-xl">
          <p className="px-2 pb-1 pt-0.5 text-[11px] font-medium text-qf-faint">模型</p>
          <ul className="max-h-52 overflow-y-auto">
            {routes.map((route) => {
              const on = ai.route != null && route.provider_id === ai.route.provider_id && route.key_id === ai.route.key_id && route.model === ai.route.model
              return (
                <li key={`${route.provider_id}|${route.key_id}|${route.model}`}>
                  <button
                    type="button"
                    role="menuitemradio"
                    aria-checked={on}
                    onClick={() => ai.pickRoute(route)}
                    className={cn('flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[13.5px] hover:bg-qf-glass', on && 'bg-qf-glass')}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-qf-ink-strong">{route.model}</span>
                      <span className="block truncate text-[11px] text-qf-faint">
                        {route.provider_name}{route.key_name ? ` / ${route.key_name}` : ''}{route.is_default ? ' · 默认' : ''}
                      </span>
                    </span>
                    {on ? <Check className="size-4 shrink-0 text-qf-ok-ink" /> : null}
                  </button>
                </li>
              )
            })}
          </ul>
          <p className="px-2 pb-1 pt-2 text-[11px] font-medium text-qf-faint">思考程度</p>
          <div role="radiogroup" aria-label="思考程度" className="grid grid-cols-4 gap-1 px-1">
            {AI_EFFORT_OPTIONS.map((option) => (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={ai.effort === option.id}
                title={option.hint}
                onClick={() => ai.pickEffort(option.id)}
                className={cn('rounded-lg py-1.5 text-[13px] transition', ai.effort === option.id ? 'bg-qf-amber text-qf-ink-on-accent' : 'bg-qf-glass text-qf-muted hover:text-qf-ink')}
              >
                {option.label}
              </button>
            ))}
          </div>
          <p className="px-2 pb-1 pt-2 text-[11px] font-medium text-qf-faint">回答风格</p>
          <div role="radiogroup" aria-label="回答风格" className="grid grid-cols-3 gap-1 px-1 pb-1">
            {STYLES.map((option) => (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={ai.style === option.id}
                title={option.hint}
                onClick={() => ai.pickStyle(option.id)}
                className={cn('rounded-lg py-1.5 text-[13px] transition', ai.style === option.id ? 'bg-qf-amber text-qf-ink-on-accent' : 'bg-qf-glass text-qf-muted hover:text-qf-ink')}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  )
}
