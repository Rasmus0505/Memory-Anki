import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createOperationId } from '@/modules/practice/application/feedPersistence'
import { ensureFreestyleOverlayQuizApi, setFreestyleOverlaySkippedPalacesApi } from '@/modules/practice/ui/freestyle/api'
import {
  OVERLAY_QUESTION_RANGE_LABELS,
  overlayQuestionRangeHint,
} from '@/modules/practice/ui/freestyle/model/overlayQuizRange'
import { OverlayQuizScopeList, OverlayQuizScopeSummary } from './OverlayQuizScopeList'
import { overlayFromRound } from './overlayQuizHydrate'
import type {
  FreestyleFeedConfig,
  FreestyleOverlayQuestionKind,
  FreestyleOverlayQuestionRange,
  FreestyleOverlayRatingInherit,
  FreestyleOverlayScopePalaces,
  FreestyleOverlayTypeOrder,
  FreestyleOverlayTypePalaceNesting,
  FreestyleQuizScope,
  FreestyleRoundStatePayload,
} from '@/shared/api/contracts'
import { QuizShortcutSettingsSection } from '@/modules/quiz/public'
import { Button } from '@/shared/components/ui/button'
import { useAiRemediationPrefs } from '@/shared/preferences/aiRemediationPrefs'
import { AiRemediationPrefsPanel } from '@/shared/ui/AiRemediationPrefsPanel'
import { cn } from '@/shared/lib/utils'

export type OverlayQuizSetupChoice = {
  quizScope: FreestyleQuizScope
  overlayQuestionRange: FreestyleOverlayQuestionRange
  overlayQuestionKinds: FreestyleOverlayQuestionKind[]
  overlayTypeOrder: FreestyleOverlayTypeOrder
  overlayTypePalaceNesting: FreestyleOverlayTypePalaceNesting
  overlayRatingInherit: FreestyleOverlayRatingInherit
  overlayIncludeAiQuestions: boolean
}

const OPTION_CLASS = 'rounded-xl border px-3.5 py-3 text-left transition-colors'

function OptionButton({
  selected,
  label,
  hint,
  onClick,
}: {
  selected: boolean
  label: string
  hint?: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      className={cn(OPTION_CLASS, selected ? 'border-primary bg-primary/10' : 'border-border/60 bg-background/80 hover:bg-muted/60')}
      onClick={onClick}
    >
      <span className="block text-sm font-semibold">{label}</span>
      {hint ? <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">{hint}</span> : null}
    </button>
  )
}

function Section({
  title,
  children,
}: {
  title: string
  children: ReactNode
}) {
  return (
    <section className="space-y-2.5 border-b border-border/50 pb-4 last:border-b-0 last:pb-0">
      <h3 className="text-sm font-semibold">{title}</h3>
      {children}
    </section>
  )
}

/**
 * 底部操作条：已经在做题时给「取消 / 恢复原设置 / 保存并继续」；没改动时主按钮就是「继续做题」。
 * 第一次进入没有可以回去的地方，只给「开始做题」。
 */
function SetupFooter({
  setupDone,
  countsReady,
  directMode,
  dirty,
  cancelling,
  onSave,
  onCancel,
  onReset,
}: {
  setupDone: boolean
  countsReady: boolean
  directMode: boolean
  dirty: boolean
  cancelling: boolean
  onSave: () => void
  onCancel?: () => void
  onReset: () => void
}) {
  if (directMode) {
    return (
      <Button type="button" className="w-full" onClick={onCancel}>
        完成配置
      </Button>
    )
  }
  if (!setupDone) {
    return (
      <Button type="button" className="w-full" disabled={!countsReady} onClick={onSave}>
        开始做题
      </Button>
    )
  }
  return (
    <div className="flex items-center gap-2">
      {onCancel ? (
        <Button type="button" variant="outline" className="flex-1" disabled={cancelling} onClick={onCancel}>
          取消
        </Button>
      ) : null}
      {dirty ? (
        <Button type="button" variant="ghost" className="shrink-0 text-muted-foreground" disabled={cancelling} onClick={onReset}>
          恢复原设置
        </Button>
      ) : null}
      <Button
        type="button"
        className="flex-[2]"
        disabled={!countsReady || cancelling}
        onClick={dirty ? onSave : (onCancel ?? onSave)}
      >
        {dirty ? '保存并继续' : '继续做题'}
      </Button>
    </div>
  )
}

/**
 * The whole 做题 setup in one scroll: range, order, score display and
 * shortcuts. It used to be a hub plus four separate pages, which hid the
 * single most important choice (where the questions come from) behind a tap.
 */
export function OverlayQuizSetupPanel({
  roundId,
  planVersion,
  storedConfig,
  setupDone,
  scopePalaces,
  palaceCount,
  onRoundSync,
  onConfirm,
  directMode = false,
  directQuestionCount = 0,
  aiQuestionCount = 0,
  onOpenClearAi,
  onOpenPalaceRangeConfig,
  aiModelLabel,
  onOpenAiSettings,
  onClose,
}: {
  roundId: string
  planVersion: number
  storedConfig: FreestyleFeedConfig
  setupDone: boolean
  /** Authoritative scope from the backend pack. Never re-derived here. */
  scopePalaces: FreestyleOverlayScopePalaces | null
  /** Round-scoped palace count: gates the 宫殿/题型 nesting choice only. */
  palaceCount: number
  onRoundSync: (round: FreestyleRoundStatePayload) => void
  onConfirm: (choice: OverlayQuizSetupChoice) => void
  directMode?: boolean
  directQuestionCount?: number
  aiQuestionCount?: number
  onOpenClearAi?: () => void
  onOpenPalaceRangeConfig?: () => void
  aiModelLabel?: string | null
  onOpenAiSettings?: () => void
  onClose?: () => void
}) {
  const [aiPrefs, updateAiPrefs] = useAiRemediationPrefs()
  const [draftRange, setDraftRange] = useState<FreestyleOverlayQuestionRange>(
    storedConfig.streams.quiz.overlay_question_range,
  )
  const [draftScope, setDraftScope] = useState(storedConfig.streams.quiz.quiz_scope)
  const [draftKinds, setDraftKinds] = useState(storedConfig.overlay_question_kinds)
  const [draftTypeOrder, setDraftTypeOrder] = useState(storedConfig.overlay_type_order)
  const [draftNesting, setDraftNesting] = useState(storedConfig.overlay_type_palace_nesting)
  const [draftInherit, setDraftInherit] = useState<FreestyleOverlayRatingInherit>(
    storedConfig.overlay_rating_inherit === 'blank' ? 'blank' : 'lowest_reviewed',
  )
  const [draftIncludeAi, setDraftIncludeAi] = useState(Boolean(storedConfig.overlay_include_ai_questions))
  const [kindCounts, setKindCounts] = useState({ objective: 0, subjective: 0 })
  const [countsReady, setCountsReady] = useState(false)
  const configRef = useRef(storedConfig)
  const planVersionRef = useRef(planVersion)
  configRef.current = storedConfig
  planVersionRef.current = planVersion
  const countKey = [
    roundId,
    storedConfig.seed,
    storedConfig.streams.quiz.quiz_scope,
    storedConfig.overlay_question_kinds.join(','),
    storedConfig.overlay_type_order,
    storedConfig.overlay_type_palace_nesting,
    draftRange,
    draftIncludeAi ? '1' : '0',
  ].join('|')

  // The active range changes which kinds exist; do not let a stale count keep
  // the save button live with a kind that the new pool does not contain.
  useEffect(() => {
    setCountsReady(false)
  }, [draftRange, draftIncludeAi])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      if (!roundId) {
        setCountsReady(true)
        return
      }
      try {
        const base = configRef.current
        const previewConfig = {
          ...base,
          overlay_question_range: draftRange,
          overlay_include_ai_questions: draftIncludeAi,
          streams: {
            ...base.streams,
            quiz: { ...base.streams.quiz, overlay_question_range: draftRange },
          },
        }
        const round = await ensureFreestyleOverlayQuizApi(roundId, {
          operation_id: createOperationId(),
          expected_version: planVersionRef.current,
          config: previewConfig,
        })
        if (cancelled) return
        const returnedVersion = typeof round.plan_version === 'number' && round.plan_version > 0
          ? round.plan_version
          : round.version
        if (typeof returnedVersion === 'number' && returnedVersion > 0) {
          planVersionRef.current = returnedVersion
        }
        onRoundSync(round)
        const next = overlayFromRound(round)
        setKindCounts(next?.kind_counts ?? { objective: 0, subjective: 0 })
      } catch {
        if (!cancelled) setKindCounts({ objective: 0, subjective: 0 })
      } finally {
        if (!cancelled) setCountsReady(true)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [countKey, draftIncludeAi, draftRange, onRoundSync, roundId])

  const availableKinds = (['objective', 'subjective'] as const).filter((kind) => (kindCounts[kind] ?? 0) > 0)
  const selectedAvailable = availableKinds.filter((kind) => draftKinds.includes(kind))
  const effectiveKinds = selectedAvailable.length
    ? selectedAvailable
    : availableKinds.length
      ? [...availableKinds]
      : draftKinds
  const showTypeOrder = availableKinds.length === 2 && availableKinds.every((kind) => effectiveKinds.includes(kind))
  const showNesting = showTypeOrder
    && draftTypeOrder !== 'interleave'
    && draftScope === 'single_palace_random'
    && palaceCount > 1
  const toggleKind = (kind: FreestyleOverlayQuestionKind) => {
    setDraftKinds((current) => {
      const selected = availableKinds.filter((item) => current.includes(item))
      const active = selected.length ? selected : [...availableKinds]
      if (active.includes(kind)) {
        if (active.length <= 1) return active
        return active.filter((item) => item !== kind)
      }
      return availableKinds.filter((item) => active.includes(item) || item === kind)
    })
  }
  const storedInherit: FreestyleOverlayRatingInherit = storedConfig.overlay_rating_inherit === 'blank' ? 'blank' : 'lowest_reviewed'
  const sameKinds = (a: readonly string[], b: readonly string[]) =>
    a.length === b.length && a.every((item) => b.includes(item))
  const rangeChanged = draftRange !== storedConfig.streams.quiz.overlay_question_range
    || draftIncludeAi !== Boolean(storedConfig.overlay_include_ai_questions)
  const dirty = rangeChanged
    || draftScope !== storedConfig.streams.quiz.quiz_scope
    || !sameKinds(draftKinds, storedConfig.overlay_question_kinds)
    || draftTypeOrder !== storedConfig.overlay_type_order
    || draftNesting !== storedConfig.overlay_type_palace_nesting
    || draftInherit !== storedInherit
  const [cancelling, setCancelling] = useState(false)

  const resetDrafts = () => {
    setDraftRange(storedConfig.streams.quiz.overlay_question_range)
    setDraftScope(storedConfig.streams.quiz.quiz_scope)
    setDraftKinds(storedConfig.overlay_question_kinds)
    setDraftTypeOrder(storedConfig.overlay_type_order)
    setDraftNesting(storedConfig.overlay_type_palace_nesting)
    setDraftInherit(storedInherit)
    setDraftIncludeAi(Boolean(storedConfig.overlay_include_ai_questions))
  }

  // 预览题数时已经按草稿范围向后端确认过轮次；取消要把轮次按原设置确认回来，再关面板。
  const cancel = async () => {
    if (!onClose) return
    if (rangeChanged && roundId) {
      setCancelling(true)
      try {
        const round = await ensureFreestyleOverlayQuizApi(roundId, {
          operation_id: createOperationId(),
          expected_version: planVersionRef.current,
          config: configRef.current,
        })
        onRoundSync(round)
      } catch {
        // 恢复失败也关闭：保存的设置没有变，下次打开会按原设置重新确认。
      } finally {
        setCancelling(false)
      }
    }
    onClose()
  }

  const cancelRef = useRef(cancel)
  useEffect(() => {
    cancelRef.current = cancel
  })
  useEffect(() => {
    if (!setupDone || directMode || !onClose) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault()
      void cancelRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [directMode, onClose, setupDone])

  const save = () => onConfirm({
    quizScope: draftScope,
    overlayQuestionRange: draftRange,
    overlayQuestionKinds: effectiveKinds,
    overlayTypeOrder: draftTypeOrder,
    overlayTypePalaceNesting: draftNesting,
    overlayRatingInherit: draftInherit,
    overlayIncludeAiQuestions: draftIncludeAi,
  })
  // Deleting or restoring palaces is a server write: the returned round carries
  // the rebuilt scope report, so the list re-renders from the backend's answer.
  const setPalacesSkipped = async (palaceIds: number[], skipped: boolean) => {
    const round = await setFreestyleOverlaySkippedPalacesApi(roundId, {
      operation_id: createOperationId(),
      expected_version: planVersionRef.current,
      palace_ids: palaceIds,
      skipped,
    })
    onRoundSync(round)
  }

  return (
    <div className="space-y-4">
      {directMode ? (
        <Section title="出题范围">
          <p className="rounded-xl border border-border/60 bg-background/80 px-3.5 py-3 text-sm">
            {directQuestionCount > 0
              ? `当前卡片关联的 ${directQuestionCount} 道题`
              : '当前没有关联题目'}
          </p>
        </Section>
      ) : (
        <>
          <Section title="出题范围">
            <div role="radiogroup" aria-label="出题范围" className="grid gap-2 sm:grid-cols-2">
              {(['round_units', 'whole_palace'] as const).map((range) => (
                <OptionButton
                  key={range}
                  selected={draftRange === range}
                  label={OVERLAY_QUESTION_RANGE_LABELS[range]}
                  hint={overlayQuestionRangeHint(range)}
                  onClick={() => setDraftRange(range)}
                />
              ))}
            </div>
            <OverlayQuizScopeSummary scopePalaces={scopePalaces} range={draftRange} />
            <OverlayQuizScopeList scopePalaces={scopePalaces} onSetSkipped={setPalacesSkipped} />
            {onOpenPalaceRangeConfig ? (
              <Button type="button" size="sm" variant="outline" className="w-full" onClick={onOpenPalaceRangeConfig}>
                调整宫殿与章节范围
              </Button>
            ) : null}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <label
                className={cn(
                  'flex flex-1 cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-2.5 text-sm',
                  draftIncludeAi ? 'border-primary bg-primary/10' : 'border-border/60 bg-background/80',
                )}
              >
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={draftIncludeAi}
                  aria-label="包含已收录 AI 题"
                  onChange={(event) => setDraftIncludeAi(event.target.checked)}
                />
                <span className="font-semibold">包含已收录 AI 题</span>
                {aiQuestionCount > 0 ? (
                  <span className="text-xs text-muted-foreground">{aiQuestionCount} 题</span>
                ) : null}
              </label>
              {onOpenClearAi ? (
                <Button type="button" size="sm" variant="outline" onClick={onOpenClearAi}>
                  清除 AI 题
                </Button>
              ) : null}
            </div>
          </Section>

          <Section title="出题顺序">
            <div role="radiogroup" aria-label="宫殿间顺序" className="grid gap-2 sm:grid-cols-2">
              {([
                ['cross_palace_random', '跨宫殿乱序'],
                ['single_palace_random', '一个宫殿刷完再换'],
              ] as const).map(([value, label]) => (
                <OptionButton key={value} selected={draftScope === value} label={label} onClick={() => setDraftScope(value)} />
              ))}
            </div>
            <div className="space-y-2">
              <p className="text-xs font-medium text-muted-foreground">当前出哪些题</p>
              {availableKinds.length ? (
                <div role="group" aria-label="题型" className="grid gap-2 sm:grid-cols-2">
                  {availableKinds.map((kind) => {
                    const checked = effectiveKinds.includes(kind)
                    const label = kind === 'subjective' ? '主观' : '客观'
                    return (
                      <label
                        key={kind}
                        className={cn(
                          'flex cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-2.5 text-sm',
                          checked ? 'border-primary bg-primary/10' : 'border-border/60 bg-background/80',
                        )}
                      >
                        <input
                          type="checkbox"
                          className="size-4 accent-primary"
                          checked={checked}
                          aria-label={`${label}（${kindCounts[kind] ?? 0}）`}
                          onChange={() => toggleKind(kind)}
                        />
                        <span className="font-semibold">{label}</span>
                        <span className="text-xs text-muted-foreground">{kindCounts[kind] ?? 0} 题</span>
                      </label>
                    )
                  })}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  {countsReady ? '当前没有客观题或主观题' : '正在统计当前题目…'}
                </p>
              )}
            </div>
            {showTypeOrder ? (
              <div role="radiogroup" aria-label="题型顺序" className="grid gap-2">
                {([
                  ['interleave', '混合插入'],
                  ['objective_then_subjective', '先客观后主观'],
                  ['subjective_then_objective', '先主观后客观'],
                ] as const).map(([value, label]) => (
                  <OptionButton key={value} selected={draftTypeOrder === value} label={label} onClick={() => setDraftTypeOrder(value)} />
                ))}
              </div>
            ) : null}
            {showNesting ? (
              <div role="radiogroup" aria-label="宫殿和题型谁优先" className="grid gap-2">
                {([
                  ['palace_then_type', '这座宫殿两类都刷完再换'],
                  ['type_then_palace', '先刷完所有宫殿的一类'],
                ] as const).map(([value, label]) => (
                  <OptionButton key={value} selected={draftNesting === value} label={label} onClick={() => setDraftNesting(value)} />
                ))}
              </div>
            ) : null}
          </Section>

          <Section title="AI 补漏">
            <AiRemediationPrefsPanel
              prefs={aiPrefs}
              onChange={updateAiPrefs}
              modelLabel={aiModelLabel}
              onOpenAiSettings={onOpenAiSettings}
            />
          </Section>

          <Section title="题目分数">
            <div role="radiogroup" aria-label="空白题怎么显示分数" className="grid gap-2 sm:grid-cols-2">
              <OptionButton
                selected={draftInherit === 'lowest_reviewed'}
                label="跟着已复习的最低分"
                hint="自己有分就用自己的；进度条没刷到的仍显示「本轮尚未复习」。"
                onClick={() => setDraftInherit('lowest_reviewed')}
              />
              <OptionButton
                selected={draftInherit === 'blank'}
                label="保持空白"
                hint="自己没分就不标。"
                onClick={() => setDraftInherit('blank')}
              />
            </div>
          </Section>
        </>
      )}

      <details className="rounded-xl border border-border/60 bg-background/80 px-3.5 py-3">
        <summary className="cursor-pointer text-sm font-semibold">快捷键</summary>
        <div className="pt-3">
          <QuizShortcutSettingsSection />
        </div>
      </details>

      <div className="sticky bottom-0 z-10 border-t border-border/50 bg-background/95 py-3 backdrop-blur">
        <SetupFooter
          setupDone={setupDone}
          countsReady={directMode || countsReady}
          directMode={directMode}
          dirty={dirty}
          cancelling={cancelling}
          onSave={save}
          onCancel={onClose ? () => void cancel() : undefined}
          onReset={resetDrafts}
        />
      </div>
    </div>
  )
}
