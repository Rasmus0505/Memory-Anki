import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { ArrowLeft, CheckCircle2, ClipboardPaste, Copy, LoaderCircle, PlusCircle, Sparkles, TriangleAlert } from 'lucide-react'
import {
  QuizQuestionAnswerSurface,
  QuizQuestionIndexPager,
  type QuizRuntimeState,
} from '@/modules/quiz/public'
import { Button } from '@/shared/components/ui/button'
import { toast } from '@/shared/feedback/toast'
import {
  AI_REMEDIATION_MAX_AUTO_ROUND,
  useAiRemediationPrefs,
} from '@/shared/preferences/aiRemediationPrefs'
import { AiRemediationPrefsPanel } from '@/shared/ui/AiRemediationPrefsPanel'
import { cn } from '@/shared/lib/utils'
import type { RemediationDiagnosisEntry } from '@/widgets/quiz-wrong-export/diagnosisMemory'
import {
  REMEDIATION_PROMPT_STRATEGIES,
  buildRemediationPromptHeader,
  type PriorRoundWrongRecord,
  type RemediationPromptStrategy,
  type UnitDiagnosisContext,
} from '@/widgets/quiz-wrong-export/remediationPrompts'
import { QuizAiCardFrame, QuizAiMetaHeader, QuizAiTrapNote } from './QuizAiCardChrome'
import { QuizCausalReceiptStrip } from './QuizCausalReceiptStrip'
import { QuizDiagnosisMemoryStrip } from './QuizDiagnosisMemoryStrip'
import type { RemediationParseResult, RemediationQuestionItem } from './remediationJsonParser'
import type { RemediationRound } from './useRemediationSession'
import type { AutomaticRemediationStatus } from './useAutomaticRemediation'
import type { CausalEvent, LiveQuizTelemetry } from './unitStatusModel'

export function RemediationWorkbench({
  automatic,
  automaticModelLabel,
  onGenerate,
  onOpenAiSettings,
  onConfigurePrompt,
  onResetAutomatic,
  telemetry,
  rounds,
  currentRound,
  activeRoundNumber,
  activeIndex,
  promptStrategy,
  nextCopyRoundNumber,
  priorRoundWrongs,
  diagnosisEntries = [],
  onUpdateDiagnosis,
  onRemoveDiagnosis,
  controlledSelectedUnitIds,
  onToggleControlledUnit,
  hideInlineUnitChips = false,
  exporting,
  collectingId,
  latestReceipt,
  fontScalePercent,
  comboScopeKey,
  onSelectStrategy,
  onCopyAttackPack,
  onParseDraft,
  onImportItems,
  onSelectRound,
  onSelectIndex,
  onUpdateState,
  onCollectItem,
  onStartNextRound,
  onBackToMain,
  showHeaderBack = true,
  onOpenEndRound,
  batchLocked = false,
  activeBatchSummary,
  onResolveBatch,
  onOpenNextBatch,
  interactionRef,
  onImportOpenChange,
  importOnly = false,
}: {
  automaticModelLabel?: string | null
  automatic?: AutomaticRemediationStatus
  onGenerate?: (unitIds: string[], round: number) => void
  onOpenAiSettings?: () => void
  onConfigurePrompt?: (unitIds: string[], round: number) => void
  onResetAutomatic?: () => void
  telemetry: LiveQuizTelemetry
  rounds: readonly RemediationRound[]
  currentRound: RemediationRound | null
  activeRoundNumber: number
  activeIndex: number
  promptStrategy: RemediationPromptStrategy
  nextCopyRoundNumber: number
  priorRoundWrongs: readonly PriorRoundWrongRecord[]
  diagnosisEntries?: readonly RemediationDiagnosisEntry[]
  onUpdateDiagnosis?: (
    entryId: string,
    patch: Partial<Pick<RemediationDiagnosisEntry, 'stuckPoints' | 'nextAngle'>>,
  ) => void
  onRemoveDiagnosis?: (entryId: string) => void
  controlledSelectedUnitIds?: readonly string[]
  onToggleControlledUnit?: (unitId: string) => void
  hideInlineUnitChips?: boolean
  exporting: boolean
  collectingId: number | null
  latestReceipt: CausalEvent | null
  fontScalePercent: number
  comboScopeKey: string
  onSelectStrategy: (strategy: RemediationPromptStrategy) => void
  onCopyAttackPack: (selectedUnitIds: string[], roundNum: number) => void
  onParseDraft: (rawText: string, roundNum: number) => RemediationParseResult
  onImportItems: (
    items: RemediationQuestionItem[],
    diagnoses?: readonly RemediationDiagnosisEntry[],
  ) => void
  onSelectRound: (roundNumber: number) => void
  onSelectIndex: (index: number) => void
  onUpdateState: (questionId: number, updater: (current: QuizRuntimeState) => QuizRuntimeState) => void
  onCollectItem: (item: RemediationQuestionItem) => void
  onStartNextRound: () => void
  onBackToMain?: () => void
  showHeaderBack?: boolean
  onOpenEndRound?: () => void
  batchLocked?: boolean
  activeBatchSummary?: {
    activeTotal: number
    pendingCount: number
    missingImportCount: number
    remainingUnexportedCount: number
  }
  onResolveBatch?: (mode: 'waive' | 'pass' | 'defer', affectedUnitIds: readonly string[]) => void
  onOpenNextBatch?: () => void
  interactionRef?: RefObject<HTMLDivElement | null>
  onImportOpenChange?: (open: boolean) => void
  importOnly?: boolean
}) {
  const hasCurrentRoundItems = Boolean(currentRound && currentRound.items.length > 0)
  const prevHasCurrentRoundItemsRef = useRef(hasCurrentRoundItems)
  const [importOpen, setImportOpen] = useState(importOnly || !hasCurrentRoundItems)
  useEffect(() => {
    if (importOnly) {
      setImportOpen(true)
      return
    }
    if (!prevHasCurrentRoundItemsRef.current && hasCurrentRoundItems) {
      setImportOpen(false)
    }
    prevHasCurrentRoundItemsRef.current = hasCurrentRoundItems
  }, [hasCurrentRoundItems, importOnly])
  useEffect(() => {
    if (!importOnly) onImportOpenChange?.(importOpen)
  }, [importOpen, importOnly, onImportOpenChange])
  const [aiPrefs, updateAiPrefs] = useAiRemediationPrefs()
  const mode = aiPrefs.mode
  const [pasteText, setPasteText] = useState('')
  const [preview, setPreview] = useState<RemediationParseResult | null>(null)
  const [excludedUnitIds, setExcludedUnitIds] = useState<Set<string>>(() => new Set())
  const [showPromptPreview, setShowPromptPreview] = useState(false)
  const autoEscalatedRoundRef = useRef<number | null>(null)

  const weakUnits = telemetry.weakUnits
  const selectedUnitIds = useMemo(() => {
    if (controlledSelectedUnitIds != null) {
      const validWeak = new Set(weakUnits.map((u) => u.unitId))
      return controlledSelectedUnitIds.filter((id) => validWeak.has(id))
    }
    return weakUnits.filter((u) => !excludedUnitIds.has(u.unitId)).map((u) => u.unitId)
  }, [controlledSelectedUnitIds, excludedUnitIds, weakUnits])
  const selectedWrongCount = useMemo(
    () => weakUnits.filter((u) => selectedUnitIds.includes(u.unitId)).reduce((sum, u) => sum + u.mainWrong, 0),
    [selectedUnitIds, weakUnits],
  )

  const unitDiagnoses = useMemo<UnitDiagnosisContext[]>(
    () => weakUnits
      .filter((u) => selectedUnitIds.includes(u.unitId))
      .map((u) => ({
        unitId: u.unitId,
        unitTitle: u.title,
        palaceId: u.palaceId,
        rating: u.effectiveRating === 2 ? 2 : 1,
        wrongCount: u.mainWrong,
        questionIds: u.wrongQuestionIds,
      })),
    [selectedUnitIds, weakUnits],
  )

  const promptPreviewText = useMemo(
    () => buildRemediationPromptHeader({
      strategy: promptStrategy,
      roundNumber: nextCopyRoundNumber,
      unitDiagnoses,
      priorRoundWrongs,
      diagnosisEntries,
    }),
    [diagnosisEntries, nextCopyRoundNumber, priorRoundWrongs, promptStrategy, unitDiagnoses],
  )

  const handlePasteFromClipboard = async () => {
    if (!navigator.clipboard?.readText) {
      toast.error('当前环境不支持直接读取剪贴板，请手动粘贴到下方输入框。')
      return
    }
    try {
      const text = await navigator.clipboard.readText()
      if (!text.trim()) {
        toast.info('剪贴板为空。')
        return
      }
      setPasteText(text)
      setPreview(onParseDraft(text, nextCopyRoundNumber))
    } catch {
      toast.error('读取剪贴板失败，请手动粘贴。')
    }
  }

  const handleTextChange = (value: string) => {
    setPasteText(value)
    if (value.trim()) {
      setPreview(onParseDraft(value, nextCopyRoundNumber))
    } else {
      setPreview(null)
    }
  }

  const handleConfirmImport = () => {
    const result = preview ?? onParseDraft(pasteText, nextCopyRoundNumber)
    if (result.items.length === 0) {
      toast.error(result.errors[0]?.message ?? '没有可导入的合法题目。')
      return
    }
    onImportItems(result.items, result.diagnoses)
    setPasteText('')
    setPreview(null)
    setImportOpen(false)
    onImportOpenChange?.(false)
    const diagSuffix = result.diagnoses?.length ? ` · 已更新 ${result.diagnoses.length} 条错因病历` : ''
    toast.success(`已导入 ${result.items.length} 道 AI 补漏题（R${result.items[0].remediationMeta.round}）${diagSuffix}`)
  }

  const activeItems = currentRound?.items ?? []
  const activeStates = currentRound?.states ?? {}
  const currentItem = activeItems[activeIndex] ?? null
  const currentState = currentItem ? activeStates[currentItem.id] ?? {} : {}
  const roundAnsweredCount = activeItems.filter((item) => activeStates[item.id]?.resolved).length
  const roundWrongCount = activeItems.filter((item) => activeStates[item.id]?.resolved && activeStates[item.id]?.correct === false).length
  const roundAllFinished = activeItems.length > 0 && roundAnsweredCount === activeItems.length
  const nextRoundUnitIds = selectedUnitIds.filter((unitId) => activeItems.some((item) =>
    item.remediationMeta.unitId === unitId && activeStates[item.id]?.correct === false,
  ))

  useEffect(() => {
    if (!roundAllFinished || roundWrongCount <= 0) {
      if (autoEscalatedRoundRef.current === activeRoundNumber) {
        autoEscalatedRoundRef.current = null
      }
      return
    }
    if (
      mode !== 'automatic'
      || aiPrefs.escalation !== 'until_all_correct'
      || activeRoundNumber >= AI_REMEDIATION_MAX_AUTO_ROUND
      || automatic?.phase === 'generating'
      || !onGenerate
      || nextRoundUnitIds.length === 0
      || importOnly
    ) {
      return
    }
    if (autoEscalatedRoundRef.current === activeRoundNumber) return
    autoEscalatedRoundRef.current = activeRoundNumber
    onStartNextRound()
    onGenerate(nextRoundUnitIds, activeRoundNumber + 1)
  }, [
    activeRoundNumber,
    aiPrefs.escalation,
    automatic?.phase,
    mode,
    onGenerate,
    onStartNextRound,
    roundAllFinished,
    roundWrongCount,
    nextRoundUnitIds,
    importOnly,
  ])

  return (
    <div data-testid="remediation-workbench" className="flex min-h-0 flex-1 flex-col gap-3">
      {!importOnly ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {onBackToMain && showHeaderBack ? (
              <Button type="button" size="sm" variant="ghost" className="h-7 gap-1 px-2 text-xs" onClick={onBackToMain}>
                <ArrowLeft className="size-3.5" />
                返回主线
              </Button>
            ) : null}
            {rounds.map((r) => (
              <Button
                key={r.roundNumber}
                type="button"
                size="sm"
                variant={!importOpen && r.roundNumber === activeRoundNumber ? 'default' : 'outline'}
                className="h-7 px-2.5 text-xs"
                onClick={() => {
                  onSelectRound(r.roundNumber)
                  setImportOpen(false)
                }}
              >
                R{r.roundNumber} · {r.items.length}题
              </Button>
            ))}
          </div>
          <div className="flex items-center gap-1.5">
            {mode === 'automatic' ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 gap-1 px-2 text-xs"
                onClick={() => updateAiPrefs({
                  escalation: aiPrefs.escalation === 'confirm' ? 'until_all_correct' : 'confirm',
                })}
              >
                <Sparkles className="size-3" />
                {aiPrefs.escalation === 'confirm' ? '错题手动确认' : '自动直到全对'}
              </Button>
            ) : null}
            <Button
              type="button"
              size="sm"
              variant={importOpen ? 'default' : 'outline'}
              className="h-7 gap-1 px-2.5 text-xs"
              onClick={() => setImportOpen((v) => !v)}
            >
              <PlusCircle className="size-3.5" />
              {mode === 'manual' ? '导入新题' : 'AI 补漏设置'}
            </Button>
          </div>
        </div>
      ) : null}

      {importOpen || importOnly ? (
        <AiRemediationPrefsPanel
          prefs={aiPrefs}
          onChange={(patch) => {
            updateAiPrefs(patch)
            if (patch.mode === 'automatic') setImportOpen(true)
          }}
          modelLabel={automaticModelLabel}
          onOpenAiSettings={onOpenAiSettings}
          disabled={automatic?.phase === 'generating'}
        />
      ) : null}
      {importOpen || importOnly ? (
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
          {diagnosisEntries.length > 0 ? (
            <QuizDiagnosisMemoryStrip
              entries={diagnosisEntries}
              onUpdateEntry={onUpdateDiagnosis}
              onRemoveEntry={onRemoveDiagnosis}
            />
          ) : null}

          {weakUnits.length > 0 ? (
            <section className="space-y-2.5 rounded-xl border border-border/70 bg-muted/20 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-foreground">
                  第 {nextCopyRoundNumber} 轮补漏
                </span>
                <span className="font-mono text-[11px] text-muted-foreground">
                  已选 {selectedUnitIds.length} 单元 · {selectedWrongCount} 错题
                </span>
              </div>
              {!hideInlineUnitChips ? (
                <div className="flex flex-wrap gap-1.5">
                  {weakUnits.map((unit) => {
                    const checked = selectedUnitIds.includes(unit.unitId)
                    return (
                      <button
                        key={unit.unitId}
                        type="button"
                        onClick={() => {
                          if (controlledSelectedUnitIds != null && onToggleControlledUnit) {
                            onToggleControlledUnit(unit.unitId)
                            return
                          }
                          setExcludedUnitIds((prev) => {
                            const next = new Set(prev)
                            if (next.has(unit.unitId)) next.delete(unit.unitId)
                            else next.add(unit.unitId)
                            return next
                          })
                        }}
                        className={cn(
                          'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors',
                          checked
                            ? 'border-mark/50 bg-mark-soft text-mark'
                            : 'border-border/60 bg-background text-muted-foreground',
                        )}
                      >
                        <span>{unit.title}</span>
                        <span className="font-mono text-[10.5px]">
                          {unit.effectiveRating === 2 ? '困难' : '忘记'}·{unit.mainWrong}
                        </span>
                      </button>
                    )
                  })}
                </div>
              ) : null}

              <div className="flex flex-wrap gap-1.5 pt-1">
                {REMEDIATION_PROMPT_STRATEGIES.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => onSelectStrategy(s.id)}
                    className={cn(
                      'rounded-md border px-2.5 py-1 text-xs font-medium transition-colors',
                      promptStrategy === s.id
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-border/70 bg-background text-foreground hover:bg-muted/60',
                    )}
                  >
                    {s.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button
                  type="button"
                  size="sm"
                  disabled={exporting || selectedUnitIds.length === 0}
                  className="gap-1.5"
                  onClick={() => mode === 'manual' ? onCopyAttackPack(selectedUnitIds, nextCopyRoundNumber) : onConfigurePrompt?.(selectedUnitIds, nextCopyRoundNumber)}
                >
                  {exporting ? <LoaderCircle className="size-3.5 animate-spin" /> : mode === 'manual' ? <Copy className="size-3.5" /> : <Sparkles className="size-3.5" />}
                  {mode === 'manual' ? `复制第 ${nextCopyRoundNumber} 轮攻坚包` : '设置出题参数'}
                </Button>
                {promptPreviewText ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="text-xs text-muted-foreground"
                    onClick={() => setShowPromptPreview((v) => !v)}
                  >
                    {showPromptPreview ? '收起提示词' : '预览提示词'}
                  </Button>
                ) : null}
              </div>

              {showPromptPreview && promptPreviewText ? (
                <pre className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded-lg border border-border/60 bg-background p-2.5 font-mono text-[11px] leading-relaxed text-muted-foreground">
                  {promptPreviewText}
                </pre>
              ) : null}
            </section>
          ) : (
            <div className="rounded-xl border border-success/40 bg-success-soft px-3.5 py-2.5 text-xs font-medium text-success-strong">
              {mode === 'manual' ? '当前没有待攻坚错题，可导入加练题。' : '当前没有待攻坚错题。'}
            </div>
          )}

          {mode === 'automatic' ? (
            <section className="space-y-3 rounded-xl border border-border/70 bg-card p-3">
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" disabled={automatic?.phase === 'generating' || selectedUnitIds.length === 0} onClick={() => onGenerate?.(selectedUnitIds, nextCopyRoundNumber)}>
                  {automatic?.phase === 'generating' ? '正在生成…' : automatic?.phase === 'error' ? '重新生成' : `生成第 ${nextCopyRoundNumber} 轮`}
                </Button>
                {automatic?.phase === 'generating' ? <Button size="sm" variant="outline" onClick={onResetAutomatic}>取消</Button> : null}
              </div>
              {automatic && automatic.phase !== 'idle' ? <p role="status" className="text-xs text-muted-foreground">宫殿 {automatic.completed}/{automatic.total} · 已生成 {automatic.items.length} 题{automatic.skipped ? ` · 跳过 ${automatic.skipped} 项` : ''}</p> : null}
              {automatic?.error ? <p role="alert" className="text-xs text-destructive">{automatic.error}</p> : null}
              {Boolean(automatic?.items.length) && automatic?.phase !== 'generating' ? <Button onClick={() => { onImportItems(automatic?.items ?? [], automatic?.diagnoses); onResetAutomatic?.(); setImportOpen(false); onImportOpenChange?.(false) }}>开始补漏（{automatic?.items.length} 题）</Button> : null}
            </section>
          ) : (
          <section className="space-y-2.5 rounded-xl border border-border/70 bg-card p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-foreground">导入外部 AI 新题</span>
              <Button type="button" size="sm" variant="outline" className="h-7 gap-1.5 text-xs" onClick={() => void handlePasteFromClipboard()}>
                <ClipboardPaste className="size-3.5" />
                从剪贴板导入
              </Button>
            </div>
            <textarea
              value={pasteText}
              onChange={(event) => handleTextChange(event.target.value)}
              rows={5}
              placeholder='粘贴外部 AI 返回的 JSON 数组或 {"d":[...],"q":[...]}（支持 ```json 包裹）…'
              className="w-full rounded-lg border border-input bg-background px-3 py-2 font-mono text-xs leading-relaxed text-foreground focus-visible:outline-none"
            />
            {preview ? (
              <div className="space-y-1.5 rounded-lg border border-border/60 bg-muted/25 p-2.5 text-xs">
                <div className="flex items-center justify-between font-medium">
                  <span className="text-foreground">
                    可导入 {preview.items.length} 题
                    {preview.diagnoses?.length ? ` · 更新 ${preview.diagnoses.length} 条病历` : ''}
                    {preview.errors.length > 0 ? ` · 跳过 ${preview.errors.length} 项` : ''}
                  </span>
                  <span className="text-muted-foreground">
                    覆盖 {new Set(preview.items.map((i) => i.remediationMeta.unitId)).size} 个单元
                  </span>
                </div>
                {preview.errors.slice(0, 3).map((err) => (
                  <p key={err.index} className="text-[11px] text-mark">{err.message}</p>
                ))}
              </div>
            ) : null}
            <Button
              type="button"
              className="w-full gap-1.5"
              disabled={!preview || preview.items.length === 0}
              onClick={handleConfirmImport}
            >
              <Sparkles className="size-4" />
              开始补漏{preview?.items.length ? `（${preview.items.length} 题）` : ''}
            </Button>
          </section>
          )}
        </div>
      ) : currentItem ? (
        <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto pr-1">
          {diagnosisEntries.length > 0 ? (
            <QuizDiagnosisMemoryStrip
              entries={diagnosisEntries}
              onUpdateEntry={onUpdateDiagnosis}
              onRemoveEntry={onRemoveDiagnosis}
              compact
            />
          ) : null}
          {roundAllFinished ? (() => {
            const missingImportCount = activeBatchSummary?.missingImportCount ?? 0
            const hasRemainingBatch = (activeBatchSummary?.remainingUnexportedCount ?? 0) > 0
            const needsClosure = roundWrongCount > 0 || (batchLocked && missingImportCount > 0)
            const affectedUnitIds = [...new Set(
              activeItems
                .filter((item) => {
                  const st = activeStates[item.id]
                  return st?.resolved && st.correct === false
                })
                .map((item) => item.remediationMeta.unitId),
            )]
            const statusText = !needsClosure
              ? `R${activeRoundNumber} 补漏全通 · 相关单元已终评「记得」`
              : [
                  roundWrongCount > 0 ? `R${activeRoundNumber} 仍有 ${roundWrongCount} 题未通` : null,
                  missingImportCount > 0 ? `本批漏出 ${missingImportCount} 题` : null,
                ].filter(Boolean).join(' · ')
            return (
              <div
                className={cn(
                  'ma-stamp-pop flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium',
                  !needsClosure
                    ? 'border-success/45 bg-success-soft text-success-strong'
                    : 'border-mark/40 bg-mark-soft text-mark',
                )}
              >
                <span className="flex items-center gap-1.5">
                  {!needsClosure ? <CheckCircle2 className="size-4" /> : <TriangleAlert className="size-4" />}
                  {statusText}
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {!needsClosure ? (
                    <>
                      {hasRemainingBatch && onOpenNextBatch ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 px-2.5 text-xs"
                          onClick={onOpenNextBatch}
                        >
                          下一批攻坚包
                        </Button>
                      ) : null}
                      {onOpenEndRound ? (
                        <Button type="button" size="sm" className="h-7 px-2.5 text-xs" onClick={onOpenEndRound}>
                          结束本轮
                        </Button>
                      ) : null}
                    </>
                  ) : (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        disabled={automatic?.phase === 'generating'}
                        className="h-7 gap-1 px-2.5 text-xs"
                        onClick={() => {
                          onStartNextRound()
                          if (mode === 'automatic' && onGenerate && nextRoundUnitIds.length > 0) {
                            onGenerate(nextRoundUnitIds, activeRoundNumber + 1)
                          } else {
                            setImportOpen(true)
                          }
                        }}
                      >
                        {automatic?.phase === 'generating'
                          ? <><LoaderCircle className="size-3.5 animate-spin" />正在生成 R{activeRoundNumber + 1}…</>
                          : mode === 'automatic'
                            ? `继续生成 R${activeRoundNumber + 1}`
                            : `继续第 ${activeRoundNumber + 1} 轮`}
                      </Button>
                      {automatic?.phase === 'generating' && onResetAutomatic ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 px-2.5 text-xs text-foreground"
                          onClick={onResetAutomatic}
                        >
                          取消
                        </Button>
                      ) : null}
                      {onOpenEndRound ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 px-2.5 text-xs text-foreground"
                          onClick={onOpenEndRound}
                        >
                          结束本轮
                        </Button>
                      ) : null}
                      {onResolveBatch && (batchLocked || mode === 'automatic') ? (
                        <>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 px-2.5 text-xs text-foreground"
                            onClick={() => {
                              onResolveBatch('defer', affectedUnitIds)
                              onOpenNextBatch?.()
                            }}
                          >
                            先放后面，切下一批
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 px-2.5 text-xs text-foreground"
                            title="保留薄弱评分，解锁下一批"
                            onClick={() => {
                              onResolveBatch('waive', affectedUnitIds)
                              if (hasRemainingBatch) onOpenNextBatch?.()
                            }}
                          >
                            放过本批
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-7 px-2.5 text-xs text-success-strong hover:bg-success-soft"
                            title="标记已掌握并改评记得，解锁下一批"
                            onClick={() => {
                              onResolveBatch('pass', affectedUnitIds)
                              if (hasRemainingBatch) onOpenNextBatch?.()
                            }}
                          >
                            {mode === 'automatic' ? '直接记为完成' : '标已掌握'}
                          </Button>
                        </>
                      ) : null}
                    </>
                  )}
                </div>
              </div>
            )
          })() : null}

          <QuizQuestionIndexPager
            pinned
            count={activeItems.length}
            currentIndex={activeIndex}
            getItemState={(idx) => {
              const q = activeItems[idx]
              const st = activeStates[q?.id]
              return {
                done: Boolean(st?.resolved),
                correct: st?.correct,
                marked: false,
                wrong: st?.resolved === true && st.correct === false,
              }
            }}
            onSelect={onSelectIndex}
          />

          <QuizAiCardFrame isAi>
            <QuizAiMetaHeader
              question={currentItem}
              isTemp
              isCollected={currentItem.remediationMeta.savedQuestionId != null}
              collecting={collectingId === currentItem.id}
              onCollect={() => onCollectItem(currentItem)}
            />
            <QuizQuestionAnswerSurface
              question={currentItem}
              state={currentState}
              fontScalePercent={fontScalePercent}
              interactionRef={interactionRef}
              onStateChange={(updater) => onUpdateState(currentItem.id, updater)}
              onChoiceResolve={(optionId, isCorrect) => {
                const selectedIds = Array.isArray(optionId) ? optionId : [optionId]
                onUpdateState(currentItem.id, (prev) => ({
                  ...prev,
                  selectedOptionId: selectedIds[0],
                  selectedOptionIds: selectedIds,
                  resolved: true,
                  correct: isCorrect,
                }))
              }}
              onShortAnswerSubmit={() => {
                onUpdateState(currentItem.id, (prev) => ({
                  ...prev,
                  shortAnswerSubmitted: true,
                  resolved: true,
                  correct: true,
                }))
              }}
              comboScopeKey={comboScopeKey}
            />
            <QuizAiTrapNote question={currentItem} answered={Boolean(currentState.resolved)} />
            <QuizCausalReceiptStrip
              event={latestReceipt}
              onStartNextRound={() => {
                onStartNextRound()
                setImportOpen(true)
              }}
            />
          </QuizAiCardFrame>
        </div>
      ) : null}
    </div>
  )
}
