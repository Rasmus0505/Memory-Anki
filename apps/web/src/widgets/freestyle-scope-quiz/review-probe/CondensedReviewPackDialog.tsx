import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, ClipboardPaste, Copy, LoaderCircle, Sparkles } from 'lucide-react'
import { batchCreatePalaceQuizQuestionsApi } from '@/modules/quiz/domain/quiz-entity/api'
import type { AiRuntimeOptions, FreestyleCard, PalaceQuizQuestion } from '@/shared/api/contracts'
import { request } from '@/shared/api/http'
import { Button } from '@/shared/components/ui/button'
import { Checkbox } from '@/shared/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/components/ui/dialog'
import { Textarea } from '@/shared/components/ui/textarea'
import { toast } from '@/shared/feedback/toast'
import { cn } from '@/shared/lib/utils'
import { rememberPalaceQuestion } from '@/shared/study-text/studyTextLibrary'
import type { RemediationDiagnosisEntry } from '@/widgets/quiz-wrong-export/diagnosisMemory'
import type { QuizUnitBindingData } from '../quizUnitBindingData'
import type { RemediationQuestionItem } from '../remediation/remediationJsonParser'
import type { PalaceLiveSnapshot } from '../remediation/unitStatusModel'
import {
  CONDENSED_POINT_BUDGET_PRESETS,
  CONDENSED_STYLE_OPTIONS,
  loadCondensedUnitMaterials,
  packUnitsIntoCondensedBatches,
  parseCondensedReviewJson,
  readCondensedConfig,
  saveCondensedConfig,
  toCondensedReviewDraft,
  type CondensedReviewBatch,
  type CondensedReviewConfig,
  type CondensedUnitMaterial,
} from './condensedReviewModel'
import type { UnitProbePlan } from './probeReviewModel'

export interface ResolvedCondensedAiConfig {
  options: AiRuntimeOptions
  effort?: 'low' | 'medium' | 'high' | 'default'
  label?: string
}

export function CondensedReviewPackDialog({
  open,
  onOpenChange,
  palaces,
  unitPlans,
  staleUnitIds,
  cards,
  bindingData,
  questions,
  diagnosisEntries,
  resolveAiConfig,
  onOpenAiSettings,
  onImported,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  palaces: readonly PalaceLiveSnapshot[]
  unitPlans: ReadonlyMap<string, UnitProbePlan>
  staleUnitIds: readonly string[]
  cards: readonly FreestyleCard[]
  bindingData: QuizUnitBindingData | null
  questions: readonly PalaceQuizQuestion[]
  diagnosisEntries: readonly RemediationDiagnosisEntry[]
  resolveAiConfig?: () => Promise<ResolvedCondensedAiConfig | null>
  onOpenAiSettings?: () => void
  onImported: (created: PalaceQuizQuestion[]) => void
}) {
  const allUnits = useMemo(() => palaces.flatMap((p) => p.units), [palaces])
  const unitTitleById = useMemo(() => {
    const map = new Map<string, string>()
    for (const u of allUnits) map.set(u.unitId, u.title)
    return map
  }, [allUnits])

  const [selectedUnitIds, setSelectedUnitIds] = useState<string[]>([])
  const [config, setConfig] = useState<CondensedReviewConfig>(() => readCondensedConfig())
  const [materials, setMaterials] = useState<CondensedUnitMaterial[]>([])
  const [loadingMaterials, setLoadingMaterials] = useState(false)
  const [activeBatchIdx, setActiveBatchIdx] = useState(0)
  const [copiedBatches, setCopiedBatches] = useState<Set<number>>(() => new Set())
  const [importedBatches, setImportedBatches] = useState<Set<number>>(() => new Set())
  const [pasteText, setPasteText] = useState('')
  const [importing, setImporting] = useState(false)
  const [generating, setGenerating] = useState(false)
  const loadGenRef = useRef(0)

  // Initialize sensible selection when opened: stale units first, else units lacking fresh condensed pool.
  useEffect(() => {
    if (!open) return
    setConfig(readCondensedConfig())
    setActiveBatchIdx(0)
    setCopiedBatches(new Set())
    setImportedBatches(new Set())
    setPasteText('')
    if (staleUnitIds.length > 0) {
      setSelectedUnitIds([...staleUnitIds])
      return
    }
    const lackingFresh = allUnits
      .filter((u) => (unitPlans.get(u.unitId)?.freshCondensedCount ?? 0) === 0)
      .map((u) => u.unitId)
    setSelectedUnitIds(lackingFresh.length > 0 ? lackingFresh : allUnits.map((u) => u.unitId))
  }, [allUnits, open, staleUnitIds, unitPlans])

  const selectedUnits = useMemo(() => {
    const set = new Set(selectedUnitIds)
    return allUnits.filter((u) => set.has(u.unitId))
  }, [allUnits, selectedUnitIds])

  useEffect(() => {
    if (!open || selectedUnits.length === 0) {
      setMaterials([])
      return
    }
    const gen = ++loadGenRef.current
    setLoadingMaterials(true)
    void loadCondensedUnitMaterials({
      selectedUnits,
      cards,
      bindingData,
      questions,
      diagnosisEntries,
    })
      .then((loaded) => {
        if (loadGenRef.current !== gen) return
        setMaterials(loaded)
      })
      .catch(() => {
        if (loadGenRef.current === gen) setMaterials([])
      })
      .finally(() => {
        if (loadGenRef.current === gen) setLoadingMaterials(false)
      })
  }, [bindingData, cards, diagnosisEntries, open, questions, selectedUnits])

  const batches: CondensedReviewBatch[] = useMemo(
    () => packUnitsIntoCondensedBatches(materials, config),
    [config, materials],
  )

  useEffect(() => {
    if (activeBatchIdx >= batches.length && batches.length > 0) {
      setActiveBatchIdx(0)
    }
  }, [activeBatchIdx, batches.length])

  const activeBatch = batches[activeBatchIdx] ?? null

  const updateConfig = (patch: Partial<CondensedReviewConfig>) => {
    setConfig((prev) => {
      const next = { ...prev, ...patch }
      saveCondensedConfig(next)
      return next
    })
    setCopiedBatches(new Set())
    setImportedBatches(new Set())
    setActiveBatchIdx(0)
  }

  const toggleUnit = (unitId: string) => {
    setSelectedUnitIds((prev) =>
      prev.includes(unitId) ? prev.filter((id) => id !== unitId) : [...prev, unitId],
    )
    setCopiedBatches(new Set())
    setImportedBatches(new Set())
  }

  const handleCopyActiveBatch = async () => {
    if (!activeBatch) return
    if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
      toast.error('当前环境不支持写入剪贴板')
      return
    }
    try {
      await navigator.clipboard.writeText(activeBatch.prompt)
      setCopiedBatches((prev) => new Set(prev).add(activeBatch.batchIndex))
      toast.success(`已复制${activeBatch.label}（${activeBatch.units.length} 单元）`)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '复制失败')
    }
  }

  const saveParsedItems = async (items: readonly RemediationQuestionItem[], batch: CondensedReviewBatch) => {
    const packId = `condensed-${Date.now()}-b${batch.batchIndex + 1}`
    const byPalace = new Map<number, Array<ReturnType<typeof toCondensedReviewDraft>>>()
    for (const item of items) {
      const palaceId = item.palace_id ?? item.remediationMeta.palaceId
      if (!palaceId || palaceId <= 0) continue
      const list = byPalace.get(palaceId) ?? []
      list.push(
        toCondensedReviewDraft(item, {
          style: config.style,
          packId,
          unitTitleById,
          cards,
          bindingData,
        }),
      )
      byPalace.set(palaceId, list)
    }

    const createdAll: PalaceQuizQuestion[] = []
    for (const [palaceId, drafts] of byPalace.entries()) {
      const res = await batchCreatePalaceQuizQuestionsApi(palaceId, drafts)
      for (const q of res.items ?? []) {
        rememberPalaceQuestion(q)
        createdAll.push(q)
      }
    }
    if (createdAll.length === 0) {
      toast.error('未写入有效浓缩题，请检查 JSON 格式')
      return false
    }

    onImported(createdAll)
    setImportedBatches((prev) => new Set(prev).add(batch.batchIndex))
    setPasteText('')
    toast.success(`已存入浓缩复习池 ${createdAll.length} 题`)

    const nextIdx = batches.findIndex(
      (b) => b.batchIndex > batch.batchIndex && !importedBatches.has(b.batchIndex),
    )
    if (nextIdx >= 0) {
      setActiveBatchIdx(nextIdx)
    }
    return true
  }

  const handleImportPaste = async () => {
    if (!activeBatch || importing) return
    if (!pasteText.trim()) {
      toast.info('请先粘贴 AI 返回的 JSON')
      return
    }
    const parsed = parseCondensedReviewJson(pasteText, {
      batchUnits: activeBatch.units,
      cards,
      bindingData,
    })
    if (parsed.items.length === 0) {
      toast.error(parsed.errors[0]?.message ?? '未解析出有效题目')
      return
    }
    setImporting(true)
    try {
      await saveParsedItems(parsed.items, activeBatch)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '导入失败')
    } finally {
      setImporting(false)
    }
  }

  const handleBuiltInGenerate = async () => {
    if (!activeBatch || !resolveAiConfig || generating) return
    const resolvedAi = await resolveAiConfig()
    if (!resolvedAi) {
      toast.info('请先在 AI 管理中配置模型与密钥')
      onOpenAiSettings?.()
      return
    }
    setGenerating(true)
    try {
      const response = await request<{ text: string }>('/quiz-remediation/generate', {
        method: 'POST',
        body: JSON.stringify({
          prompt: activeBatch.prompt,
          ai_options: resolvedAi.options,
          reasoning_effort: resolvedAi.effort === 'default' ? undefined : resolvedAi.effort,
        }),
        persistence: false,
        timeoutMs: 200_000,
      })
      const parsed = parseCondensedReviewJson(response.text, {
        batchUnits: activeBatch.units,
        cards,
        bindingData,
      })
      if (parsed.items.length === 0) {
        toast.error(parsed.errors[0]?.message ?? 'AI 返回内容未解析出有效题目')
        return
      }
      await saveParsedItems(parsed.items, activeBatch)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '生成失败')
    } finally {
      setGenerating(false)
    }
  }

  const allImported = batches.length > 0 && importedBatches.size >= batches.length

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[88vh] max-w-2xl flex-col overflow-hidden p-0">
        <div className="shrink-0 border-b border-border/70 px-5 py-3.5">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <Sparkles className="size-4 text-ai-accent" />
              <span>浓缩复习卷</span>
              <span className="font-mono text-xs font-normal text-muted-foreground">
                已选 {selectedUnits.length}/{allUnits.length} 单元
              </span>
            </DialogTitle>
          </DialogHeader>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {/* Style & Chunk Budget */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center rounded-lg border border-border/75 bg-muted/45 p-0.5">
              {CONDENSED_STYLE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={config.style === opt.id}
                  onClick={() => updateConfig({ style: opt.id })}
                  className={cn(
                    'h-7 rounded-md px-2.5 text-xs font-medium transition-colors',
                    config.style === opt.id
                      ? 'bg-card text-foreground shadow-xs'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="inline-flex items-center gap-1 text-xs text-muted-foreground">
              <span>每包上限</span>
              {CONDENSED_POINT_BUDGET_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  aria-pressed={config.maxPointsPerPack === preset}
                  onClick={() => updateConfig({ maxPointsPerPack: preset })}
                  className={cn(
                    'h-7 rounded-md border px-2 font-mono text-xs transition-colors',
                    config.maxPointsPerPack === preset
                      ? 'border-primary/60 bg-primary/10 text-primary'
                      : 'border-border/70 bg-background text-muted-foreground hover:text-foreground',
                  )}
                >
                  {preset}点
                </button>
              ))}
            </div>
          </div>

          {/* Unit Picker */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {staleUnitIds.length > 0 ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 px-2.5 text-xs"
                  onClick={() => setSelectedUnitIds([...staleUnitIds])}
                >
                  仅老题已熟 ({staleUnitIds.length})
                </Button>
              ) : null}
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 px-2.5 text-xs"
                onClick={() =>
                  setSelectedUnitIds(
                    allUnits
                      .filter((u) => (unitPlans.get(u.unitId)?.freshCondensedCount ?? 0) === 0)
                      .map((u) => u.unitId),
                  )
                }
              >
                缺浓缩题
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 px-2 text-xs"
                onClick={() =>
                  setSelectedUnitIds(
                    selectedUnitIds.length === allUnits.length ? [] : allUnits.map((u) => u.unitId),
                  )
                }
              >
                {selectedUnitIds.length === allUnits.length ? '清空' : '全选'}
              </Button>
            </div>

            <div className="max-h-40 space-y-2 overflow-y-auto rounded-lg border border-border/70 bg-muted/20 p-2.5">
              {palaces.map((palace) => (
                <div key={palace.palaceId} className="space-y-1">
                  <div className="text-[11px] font-semibold text-muted-foreground">{palace.title}</div>
                  <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                    {palace.units.map((unit) => {
                      const plan = unitPlans.get(unit.unitId)
                      const checked = selectedUnitIds.includes(unit.unitId)
                      return (
                        <label
                          key={unit.unitId}
                          className={cn(
                            'flex cursor-pointer items-center justify-between gap-2 rounded-md border px-2 py-1.5 text-xs transition-colors',
                            checked
                              ? 'border-primary/45 bg-card text-foreground'
                              : 'border-transparent bg-transparent text-muted-foreground hover:bg-muted/40',
                          )}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <Checkbox
                              checked={checked}
                              onCheckedChange={() => toggleUnit(unit.unitId)}
                            />
                            <span className="truncate">{unit.title}</span>
                          </span>
                          <span className="shrink-0 font-mono text-[10.5px] tabular-nums">
                            {plan?.isOldQuestionsStale ? (
                              <span className="text-warning-strong">已熟</span>
                            ) : (plan?.freshCondensedCount ?? 0) > 0 ? (
                              <span className="text-ai-accent">池{plan?.freshCondensedCount}</span>
                            ) : (
                              <span className="text-muted-foreground">原{plan?.mainBankCount ?? 0}</span>
                            )}
                          </span>
                        </label>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Auto-Chunked Batch Relay */}
          <div className="space-y-2.5 rounded-xl border border-border/75 bg-card/70 p-3.5">
            {loadingMaterials ? (
              <div className="flex items-center gap-2 py-4 text-xs text-muted-foreground">
                <LoaderCircle className="size-4 animate-spin" />
                <span>正在按知识量拆包…</span>
              </div>
            ) : batches.length === 0 ? (
              <div className="py-3 text-xs text-muted-foreground">请至少选择 1 个单元</div>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-1.5">
                  {batches.map((batch) => {
                    const active = batch.batchIndex === activeBatchIdx
                    const imported = importedBatches.has(batch.batchIndex)
                    const copied = copiedBatches.has(batch.batchIndex)
                    return (
                      <button
                        key={batch.batchIndex}
                        type="button"
                        onClick={() => setActiveBatchIdx(batch.batchIndex)}
                        className={cn(
                          'inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors',
                          active
                            ? 'border-primary bg-primary/10 text-primary'
                            : imported
                              ? 'border-success/40 bg-success/10 text-success-strong'
                              : 'border-border/70 bg-background text-muted-foreground hover:text-foreground',
                        )}
                      >
                        {imported ? <Check className="size-3.5" /> : null}
                        <span>{batch.label}</span>
                        <span className="font-mono text-[10.5px] opacity-80">
                          {batch.units.length}单元·{batch.totalPoints}点
                        </span>
                        {copied && !imported ? (
                          <span className="text-[10px] text-warning-strong">已复制</span>
                        ) : null}
                      </button>
                    )
                  })}
                </div>

                {activeBatch ? (
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        disabled={generating || importing}
                        data-testid="condensed-copy-batch-btn"
                        onClick={() => void handleCopyActiveBatch()}
                      >
                        <Copy className="size-3.5" />
                        复制{activeBatch.label}
                      </Button>
                      {resolveAiConfig ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={generating || importing}
                          onClick={() => void handleBuiltInGenerate()}
                        >
                          {generating ? (
                            <LoaderCircle className="size-3.5 animate-spin" />
                          ) : (
                            <Sparkles className="size-3.5" />
                          )}
                          AI 自动生成本包
                        </Button>
                      ) : null}
                    </div>

                    <Textarea
                      value={pasteText}
                      onChange={(e) => setPasteText(e.target.value)}
                      placeholder={`将外部 AI 返回的 ${activeBatch.label} JSON 粘贴到这里…`}
                      rows={5}
                      className="font-mono text-xs"
                      data-testid="condensed-paste-textarea"
                    />

                    <div className="flex items-center justify-end gap-2">
                      <Button
                        type="button"
                        size="sm"
                        disabled={importing || !pasteText.trim()}
                        data-testid="condensed-import-batch-btn"
                        onClick={() => void handleImportPaste()}
                      >
                        {importing ? (
                          <LoaderCircle className="size-3.5 animate-spin" />
                        ) : (
                          <ClipboardPaste className="size-3.5" />
                        )}
                        存入浓缩复习池
                      </Button>
                    </div>
                  </div>
                ) : null}
              </>
            )}
          </div>
        </div>

        <DialogFooter className="shrink-0 border-t border-border/70 px-5 py-3">
          <Button
            type="button"
            variant={allImported ? 'default' : 'outline'}
            size="sm"
            onClick={() => onOpenChange(false)}
          >
            {allImported ? '完成并开始探针复习' : '关闭'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
