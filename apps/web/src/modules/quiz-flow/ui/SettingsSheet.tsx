import type { ReactNode } from 'react'
import { X } from 'lucide-react'
import {
  QUIZ_TIMED_SECONDS_CHOICES,
  QuizShortcutSettingsSection,
  updateQuizFeelSettings,
  useQuizAnswerMode,
  useQuizFeelSettings,
} from '@/modules/quiz/public'
import { cn } from '@/shared/lib/utils'
import type { QuizFlowSession, QuizFlowSettings, QuizPoolSettings } from '../model/types'

function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T
  options: readonly { value: T; label: string; hint?: string }[]
  onChange: (value: T) => void
  label: string
}) {
  return (
    <div role="radiogroup" aria-label={label} className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          onClick={() => onChange(option.value)}
          className={cn(
            'rounded-xl border px-3 py-2 text-left transition',
            value === option.value
              ? 'border-qf-ok/60 bg-qf-ok/10 shadow-[inset_0_2px_6px_var(--color-qf-inset-dark)]'
              : 'border-qf-border bg-qf-glass hover:-translate-y-px hover:bg-qf-glass-hover',
          )}
        >
          <span className="block text-[13px] font-semibold text-qf-ink">{option.label}</span>
          {option.hint ? <span className="mt-0.5 block text-[11px] leading-snug text-qf-muted">{option.hint}</span> : null}
        </button>
      ))}
    </div>
  )
}

function Toggle({ on, onChange, label, hint }: { on: boolean; onChange: (on: boolean) => void; label: string; hint?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      className="flex w-full items-center gap-3 rounded-xl border border-qf-border bg-qf-glass px-3 py-2 text-left hover:bg-qf-glass-hover"
    >
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] font-semibold text-qf-ink">{label}</span>
        {hint ? <span className="block text-[11px] text-qf-muted">{hint}</span> : null}
      </span>
      <span className={cn('relative h-5 w-9 rounded-full transition', on ? 'bg-qf-ok' : 'bg-qf-border-strong')}>
        <span className={cn('absolute top-0.5 size-4 rounded-full bg-qf-ink-strong shadow transition', on ? 'left-[18px]' : 'left-0.5')} />
      </span>
    </button>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="text-xs font-semibold tracking-wide text-qf-muted">{title}</h3>
      {children}
    </section>
  )
}

/** 设置：每一项改了立即生效，没有「保存 / 取消」。关掉即可。 */
export function SettingsSheet({
  session,
  onChange,
  onClose,
}: {
  session: QuizFlowSession
  onChange: (patch: { quiz?: Partial<QuizPoolSettings>; flow?: Partial<QuizFlowSettings> }) => void
  onClose: () => void
}) {
  const { quiz, flow } = session.settings
  const answerMode = useQuizAnswerMode()
  const feel = useQuizFeelSettings()
  const kinds = new Set(quiz.kinds)
  const setKind = (kind: string, on: boolean) => {
    const next = new Set(kinds)
    if (on) next.add(kind)
    else next.delete(kind)
    if (!next.size) return
    onChange({ quiz: { kinds: [...next] } })
  }
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-qf-scrim" onClick={onClose} role="presentation">
      <div
        role="dialog"
        aria-label="做题设置"
        onClick={(event) => event.stopPropagation()}
        className="flex h-full w-full max-w-[440px] flex-col border-l border-qf-border bg-qf-sheet text-qf-ink shadow-[-20px_0_60px_-20px_var(--color-qf-shadow)]"
      >
        <header className="flex items-center justify-between px-5 py-4">
          <div>
            <h2 className="text-base font-semibold">做题设置</h2>
            <p className="text-xs text-qf-muted">改了立即生效</p>
          </div>
          <button type="button" aria-label="关闭设置" onClick={onClose} className="rounded-lg p-2 text-qf-muted hover:bg-qf-glass-hover hover:text-qf-ink">
            <X className="size-4" />
          </button>
        </header>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 pb-8">
          <Section title="出题范围">
            <Segmented
              label="出题范围"
              value={quiz.range_mode === 'whole_palace' ? 'whole_palace' : 'round_units'}
              onChange={(value) => onChange({ quiz: { range_mode: value === 'whole_palace' ? 'whole_palace' : '' } })}
              options={[
                { value: 'round_units', label: '本轮复习单元', hint: '只出单元及其根路径上的题' },
                { value: 'whole_palace', label: '整座宫殿', hint: '涉及宫殿的全部题' },
              ]}
            />
          </Section>
          <Section title="题型">
            <div className="grid grid-cols-2 gap-1.5">
              <Toggle on={kinds.has('objective')} onChange={(on) => setKind('objective', on)} label={`客观 ${session.kind_counts.objective}`} />
              <Toggle on={kinds.has('subjective')} onChange={(on) => setKind('subjective', on)} label={`主观 ${session.kind_counts.subjective}`} />
            </div>
            <Toggle on={quiz.include_ai} onChange={(on) => onChange({ quiz: { include_ai: on } })} label="包含已收录 AI 题" hint={`本范围有 ${session.ai_question_count} 道`} />
          </Section>
          <Section title="出题顺序">
            <Segmented
              label="出题顺序"
              value={quiz.quiz_scope === 'single_palace_random' ? 'single_palace_random' : 'cross_palace_random'}
              onChange={(value) => onChange({ quiz: { quiz_scope: value } })}
              options={[
                { value: 'cross_palace_random', label: '跨宫殿乱序' },
                { value: 'single_palace_random', label: '一宫做完再换' },
              ]}
            />
            <Segmented
              label="题型顺序"
              value={quiz.type_order as 'interleave' | 'objective_then_subjective' | 'subjective_then_objective'}
              onChange={(value) => onChange({ quiz: { type_order: value } })}
              options={[
                { value: 'interleave', label: '混排' },
                { value: 'objective_then_subjective', label: '先客观' },
                { value: 'subjective_then_objective', label: '先主观' },
              ]}
            />
          </Section>
          <Section title="选择题作答方式">
            <Segmented
              label="选择题作答方式"
              value={answerMode.mode}
              onChange={answerMode.updateMode}
              options={[
                { value: 'choice', label: '选选项' },
                { value: 'subjective', label: '先回忆再看选项' },
              ]}
            />
          </Section>
          <Section title="手感与奖励">
            <Toggle on={feel.rewards} onChange={(on) => updateQuizFeelSettings({ rewards: on })} label="连击庆祝与随机彩蛋" hint="连对 3 / 5 / 10… 题有庆祝；答对偶尔掉金豆、称号。不影响排期和统计" />
            <Toggle on={feel.timed} onChange={(on) => updateQuizFeelSettings({ timed: on })} label="限时速答" hint="真题和补漏的客观题显示倒计时；到点不扣分，限时内答对更容易掉彩蛋。预习永远不限时" />
            {feel.timed ? (
              <Segmented
                label="每题秒数"
                value={String(feel.timedSeconds)}
                onChange={(value) => updateQuizFeelSettings({ timedSeconds: Number(value) })}
                options={QUIZ_TIMED_SECONDS_CHOICES.map((sec) => ({ value: String(sec), label: `${sec} 秒` }))}
              />
            ) : null}
          </Section>
          <Section title="排期与顺序">
            <Toggle on={flow.auto_schedule} onChange={(on) => onChange({ flow: { auto_schedule: on } })} label="自动入排期" hint="单元的题做完或做错时，按结果写入复习排期" />
            <Toggle on={flow.strict} onChange={(on) => onChange({ flow: { strict: on } })} label="严格评分" hint="错 1 题也记忘记，不记困难" />
            <Toggle on={flow.wrong_first} onChange={(on) => onChange({ flow: { wrong_first: on } })} label="错题优先" hint="有错题的单元，剩下的题先做" />
          </Section>
          <Section title="快捷键">
            <div className="rounded-xl border border-qf-border bg-qf-glass p-3 text-qf-ink">
              <QuizShortcutSettingsSection />
            </div>
          </Section>
        </div>
      </div>
    </div>
  )
}
