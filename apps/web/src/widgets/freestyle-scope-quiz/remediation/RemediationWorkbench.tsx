import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { ArrowLeft, CheckCircle2, ClipboardPaste, Copy, LoaderCircle, PlusCircle, Sparkles, TriangleAlert } from 'lucide-react'
import {
  QuizQuestionAnswerSurface,
  QuizQuestionIndexPager,
  type QuizRuntimeState,
} from '@/modules/quiz/public'
import { Button } from '@/shared/components/ui/button'
import { toast } from '@/shared/feedback/toast'
import { cn } from '@/shared/lib/utils'
import {
  REMEDIATION_PROMPT_STRATEGIES,
  buildRemediationPromptHeader,
  type PriorRoundWrongRecord,
  type RemediationPromptStrategy,
  type UnitDiagnosisContext,
} from '@/widgets/quiz-wrong-export/remediationPrompts'
import { QuizAiCardFrame, QuizAiMetaHeader, QuizAiTrapNote } from './QuizAiCardChrome'
import { QuizCausalReceiptStrip } from './QuizCausalReceiptStrip'
import type { RemediationParseResult, RemediationQuestionItem } from './remediationJsonParser'
import type { RemediationRound } from './useRemediationSession'
import type { AutomaticRemediationStatus } from './useAutomaticRemediation'
import type { CausalEvent, LiveQuizTelemetry } from './unitStatusModel'

export function RemediationWorkbench({
  automatic,
  automaticModel,
  automaticProtocol,
  automaticEffort,
  onSelectEffort,
  onGenerate,
  onConfigureAutomatic,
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
  batchLocked = false,
  activeBatchSummary,
  onResolveBatch,
  onOpenNextBatch,
  interactionRef,
  onImportOpenChange,
}: {
  automaticProtocol?: string
  automaticModel?: string
  automaticEffort?: 'default' | 'low' | 'medium' | 'high'
  onSelectEffort?: (effort: 'default' | 'low' | 'medium' | 'high') => void
  automatic?: AutomaticRemediationStatus
  onGenerate?: (unitIds: string[], round: number) => void
  onConfigureAutomatic?: () => void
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
  exporting: boolean
  collectingId: number | null
  latestReceipt: CausalEvent | null
  fontScalePercent: number
  comboScopeKey: string
  onSelectStrategy: (strategy: RemediationPromptStrategy) => void
  onCopyAttackPack: (selectedUnitIds: string[], roundNum: number) => void
  onParseDraft: (rawText: string, roundNum: number) => RemediationParseResult
  onImportItems: (items: RemediationQuestionItem[]) => void
  onSelectRound: (roundNumber: number) => void
  onSelectIndex: (index: number) => void
  onUpdateState: (questionId: number, updater: (current: QuizRuntimeState) => QuizRuntimeState) => void
  onCollectItem: (item: RemediationQuestionItem) => void
  onStartNextRound: () => void
  onBackToMain?: () => void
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
}) {
  const hasCurrentRoundItems = Boolean(currentRound && currentRound.items.length > 0)
  const prevHasCurrentRoundItemsRef = useRef(hasCurrentRoundItems)
  const [importOpen, setImportOpen] = useState(!hasCurrentRoundItems)
  useEffect(() => {
    if (!prevHasCurrentRoundItemsRef.current && hasCurrentRoundItems) {
      setImportOpen(false)
    }
    prevHasCurrentRoundItemsRef.current = hasCurrentRoundItems
  }, [hasCurrentRoundItems])
  useEffect(() => {
    onImportOpenChange?.(importOpen)
  }, [importOpen, onImportOpenChange])
  const [mode, setMode] = useState<'manual' | 'automatic'>('manual')
  const [pasteText, setPasteText] = useState('')
  const [preview, setPreview] = useState<RemediationParseResult | null>(null)
  const [excludedUnitIds, setExcludedUnitIds] = useState<Set<string>>(() => new Set())
  const [showPromptPreview, setShowPromptPreview] = useState(false)

  const weakUnits = telemetry.weakUnits
  const selectedUnitIds = useMemo(
    () => weakUnits.filter((u) => !excludedUnitIds.has(u.unitId)).map((u) => u.unitId),
    [excludedUnitIds, weakUnits],
  )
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
    }),
    [nextCopyRoundNumber, priorRoundWrongs, promptStrategy, unitDiagnoses],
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
    onImportItems(result.items)
    setPasteText('')
    setPreview(null)
    setImportOpen(false)
    toast.success(`已导入 ${result.items.length} 道 AI 补漏题（R${result.items[0].remediationMeta.round}）。`)
  }

  const activeItems = currentRound?.items ?? []
  const activeStates = currentRound?.states ?? {}
  const currentItem = activeItems[activeIndex] ?? null
  const currentState = currentItem ? activeStates[currentItem.id] ?? {} : {}
  const roundAnsweredCount = activeItems.filter((item) => activeStates[item.id]?.resolved).length
  const roundWrongCount = activeItems.filter((item) => activeStates[item.id]?.resolved && activeStates[item.id]?.correct === false).length
  const roundAllFinished = activeItems.length > 0 && roundAnsweredCount === activeItems.length

  return (
    <div data-testid="remediation-workbench" className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {onBackToMain ? (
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
        <Button
          type="button"
          size="sm"
          variant={importOpen ? 'default' : 'outline'}
          className="h-7 gap-1 px-2.5 text-xs"
          onClick={() => setImportOpen((v) => !v)}
        >
          <PlusCircle className="size-3.5" />
          {mode === 'manual' ? '导入新题' : '准备新题'}
        </Button>
      </div>

      <div className="flex gap-2">
        <Button size="sm" variant={mode === 'manual' ? 'default' : 'outline'} disabled={automatic?.phase === 'generating'} onClick={() => setMode('manual')}>手动复制 / 导入</Button>
        <Button size="sm" variant={mode === 'automatic' ? 'default' : 'outline'} onClick={() => { setMode('automatic'); setImportOpen(true) }}>自动生成</Button>
      </div>
      {importOpen ? (
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
          {weakUnits.length > 0 ? (
            <section className="space-y-2 rounded-xl border border-border/70 bg-muted/20 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-foreground">
                  待攻坚单元（第 {nextCopyRoundNumber} 轮）
                </span>
                <span className="font-mono text-[11px] text-muted-foreground">
                  已选 {selectedUnitIds.length} 单元 · {selectedWrongCount} 错题
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {weakUnits.map((unit) => {
                  const checked = selectedUnitIds.includes(unit.unitId)
                  return (
                    <button
                      key={unit.unitId}
                      type="button"
                      onClick={() => {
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
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" disabled={automatic?.phase === 'generating'} onClick={onConfigureAutomatic}>选择模型</Button>
                <Button size="sm" disabled={automatic?.phase === 'generating' || selectedUnitIds.length === 0} onClick={() => onGenerate?.(selectedUnitIds, nextCopyRoundNumber)}>
                  {automatic?.phase === 'generating' ? '正在生成…' : automatic?.phase === 'error' ? '重新生成' : `生成第 ${nextCopyRoundNumber} 轮`}
                </Button>
                {automatic?.phase === 'generating' ? <Button size="sm" variant="outline" onClick={onResetAutomatic}>取消</Button> : null}
              </div>
              {automaticModel ? <p className="text-xs text-muted-foreground">{automaticModel}</p> : null}
              {automaticModel ? <label className="flex items-center gap-2 text-xs">{automaticProtocol === 'gemini' ? 'Gemini 思考强度' : '思考强度（需模型支持）'}<select aria-label="思考强度" value={automaticEffort} disabled={automatic?.phase === 'generating'} onChange={(event) => onSelectEffort?.(event.target.value as 'default' | 'low' | 'medium' | 'high')}><option value="default">模型默认</option><option value="low">低</option>{automaticModel?.includes('gemini-3') && automaticModel?.includes('pro') ? null : <option value="medium">中</option>}<option value="high">高</option></select></label> : null}
              {automatic && automatic.phase !== 'idle' ? <p role="status" className="text-xs text-muted-foreground">宫殿 {automatic.completed}/{automatic.total} · 已生成 {automatic.items.length} 题{automatic.skipped ? ` · 跳过 ${automatic.skipped} 项` : ''}</p> : null}
              {automatic?.error ? <p role="alert" className="text-xs text-destructive">{automatic.error}</p> : null}
              {Boolean(automatic?.items.length) && automatic?.phase !== 'generating' ? <Button onClick={() => { onImportItems(automatic?.items ?? []); onResetAutomatic?.(); setImportOpen(false) }}>开始补漏（{automatic?.items.length} 题）</Button> : null}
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
              placeholder="粘贴外部 AI 返回的 JSON 数组（支持 ```json 包裹）…"
              className="w-full rounded-lg border border-input bg-background px-3 py-2 font-mono text-xs leading-relaxed text-foreground focus-visible:outline-none"
            />
            {preview ? (
              <div className="space-y-1.5 rounded-lg border border-border/60 bg-muted/25 p-2.5 text-xs">
                <div className="flex items-center justify-between font-medium">
                  <span className="text-foreground">
                    可导入 {preview.items.length} 题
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
                      {onBackToMain ? (
                        <Button type="button" size="sm" className="h-7 px-2.5 text-xs" onClick={onBackToMain}>
                          返回主线
                        </Button>
                      ) : null}
                    </>
                  ) : (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        className="h-7 gap-1 px-2.5 text-xs"
                        onClick={() => {
                          onStartNextRound()
                          setImportOpen(true)
                        }}
                      >
                        继续第 {activeRoundNumber + 1} 轮
                      </Button>
                      {onResolveBatch && batchLocked ? (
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
                            标已掌握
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
