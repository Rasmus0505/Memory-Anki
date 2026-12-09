import type { ReactNode, RefObject } from 'react'
import { ArrowLeft } from 'lucide-react'
import { QuizFeelProvider, resolveQuizFinishAction, type QuizQuestionFormState, type QuizRuntimeState } from '@/modules/quiz/public'
import { NumberStrip, QuestionCard } from '@/modules/quiz-flow/public'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import { toast } from '@/shared/feedback/toast'
import { cn } from '@/shared/lib/utils'
import { PwaQuizSwipeStage } from '@/widgets/quiz-flow/shared-stage/pwa-feed/PwaQuizSwipeStage'
import { QuizAiAskButton } from '@/widgets/quiz-ai-ask'
import { QuizFlowFooter } from './QuizFlowFooter'

export type PracticeFilter = 'all' | 'wrong' | 'marked'

export interface StagePracticeProps {
  variant: 'phone' | 'desktop'
  /** 手感配方：补漏 / 预习 */
  flavor: 'remediation' | 'preview'
  question: PalaceQuizQuestion
  state: QuizRuntimeState | undefined
  /** 题号条与手机上下滑预览用：第 index 道的题和作答 */
  questionAt: (index: number) => PalaceQuizQuestion | undefined
  stateAt: (index: number) => QuizRuntimeState | undefined
  count: number
  cursor: number
  direction: 1 | -1 | 0
  /** 结束按钮的字（「结束」「预习列表」） */
  backLabel: string
  backTitle: string
  onBack: () => void
  /** 题号条前面的进度（「第 1 / 5 批 · 4 / 9」） */
  progressText: string
  /** 题卡上「宫殿 · 单元 · 第几批」 */
  context: string
  /** 「AI 问」带上的宫殿 */
  aiPalace: { id: number; title: string }
  /** 若当前是题库里的真实题目，传入 bankQuestionId 以便「追加到解析」写回题库 */
  aiBankQuestionId?: number | null
  /** AI 生成的解析写回题目（补漏题存在补漏自己的 doc 里，由调用方决定怎么存） */
  onAiQuestionUpdated?: (question: PalaceQuizQuestion) => void
  comboScopeKey: string
  /** 电脑题卡题头的徽章（R1 / 预习），放在题型旁边 */
  badge?: ReactNode
  accent?: 'default' | 'remediation'
  /** 题干上方（补的是哪道错题） */
  topSlot?: ReactNode
  /** 答完之后（易错点、后果） */
  afterSlot?: ReactNode
  /** 题号条下面（只看做错的 / 标记的） */
  filterSlot?: ReactNode
  /** 最后一题时「下一题」换成什么 */
  finish: { label: string; onClick: () => void }
  fontScalePercent: number
  interactionRef: RefObject<HTMLDivElement | null>
  editing: boolean
  onEdit: (() => void) | undefined
  onCancelEdit: () => void
  onSaveEdit: (form: QuizQuestionFormState) => void
  onStateChange: (updater: (state: QuizRuntimeState) => QuizRuntimeState) => void
  onJump: (index: number) => void
  onPrev: () => void
  onNext: () => void
  onToggleMark: () => void
  onDelete: () => void
  onReset: () => void
}

const noop = () => undefined
const noDuration = () => null

/**
 * 只看做错的 / 标记的：真题没有，补漏回看时用。
 * 这一行从开始做就一直在（没有错题时按钮是灰的）：原来第一次答错才冒出来，整张题卡被往下挤一行。
 */
export function PracticeFilterChips({ filter, counts, onFilter }: {
  filter: PracticeFilter
  counts: { all: number; wrong: number; marked: number }
  onFilter: (filter: PracticeFilter) => void
}) {
  return (
    <div role="radiogroup" aria-label="只看哪些题" className="flex items-center gap-1 text-xs">
      {([['all', `全部 ${counts.all}`, counts.all], ['wrong', `做错的 ${counts.wrong}`, counts.wrong], ['marked', `标记的 ${counts.marked}`, counts.marked]] as const).map(([value, label, count]) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={filter === value}
          disabled={!count}
          onClick={() => onFilter(value)}
          className={cn('rounded-full px-2.5 py-1 transition disabled:opacity-35', filter === value ? 'bg-qf-elevated font-semibold text-qf-ink' : 'text-qf-muted hover:text-qf-ink')}
        >{label}</button>
      ))}
    </div>
  )
}

/**
 * 补漏、预习的做题界面：和真题是同一套组件——手机是同一张抖音式上下滑题卡（撤销 · 标记 · 删除在题卡顶上），
 * 电脑是同一张题卡和同一条底栏（撤销 · 上一题 · 下一题）。各阶段专属的东西从插槽传进来。
 */
export function StagePractice(props: StagePracticeProps) {
  const { variant, question, state, count, cursor } = props
  const toneOf = (index: number) => {
    const st = props.stateAt(index)
    if (!st?.resolved) return 'open' as const
    return st.correct === false ? 'bad' as const : 'ok' as const
  }
  const markedOf = (index: number) => Boolean(props.questionAt(index)?.marked)
  const aiTarget = {
    question,
    state,
    palaceId: props.aiPalace.id,
    palaceTitle: props.aiPalace.title,
    bankQuestionId: props.aiBankQuestionId ?? null,
  }
  const hasNext = cursor < count - 1
  const finishAction = resolveQuizFinishAction({
    count,
    currentIndex: cursor,
    stateAt: props.stateAt,
    completeLabel: props.finish.label,
    onComplete: props.finish.onClick,
    onJump: props.onJump,
    onNotify: (message) => toast.info(message),
  })
  const effectiveFinish = { label: finishAction.label, onClick: finishAction.onClick }
  const back = (
    <button
      type="button"
      onClick={props.onBack}
      title={props.backTitle}
      className={cn('qf-press flex shrink-0 items-center gap-1 rounded-xl border border-qf-border px-2.5 text-xs font-semibold text-qf-ink-soft transition hover:bg-qf-glass-hover', variant === 'phone' ? 'h-9' : 'h-8')}
    >
      <ArrowLeft className="size-4" /> {props.backLabel}
    </button>
  )
  const strip = <NumberStrip count={count} current={cursor} toneOf={toneOf} markedOf={markedOf} onJump={props.onJump} />

  if (variant === 'phone') {
    return (
      <div data-testid={`${props.flavor}-practice`} className="flex min-h-0 flex-1 flex-col gap-2">
        <div className="flex shrink-0 items-center gap-1 pt-1">
          {back}
          <span className="shrink-0 px-1 text-[11px] tabular-nums text-qf-muted">{props.progressText}</span>
          <div className="min-w-0 flex-1">{strip}</div>
          <QuizAiAskButton variant="pill" className="h-9 px-2.5" target={aiTarget} onQuestionUpdated={props.onAiQuestionUpdated} />
        </div>
        {props.filterSlot}
        <QuizFeelProvider flavor={props.flavor} result={props.flavor === 'preview' ? 'all' : 'correct'}>
          <PwaQuizSwipeStage
            question={question}
            state={state ?? {}}
            prevQuestion={props.questionAt(cursor - 1) ?? null}
            prevState={props.stateAt(cursor - 1)}
            nextQuestion={props.questionAt(cursor + 1) ?? null}
            nextState={props.stateAt(cursor + 1)}
            index={cursor}
            questionCount={count}
            direction={props.direction}
            palaceTitle={props.context}
            fontScalePercent={props.fontScalePercent}
            interactionRef={props.interactionRef}
            editingQuestion={props.editing}
            savingEdit={false}
            comboScopeKey={props.comboScopeKey}
            onSaveEdit={props.onSaveEdit}
            onCancelEdit={props.onCancelEdit}
            onStateChange={props.onStateChange}
            onChoiceResolve={noop}
            onShortAnswerSubmit={noop}
            getDurationMs={noDuration}
            onToggleMark={props.onToggleMark}
            onDeleteQuestion={props.onDelete}
            onResetAnswer={props.onReset}
            onSwipeNext={props.onNext}
            onSwipePrev={props.onPrev}
            onFinish={effectiveFinish.onClick}
            finishLabel={finishAction.hasUnfinished || props.finish.label.startsWith('去未完成') ? effectiveFinish.label : '完成'}
            showPalaceSubtitle
            topNoticeSlot={props.topSlot}
            afterAnswerSlot={props.afterSlot}
          />
        </QuizFeelProvider>
      </div>
    )
  }

  const answered = state?.resolved === true
  let done = 0
  let wrong = 0
  for (let index = 0; index < count; index += 1) {
    const st = props.stateAt(index)
    if (!st?.resolved) continue
    done += 1
    if (st.correct === false) wrong += 1
  }
  return (
    <div data-testid={`${props.flavor}-practice`} className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex items-center gap-2">
        {back}
        <span className="shrink-0 text-xs tabular-nums text-qf-muted">{props.progressText}</span>
        <div className="min-w-0 flex-1">{strip}</div>
        <QuizAiAskButton variant="pill" target={aiTarget} onQuestionUpdated={props.onAiQuestionUpdated} />
      </div>
      {props.filterSlot}
      <QuizFeelProvider flavor={props.flavor} result={props.flavor === 'preview' ? 'all' : 'correct'}>
        <div key={question.id} data-dir={props.direction} className="qf-m-card flex min-h-0 flex-1 flex-col">
          <QuestionCard
            question={question}
            state={state}
            position={cursor + 1}
            total={count}
            palaceTitle={props.context}
            fontScalePercent={props.fontScalePercent}
            interactionRef={props.interactionRef}
            editing={props.editing}
            saving={false}
            onStateChange={props.onStateChange}
            onChoiceResolve={noop}
            onShortAnswerSubmit={noop}
            getDurationMs={noDuration}
            onToggleMark={props.onToggleMark}
            onEdit={props.onEdit}
            onCancelEdit={props.onCancelEdit}
            onSaveEdit={props.onSaveEdit}
            onDelete={props.onDelete}
            comboScopeKey={props.comboScopeKey}
            badge={props.badge}
            topSlot={props.topSlot}
            afterSlot={props.afterSlot}
            accent={props.accent}
          />
        </div>
      </QuizFeelProvider>
      <QuizFlowFooter
        status={`已做 ${done} / ${count}${wrong ? ` · 做错 ${wrong}` : ''}`}
        canUndo={Boolean(state && Object.keys(state).length)}
        onUndo={props.onReset}
        canPrev={cursor > 0}
        onPrev={props.onPrev}
        canNext={hasNext}
        onNext={props.onNext}
        answered={answered}
        readyKey={question.id}
        finish={effectiveFinish}
      />
    </div>
  )
}
