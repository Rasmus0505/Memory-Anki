import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import {
  ArrowRight,
  BookmarkCheck,
  BookmarkPlus,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  LoaderCircle,
  PlusCircle,
  RotateCcw,
  Settings2,
  Sparkles,
  Trash2,
} from 'lucide-react'
import {
  QuizQuestionAnswerSurface,
  QuizQuestionIndexPager,
  type QuizRuntimeState,
} from '@/modules/quiz/public'
import { Button } from '@/shared/components/ui/button'
import { toast } from '@/shared/feedback/toast'
import { cn } from '@/shared/lib/utils'
import type { StoredPreviewSession, UnitPreviewCoverage } from './previewModel'
import type { RemediationParseResult, RemediationQuestionItem } from './remediationJsonParser'
import type { LiveQuizTelemetry } from './unitStatusModel'
import type { AutomaticRemediationStatus } from './useAutomaticRemediation'

export function ChapterPreviewWorkbench({
  telemetry,
  previewSession,
  previewCoverageByUnit,
  automatic,
  automaticModelLabel,
  copying,
  collectingId,
  fontScalePercent,
  comboScopeKey,
  showInlineUnitPicker = false,
  onToggleUnit,
  onSelectAllPalaceUnits,
  onCopyPreviewPack,
  onGeneratePreview,
  onResetAutomatic,
  onOpenAiSettings,
  onParseDraft,
  onImportItems,
  onSelectIndex,
  onUpdateState,
  onCollectItem,
  onClearPreview,
  onEnterMainExam,
  onReturnToAnchor,
  interactionRef,
  onImportOpenChange,
  importOnly = false,
}: {
  telemetry: LiveQuizTelemetry
  previewSession: StoredPreviewSession
  previewCoverageByUnit: ReadonlyMap<string, UnitPreviewCoverage>
  automatic?: AutomaticRemediationStatus
  automaticModelLabel?: string | null
  copying: boolean
  collectingId: number | null
  fontScalePercent: number
  comboScopeKey: string
  showInlineUnitPicker?: boolean
  onToggleUnit: (unitId: string) => void
  onSelectAllPalaceUnits?: (unitIds: readonly string[]) => void
  onCopyPreviewPack: (unitIds: string[], options?: { focusUncoveredOnly?: boolean; retryWrongOnly?: boolean }) => void
  onGeneratePreview?: (unitIds: string[], options?: { focusUncoveredOnly?: boolean; retryWrongOnly?: boolean }) => void
  onResetAutomatic?: () => void
  onOpenAiSettings?: () => void
  onParseDraft: (rawText: string) => RemediationParseResult
  onImportItems: (items: RemediationQuestionItem[]) => void
  onSelectIndex: (index: number) => void
  onUpdateState: (questionId: number, updater: (current: QuizRuntimeState) => QuizRuntimeState) => void
  onCollectItem: (item: RemediationQuestionItem) => void
  onClearPreview: () => void
  onEnterMainExam: (unitIds: readonly string[]) => void
  onReturnToAnchor?: () => void
  interactionRef?: RefObject<HTMLDivElement | null>
  onImportOpenChange?: (open: boolean) => void
  importOnly?: boolean
}) {
  const hasItems = previewSession.items.length > 0
  const prevHasItemsRef = useRef(hasItems)
  const [prepareOpen, setPrepareOpen] = useState(importOnly || !hasItems)
  useEffect(() => {
    if (importOnly) {
      setPrepareOpen(true)
      return
    }
    if (!prevHasItemsRef.current && hasItems) {
      setPrepareOpen(false)
    }
    prevHasItemsRef.current = hasItems
  }, [hasItems, importOnly])
  useEffect(() => {
    if (!importOnly) onImportOpenChange?.(prepareOpen)
  }, [importOnly, onImportOpenChange, prepareOpen])

  const [mode, setMode] = useState<'manual' | 'automatic'>('manual')
  const [pasteText, setPasteText] = useState('')
  const [preview, setPreview] = useState<RemediationParseResult | null>(null)

  const selectedUnitIds = useMemo(() => {
    const valid = new Set(telemetry.units.map((u) => u.unitId))
    return previewSession.selectedUnitIds.filter((id) => valid.has(id))
  }, [previewSession.selectedUnitIds, telemetry.units])

  const coverageSummary = useMemo(() => {
    const targetIds = selectedUnitIds.length > 0
      ? selectedUnitIds
      : [...new Set(previewSession.items.map((item) => item.remediationMeta.unitId))]
    let totalNodes = 0
    let coveredNodes = 0
    let uncoveredNodes = 0
    for (const uid of targetIds) {
      const cov = previewCoverageByUnit.get(uid)
      if (!cov) continue
      totalNodes += cov.totalNodes
      coveredNodes += cov.coveredNodes
      uncoveredNodes += cov.uncoveredList.length
    }
    const percent = totalNodes > 0 ? Math.min(100, Math.round((coveredNodes / totalNodes) * 100)) : 0
    return { totalNodes, coveredNodes, uncoveredNodes, percent, unitCount: targetIds.length }
  }, [previewCoverageByUnit, previewSession.items, selectedUnitIds])

  const activeItems = previewSession.items
  const activeStates = previewSession.states
  const activeIndex = Math.max(0, Math.min(Math.max(0, activeItems.length - 1), previewSession.activeIndex))
  const currentItem = activeItems[activeIndex] ?? null
  const currentState = currentItem ? activeStates[currentItem.id] ?? {} : {}
  const answeredCount = activeItems.filter((item) => activeStates[item.id]?.resolved).length
  const wrongItems = activeItems.filter(
    (item) => activeStates[item.id]?.resolved && activeStates[item.id]?.correct === false,
  )
  const allFinished = activeItems.length > 0 && answeredCount === activeItems.length

  const currentUnitCoverage = currentItem
    ? previewCoverageByUnit.get(currentItem.remediationMeta.unitId)
    : undefined
  const currentUnitTitle = currentItem
    ? telemetry.unitById.get(currentItem.remediationMeta.unitId)?.title
      || telemetry.palaces.find((p) => p.palaceId === currentItem.remediationMeta.palaceId)?.title
      || ''
    : ''

  const handlePasteFromClipboard = async () => {
    if (!navigator.clipboard?.readText) {
      toast.error('当前环境不支持读取剪贴板，请直接粘贴。')
      return
    }
    try {
      const text = await navigator.clipboard.readText()
      if (!text.trim()) {
        toast.info('剪贴板为空。')
        return
      }
      setPasteText(text)
      setPreview(onParseDraft(text))
    } catch {
      toast.error('读取剪贴板失败，请手动粘贴。')
    }
  }

  const handleTextChange = (value: string) => {
    setPasteText(value)
    setPreview(value.trim() ? onParseDraft(value) : null)
  }

  const handleConfirmImport = () => {
    const result = preview ?? onParseDraft(pasteText)
    if (result.items.length === 0) {
      toast.error(result.errors[0]?.message ?? '没有可导入的预习题。')
      return
    }
    onImportItems(result.items)
    setPasteText('')
    setPreview(null)
    setPrepareOpen(false)
    onImportOpenChange?.(false)
    toast.success(`已导入 ${result.items.length} 道预习基础题。`)
  }

  const hasReturnAnchor = previewSession.returnAnchorQuestionId != null && Boolean(onReturnToAnchor)
  const targetUnitsForExam = selectedUnitIds.length > 0
    ? selectedUnitIds
    : [...new Set(activeItems.map((item) => item.remediationMeta.unitId))]

  return (
    <div data-testid="chapter-preview-workbench" className="flex min-h-0 flex-1 flex-col gap-3">
      {!importOnly ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {hasItems ? (
              <span className="font-mono text-xs tabular-nums text-preview-accent">
                已练 {answeredCount}/{activeItems.length}
              </span>
            ) : null}
            {coverageSummary.totalNodes > 0 ? (
              <div className="flex items-center gap-2">
                <div className="h-1.5 w-20 overflow-hidden rounded-full bg-preview-accent-soft">
                  <div
                    className="h-full bg-preview-accent transition-all"
                    style={{ width: `${coverageSummary.percent}%` }}
                  />
                </div>
                <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                  覆盖 {coverageSummary.coveredNodes}/{coverageSummary.totalNodes}
                </span>
              </div>
            ) : null}
          </div>

          <div className="flex items-center gap-1.5">
            {hasReturnAnchor ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 gap-1 px-2.5 text-xs"
                onClick={onReturnToAnchor}
              >
                回到刚才真题
                <ArrowRight className="size-3.5" />
              </Button>
            ) : targetUnitsForExam.length > 0 ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 gap-1 px-2.5 text-xs"
                onClick={() => onEnterMainExam(targetUnitsForExam)}
              >
                进入本节真题
                <ArrowRight className="size-3.5" />
              </Button>
            ) : null}

            <Button
              type="button"
              size="sm"
              variant={prepareOpen ? 'default' : 'outline'}
              className="h-7 gap-1 px-2.5 text-xs"
              onClick={() => setPrepareOpen((v) => !v)}
            >
              <PlusCircle className="size-3.5" />
              {coverageSummary.uncoveredNodes > 0 ? `补齐 ${coverageSummary.uncoveredNodes} 点` : '生成预习题'}
            </Button>

            {hasItems ? (
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label="清空预习题"
                title="清空预习题"
                className="size-7 text-muted-foreground hover:text-mark"
                onClick={onClearPreview}
              >
                <Trash2 className="size-3.5" />
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}

      {prepareOpen || importOnly ? (
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant={mode === 'manual' ? 'default' : 'outline'}
                disabled={automatic?.phase === 'generating'}
                onClick={() => setMode('manual')}
              >
                手动复制 / 导入
              </Button>
              <Button
                type="button"
                size="sm"
                variant={mode === 'automatic' ? 'default' : 'outline'}
                onClick={() => setMode('automatic')}
              >
                自动生成
              </Button>
            </div>
            <span className="font-mono text-xs tabular-nums text-muted-foreground">
              {selectedUnitIds.length > 0
                ? `已圈选 ${selectedUnitIds.length} 单元`
                : '请在右侧目录勾选章节或单元'}
            </span>
          </div>

          {showInlineUnitPicker && telemetry.palaces.length > 0 ? (
            <section className="space-y-2 rounded-xl border border-preview-border/50 bg-preview-surface/50 p-3">
              {telemetry.palaces.map((palace) => {
                const palaceUnitIds = palace.units.map((u) => u.unitId)
                const allChecked = palaceUnitIds.length > 0 && palaceUnitIds.every((id) => selectedUnitIds.includes(id))
                return (
                  <div key={palace.palaceId} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-semibold text-foreground">{palace.title}</span>
                      {onSelectAllPalaceUnits ? (
                        <button
                          type="button"
                          onClick={() => onSelectAllPalaceUnits(palaceUnitIds)}
                          className="text-[11px] font-medium text-preview-accent"
                        >
                          {allChecked ? '取消整章' : '整章'}
                        </button>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {palace.units.map((unit) => {
                        const checked = selectedUnitIds.includes(unit.unitId)
                        const cov = previewCoverageByUnit.get(unit.unitId)
                        return (
                          <button
                            key={unit.unitId}
                            type="button"
                            onClick={() => onToggleUnit(unit.unitId)}
                            className={cn(
                              'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors',
                              checked
                                ? 'border-preview-border bg-preview-accent-soft text-preview-accent'
                                : 'border-border/60 bg-background text-muted-foreground',
                            )}
                          >
                            <span>{unit.title}</span>
                            {cov && cov.totalNodes > 0 ? (
                              <span className="font-mono text-[10.5px] opacity-80">{cov.percent}%</span>
                            ) : null}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )
              })}
            </section>
          ) : null}

          {mode === 'automatic' ? (
            <section className="space-y-3 rounded-xl border border-preview-border/55 bg-preview-surface/55 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={automatic?.phase === 'generating' || selectedUnitIds.length === 0}
                  onClick={() => onGeneratePreview?.(selectedUnitIds, { focusUncoveredOnly: coverageSummary.uncoveredNodes > 0 })}
                >
                  {automatic?.phase === 'generating'
                    ? '正在生成…'
                    : coverageSummary.uncoveredNodes > 0
                      ? `补齐剩余 ${coverageSummary.uncoveredNodes} 点`
                      : `生成预习题（${selectedUnitIds.length} 单元）`}
                </Button>
                {wrongItems.length > 0 ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={automatic?.phase === 'generating'}
                    onClick={() => onGeneratePreview?.(targetUnitsForExam, { retryWrongOnly: true })}
                  >
                    <RotateCcw className="size-3.5" />
                    再练预习错题（{wrongItems.length}）
                  </Button>
                ) : null}
                {automatic?.phase === 'generating' ? (
                  <Button type="button" size="sm" variant="outline" onClick={onResetAutomatic}>
                    取消
                  </Button>
                ) : null}
                {onOpenAiSettings ? (
                  <Button
                    type="button"
                    size="sm"
                    variant={automaticModelLabel ? 'ghost' : 'outline'}
                    className="gap-1.5 text-xs text-muted-foreground hover:text-foreground"
                    disabled={automatic?.phase === 'generating'}
                    onClick={onOpenAiSettings}
                  >
                    <Settings2 className="size-3.5" />
                    {automaticModelLabel || '去配置 AI'}
                  </Button>
                ) : null}
              </div>
              {automatic && automatic.phase !== 'idle' ? (
                <p role="status" className="text-xs text-muted-foreground">
                  分片 {automatic.completed}/{automatic.total} · 已生成 {automatic.items.length} 题
                  {automatic.skipped ? ` · 跳过 ${automatic.skipped} 项` : ''}
                </p>
              ) : null}
              {automatic?.error ? <p role="alert" className="text-xs text-destructive">{automatic.error}</p> : null}
              {Boolean(automatic?.items.length) && automatic?.phase !== 'generating' ? (
                <Button
                  type="button"
                  onClick={() => {
                    onImportItems(automatic?.items ?? [])
                    onResetAutomatic?.()
                    setPrepareOpen(false)
                    onImportOpenChange?.(false)
                  }}
                >
                  开始预习（{automatic?.items.length} 题）
                </Button>
              ) : null}
            </section>
          ) : (
            <section className="space-y-3 rounded-xl border border-preview-border/55 bg-preview-surface/45 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={copying || selectedUnitIds.length === 0}
                  className="gap-1.5"
                  onClick={() => onCopyPreviewPack(selectedUnitIds, { focusUncoveredOnly: coverageSummary.uncoveredNodes > 0 })}
                >
                  {copying ? <LoaderCircle className="size-3.5 animate-spin" /> : <Copy className="size-3.5" />}
                  {coverageSummary.uncoveredNodes > 0
                    ? `复制补齐包（剩 ${coverageSummary.uncoveredNodes} 点）`
                    : `复制预习包（${selectedUnitIds.length} 单元）`}
                </Button>
                {wrongItems.length > 0 ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={copying}
                    className="gap-1.5"
                    onClick={() => onCopyPreviewPack(targetUnitsForExam, { retryWrongOnly: true })}
                  >
                    <RotateCcw className="size-3.5" />
                    复制预习错题巩固包（{wrongItems.length}）
                  </Button>
                ) : null}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="ml-auto gap-1.5"
                  onClick={() => void handlePasteFromClipboard()}
                >
                  <ClipboardPaste className="size-3.5" />
                  从剪贴板导入
                </Button>
              </div>
              <textarea
                value={pasteText}
                onChange={(e) => handleTextChange(e.target.value)}
                rows={5}
                placeholder="粘贴 AI 返回的预习 JSON（支持 {&quot;q&quot;:[...]} 或 [...]）…"
                className="w-full rounded-lg border border-input bg-background px-3 py-2 font-mono text-xs leading-relaxed text-foreground focus-visible:outline-none"
              />
              {preview ? (
                <div className="space-y-1 rounded-lg border border-border/60 bg-background/80 p-2.5 text-xs">
                  <div className="flex items-center justify-between font-medium">
                    <span className="text-foreground">
                      可导入 {preview.items.length} 题
                      {preview.errors.length > 0 ? ` · 跳过 ${preview.errors.length} 项` : ''}
                    </span>
                    <span className="text-preview-accent">
                      覆盖 {new Set(preview.items.flatMap((i) => i.remediationMeta.coveredNodes ?? [])).size} 知识点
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
                开始预习{preview?.items.length ? `（${preview.items.length} 题）` : ''}
              </Button>
            </section>
          )}
        </div>
      ) : currentItem ? (
        <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto pr-1">
          {allFinished ? (
            <div
              className={cn(
                'ma-stamp-pop flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium',
                wrongItems.length === 0
                  ? 'border-success/45 bg-success-soft text-success-strong'
                  : 'border-preview-border bg-preview-accent-soft text-preview-accent',
              )}
            >
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="size-4" />
                {wrongItems.length === 0
                  ? '本批预习全通'
                  : `预习已练完 · ${wrongItems.length} 题可再巩固`}
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {wrongItems.length > 0 ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 px-2.5 text-xs"
                    onClick={() => setPrepareOpen(true)}
                  >
                    再练预习错题
                  </Button>
                ) : null}
                {coverageSummary.uncoveredNodes > 0 ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 px-2.5 text-xs"
                    onClick={() => setPrepareOpen(true)}
                  >
                    补齐剩余 {coverageSummary.uncoveredNodes} 点
                  </Button>
                ) : null}
                <Button
                  type="button"
                  size="sm"
                  className="h-7 gap-1 px-2.5 text-xs"
                  onClick={() => (hasReturnAnchor ? onReturnToAnchor?.() : onEnterMainExam(targetUnitsForExam))}
                >
                  {hasReturnAnchor ? '回到刚才真题' : '进入本节真题'}
                  <ArrowRight className="size-3.5" />
                </Button>
              </div>
            </div>
          ) : null}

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

          <div className="ma-preview-quiz-card rounded-xl border p-3.5">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2 text-xs">
                <span className="truncate font-medium text-preview-accent">
                  {currentUnitTitle || '章节预习'}
                </span>
                {currentUnitCoverage && currentUnitCoverage.totalNodes > 0 ? (
                  <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
                    覆盖 {currentUnitCoverage.coveredNodes}/{currentUnitCoverage.totalNodes}
                  </span>
                ) : null}
              </div>
              <Button
                type="button"
                size="sm"
                variant={currentItem.remediationMeta.savedQuestionId != null ? 'secondary' : 'outline'}
                disabled={currentItem.remediationMeta.savedQuestionId != null || collectingId === currentItem.id}
                className="h-7 gap-1 px-2.5 text-xs"
                onClick={() => onCollectItem(currentItem)}
              >
                {currentItem.remediationMeta.savedQuestionId != null ? (
                  <BookmarkCheck className="size-3.5" />
                ) : (
                  <BookmarkPlus className="size-3.5" />
                )}
                {currentItem.remediationMeta.savedQuestionId != null
                  ? '已收录'
                  : collectingId === currentItem.id
                    ? '收录中…'
                    : '收录进题库'}
              </Button>
            </div>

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

            {currentState.resolved && currentItem.remediationMeta.trapNote ? (
              <div className="mt-2 rounded-lg border border-preview-border/45 bg-preview-accent-soft/75 px-3 py-1.5 text-xs text-preview-accent">
                <span className="font-semibold">记忆抓手：</span>
                {currentItem.remediationMeta.trapNote}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  )
}
