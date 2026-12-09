import { useEffect, useRef, type RefObject } from 'react'
import { Sparkles } from 'lucide-react'
import { QuizFeelProvider, QuizQuestionAnswerSurface, type QuizRuntimeState } from '@/modules/quiz/public'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import { cn } from '@/shared/lib/utils'
import { playStoneHarden } from '@/widgets/quiz-flow/shared-stage/pwa-feed/pwaQuizJellyAudio'
import { MAX_LEVEL, type RemediationQuestion } from './remediationModel'

function trapNote(question: PalaceQuizQuestion) {
  const meta = question.source_meta as { trap_note?: string | null } | null | undefined
  return meta?.trap_note?.trim() || ''
}

/** 答错时这块石头再硬一级，敲一下沉闷的「变硬」声（答对的声音由手感外壳统一放）。 */
export function useStoneHarden(item: RemediationQuestion | undefined, state: QuizRuntimeState | undefined) {
  const resolved = state?.resolved === true
  const id = item?.question.id ?? 0
  const level = item?.level ?? 1
  const resolvedRef = useRef({ id, resolved })
  useEffect(() => {
    const prev = resolvedRef.current
    resolvedRef.current = { id, resolved }
    if (!id || prev.id !== id || prev.resolved || !resolved) return
    if (state?.correct === false) playStoneHarden(level)
  }, [id, level, resolved, state?.correct])
}

/** 这道补漏题做完的后果：击碎 / 进入下一级 / 已到 R5。 */
export function remediationConsequence(item: RemediationQuestion, state: QuizRuntimeState | undefined): string | null {
  if (state?.resolved !== true) return null
  if (state.correct === false) {
    return item.level >= MAX_LEVEL
      ? '这一题还是没做对，已经到 R5，补漏页会请你决定怎么处理。'
      : `做错了：这道会作为 R${item.level + 1} 的出题来源。`
  }
  return '做对了：这一级全部做对时，这道错题就击碎。'
}

/**
 * 一道补漏题：题头写清「R2 · 源自哪道题」，做完后告诉你这一下的后果
 * （击碎 / 进入下一级 / 已到 R5）。插入真题时也用它。
 */
export function RemediationQuestionView({
  item,
  parentStem,
  context,
  state,
  onStateChange,
  position,
  inserted = false,
  fontScalePercent = 100,
  interactionRef: externalInteractionRef,
}: {
  item: RemediationQuestion
  parentStem: string
  /** 这道题补的是哪里：「宫殿 · 单元 · 第几批」 */
  context?: string
  state: QuizRuntimeState | undefined
  onStateChange: (updater: (state: QuizRuntimeState) => QuizRuntimeState) => void
  position?: string
  inserted?: boolean
  fontScalePercent?: number
  interactionRef?: RefObject<HTMLDivElement | null>
}) {
  const internalInteractionRef = useRef<HTMLDivElement | null>(null)
  const interactionRef = externalInteractionRef ?? internalInteractionRef
  const resolved = state?.resolved === true
  useStoneHarden(item, state)
  const trap = trapNote(item.question)
  const consequence = remediationConsequence(item, state)
  return (
    <article
      data-testid="remediation-question"
      className={cn(
        'relative flex min-h-0 flex-1 flex-col rounded-[22px] border',
        'bg-[linear-gradient(180deg,var(--color-qf-surface-top),var(--color-qf-surface-bottom))]',
        inserted ? 'border-qf-violet/50 shadow-[0_0_0_1px_var(--color-qf-violet)_inset]' : 'border-qf-border',
      )}
    >
      <header className="flex flex-wrap items-center gap-2 px-5 pt-4 text-xs text-qf-muted">
        <span className="flex items-center gap-1 rounded-full bg-qf-violet/20 px-2 py-0.5 font-semibold text-qf-violet">
          <Sparkles className="size-3" /> {inserted ? `插播 · R${item.level}` : `R${item.level}`}
        </span>
        {context ? <span className="min-w-0 max-w-[45%] truncate rounded-full border border-qf-border px-2 py-0.5 text-qf-ink-soft" title={context}>{context}</span> : null}
        {position ? <span className="tabular-nums">{position}</span> : null}
        <span className="flex-1" />
      </header>
      {parentStem.trim() ? (
        <p className="mx-5 mt-2 line-clamp-2 border-l-2 border-qf-violet/50 pl-2 text-[12px] leading-snug text-qf-faint">
          <span className="text-qf-muted">补的是这道错题：</span>{parentStem.replace(/\s+/g, ' ')}
        </p>
      ) : null}
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-4 pt-3 text-qf-ink">
        <QuizFeelProvider flavor="remediation" result="correct">
        <QuizQuestionAnswerSurface
          key={item.question.id}
          question={item.question}
          state={state}
          fontScalePercent={fontScalePercent}
          interactionRef={interactionRef}
          onStateChange={onStateChange}
          comboScopeKey={`remediation:${item.rootId}`}
          hideModeToggle
        />
        </QuizFeelProvider>
        {resolved && trap ? (
          <p className="mt-3 rounded-xl bg-qf-glass px-3 py-2 text-[12.5px] text-qf-ink-soft">
            <span className="font-semibold text-qf-amber">易错点：</span>{trap}
          </p>
        ) : null}
        {consequence ? (
          <p className={cn('mt-2 text-[12.5px]', state?.correct === false ? 'text-qf-bad' : 'text-qf-ok')}>{consequence}</p>
        ) : null}
      </div>
    </article>
  )
}
