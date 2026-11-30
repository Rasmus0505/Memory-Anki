import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  ClipboardPaste,
  Copy,
  LoaderCircle,
  Settings2,
  Sparkles,
} from 'lucide-react'
import { batchCreatePalaceQuizQuestionsApi } from '@/modules/quiz/domain/quiz-entity/api'
import type {
  AiRuntimeOptions,
  FreestyleCard,
  PalaceQuizQuestion,
} from '@/shared/api/contracts'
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
import { Input } from '@/shared/components/ui/input'
import { Textarea } from '@/shared/components/ui/textarea'
import { toast } from '@/shared/feedback/toast'
import { cn } from '@/shared/lib/utils'
import { rememberPalaceQuestion } from '@/shared/study-text/studyTextLibrary'
import type { AttackPackQuestionType } from '@/widgets/quiz-wrong-export/attackPackConfig'
import type { QuizUnitBindingData } from '../quizUnitBindingData'
import type { RemediationQuestionItem } from './remediationJsonParser'
import {
  buildSupplementPackJobs,
  parseSupplementQuestionsJson,
  readSupplementConfig,
  saveSupplementConfig,
  SUPPLEMENT_COUNT_OPTIONS,
  SUPPLEMENT_DIFFICULTY_OPTIONS,
  SUPPLEMENT_QUESTION_TYPE_OPTIONS,
  SUPPLEMENT_TYPE_MODE_OPTIONS,
  toSupplementQuestionDraft,
  type SupplementQuestionsConfig,
} from './supplementQuestionsModel'
import type { PalaceLiveSnapshot } from './unitStatusModel'
import { SupplementQuestionPreview } from './SupplementQuestionPreview'

export interface ResolvedSupplementAiConfig {
  options: AiRuntimeOptions
  effort?: 'low' | 'medium' | 'high' | 'default'
  label?: string
}

const FIXED_TOTAL_PRESETS = [5, 10, 15] as const
const PER_UNIT_PRESETS = [1, 2, 3] as const

export function PalaceSupplementQuestionsDialog({
  open,
  onOpenChange,
  palaces,
  initialPalaceId,
  cards,
  bindingData,
  resolveAiConfig,
  aiModelLabel,
  onOpenAiSettings,
  onImported,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  palaces: readonly PalaceLiveSnapshot[]
  initialPalaceId: number | null
  cards: readonly FreestyleCard[]
  bindingData: QuizUnitBindingData | null
  resolveAiConfig: () => Promise<ResolvedSupplementAiConfig | null>
  aiModelLabel?: string | null
  onOpenAiSettings: () => void
  onImported: (
    createdQuestions: PalaceQuizQuestion[],
    options: { addToCurrentStream: boolean },
  ) => void
}) {
  const [step, setStep] = useState<'config' | 'preview'>('config')
  const [selectedPalaceIds, setSelectedPalaceIds] = useState<number[]>([])
  const [config, setConfig] = useState<SupplementQuestionsConfig>(() => readSupplementConfig())
  const [pasteOpen, setPasteOpen] = useState(false)
  const [pasteText, setPasteText] = useState('')
  const [copying, setCopying] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [genProgress, setGenProgress] = useState<{ done: number; total: number }>({ done: 0, total: 0 })
  const [candidates, setCandidates] = useState<RemediationQuestionItem[]>([])
  const [editingId, setEditingId] = useState<number | null>(null)
  const [addToCurrentStream, setAddToCurrentStream] = useState(true)
  const [importing, setImporting] = useState(false)
  const abortRef = useRef<AbortController | null>(null)

  const activeSessionRef = useRef<number | null | undefined>(undefined)
  const sessionVersionRef = useRef(0)
  const importLockRef = useRef(false)

  useEffect(() => {
    if (!open) {
      activeSessionRef.current = undefined
      sessionVersionRef.current += 1
      abortRef.current?.abort()
      abortRef.current = null
      setGenerating(false)
      return
    }
    if (activeSessionRef.current === initialPalaceId) return
    activeSessionRef.current = initialPalaceId
    sessionVersionRef.current += 1
    abortRef.current?.abort()
    abortRef.current = null
    setGenerating(false)
    setCopying(false)
    setStep('config')
    setConfig(readSupplementConfig())
    setPasteOpen(false)
    setPasteText('')
    setCandidates([])
    setEditingId(null)
    setAddToCurrentStream(true)
    if (initialPalaceId != null && palaces.some((p) => p.palaceId === initialPalaceId)) {
      setSelectedPalaceIds([initialPalaceId])
    } else if (palaces.length > 0) {
      setSelectedPalaceIds([palaces[0].palaceId])
    } else {
      setSelectedPalaceIds([])
    }
  }, [initialPalaceId, open, palaces])

  useEffect(() => () => {
    sessionVersionRef.current += 1
    abortRef.current?.abort()
  }, [])

  const selectedPalaces = useMemo(() => {
    const idSet = new Set(selectedPalaceIds)
    return palaces.filter((p) => idSet.has(p.palaceId))
  }, [palaces, selectedPalaceIds])

  const palaceTitleById = useMemo(() => {
    const map = new Map<number, string>()
    for (const p of palaces) map.set(p.palaceId, p.title)
    return map
  }, [palaces])

  const updateConfig = (patch: Partial<SupplementQuestionsConfig>) => {
    setConfig((prev) => {
      const next = { ...prev, ...patch }
      saveSupplementConfig(next)
      return next
    })
  }

  const togglePalace = (palaceId: number) => {
    setSelectedPalaceIds((prev) => (
      prev.includes(palaceId)
        ? prev.filter((id) => id !== palaceId)
        : [...prev, palaceId]
    ))
  }

  const toggleQuestionType = (type: AttackPackQuestionType) => {
    const exists = config.selectedTypes.includes(type)
    if (exists && config.selectedTypes.length <= 1) return
    const next = exists
      ? config.selectedTypes.filter((t) => t !== type)
      : [...config.selectedTypes, type]
    updateConfig({ selectedTypes: next })
  }

  const handleCopyPrompt = async () => {
    if (selectedPalaces.length === 0) {
      toast.info('请先选择记忆宫殿')
      return
    }
    const version = sessionVersionRef.current
    setCopying(true)
    try {
      const { combinedPrompt } = await buildSupplementPackJobs({
        selectedPalaces,
        cards,
        bindingData,
        config,
      })
      if (version !== sessionVersionRef.current) return
      if (!combinedPrompt.trim()) {
        toast.error('未能生成提示词')
        return
      }
      if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
        toast.error('当前环境不支持写入剪贴板')
        return
      }
      await navigator.clipboard.writeText(combinedPrompt)
      if (version !== sessionVersionRef.current) return
      toast.success('已复制提示词')
      setPasteOpen(true)
    } catch (error) {
      if (version === sessionVersionRef.current) toast.error(error instanceof Error ? error.message : '复制失败')
    } finally {
      if (version === sessionVersionRef.current) setCopying(false)
    }
  }

  const handleParseExternalJson = () => {
    if (selectedPalaces.length === 0) {
      toast.info('请先选择记忆宫殿')
      return
    }
    if (!pasteText.trim()) {
      toast.info('请先粘贴 AI 返回的 JSON')
      return
    }
    const result = parseSupplementQuestionsJson(pasteText, {
      selectedPalaces,
      cards,
      bindingData,
      fallbackPalaceId: selectedPalaces[0]?.palaceId ?? null,
    })
    if (result.items.length === 0) {
      toast.error(result.errors[0]?.message ?? '未解析出有效题目')
      return
    }
    setCandidates(result.items)
    setEditingId(null)
    setStep('preview')
    if (result.errors.length > 0) {
      toast.info(`已解析 ${result.items.length} 题，跳过 ${result.errors.length} 条格式异常`)
    }
  }

  const handleBuiltInGenerate = async () => {
    if (selectedPalaces.length === 0) {
      toast.info('请先选择记忆宫殿')
      return
    }
    if (abortRef.current) return
    const controller = new AbortController()
    abortRef.current = controller
    setGenerating(true)
    setGenProgress({ done: 0, total: selectedPalaces.length })
    try {
      const resolvedAi = await resolveAiConfig()
      if (controller.signal.aborted) return
      if (!resolvedAi) {
        toast.info('请先在 AI 管理中配置模型与密钥')
        onOpenAiSettings()
        return
      }
      const { jobs } = await buildSupplementPackJobs({
        selectedPalaces,
        cards,
        bindingData,
        config,
      })
      if (controller.signal.aborted) return
      if (jobs.length === 0) {
        toast.info('请先选择记忆宫殿')
        return
      }
      setGenProgress({ done: 0, total: jobs.length })
      const collected: RemediationQuestionItem[] = []
      let skipped = 0
      const effort = resolvedAi.effort === 'default' ? undefined : resolvedAi.effort
      for (let i = 0; i < jobs.length; i += 1) {
        if (controller.signal.aborted) return
        const job = jobs[i]
        const response = await request<{ text: string }>('/quiz-remediation/generate', {
          method: 'POST',
          body: JSON.stringify({
            prompt: job.prompt,
            ai_options: resolvedAi.options,
            reasoning_effort: effort,
          }),
          persistence: false,
          timeoutMs: 200_000,
          signal: controller.signal,
        })
        if (controller.signal.aborted) return
        const parsed = parseSupplementQuestionsJson(response.text, {
          selectedPalaces,
          cards,
          bindingData,
          fallbackPalaceId: job.palaceId,
        })
        collected.push(...parsed.items)
        skipped += parsed.errors.length
        setGenProgress({ done: i + 1, total: jobs.length })
      }
      if (collected.length === 0) {
        toast.error('AI 未返回可用题目，请重试')
        return
      }
      setCandidates(collected)
      setEditingId(null)
      setStep('preview')
      if (skipped > 0) {
        toast.info(`已生成 ${collected.length} 题，跳过 ${skipped} 条格式异常`)
      }
    } catch (error) {
      if (controller.signal.aborted) return
      toast.error(error instanceof Error ? error.message : '生成失败')
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null
        setGenerating(false)
      }
    }
  }

  const handleConfirmImport = async () => {
    if (candidates.length === 0 || importLockRef.current) return
    importLockRef.current = true
    setImporting(true)
    try {
      const grouped = new Map<number, RemediationQuestionItem[]>()
      const fallbackId = selectedPalaces[0]?.palaceId ?? 0
      for (const item of candidates) {
        const pid = item.palace_id || item.remediationMeta.palaceId || fallbackId
        if (!pid) continue
        const bucket = grouped.get(pid) ?? []
        bucket.push(item)
        grouped.set(pid, bucket)
      }
      if (grouped.size === 0) {
        toast.error('未找到目标记忆宫殿')
        return
      }
      let createdCount = 0
      for (const [palaceId, items] of grouped.entries()) {
        const drafts = items.map(toSupplementQuestionDraft)
        const res = await batchCreatePalaceQuizQuestionsApi(palaceId, drafts)
        const saved = res.items ?? []
        for (const q of saved) {
          rememberPalaceQuestion(q)
          createdCount += 1
        }
        setCandidates((prev) => prev.filter((item) => !items.some((savedItem) => savedItem.id === item.id)))
        onImported(saved, { addToCurrentStream })
      }
      toast.success(
        addToCurrentStream
          ? `已导入 ${createdCount} 题并加入当前刷题流`
          : `已导入 ${createdCount} 题到宫殿题库`,
      )
      onOpenChange(false)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '导入失败')
    } finally {
      importLockRef.current = false
      setImporting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!importLockRef.current) onOpenChange(next) }}>
      <DialogContent className="flex max-h-[88vh] max-w-2xl flex-col gap-0 overflow-hidden p-0">
        <DialogHeader>
          <div className="flex items-center justify-between gap-2">
            <DialogTitle className="text-base">
              {step === 'config' ? '补充题目' : `预览并导入（${candidates.length}）`}
            </DialogTitle>
            {step === 'preview' ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 px-2 text-xs"
                disabled={importing}
                onClick={() => {
                  setEditingId(null)
                  setStep('config')
                }}
              >
                <ArrowLeft className="size-3.5" />
                修改参数
              </Button>
            ) : null}
          </div>
        </DialogHeader>

        {step === 'config' ? (
          <>
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
              {/* 记忆宫殿（多选） */}
              <section className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-foreground">
                    记忆宫殿（{selectedPalaces.length}/{palaces.length}）
                  </span>
                  {palaces.length > 1 ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setSelectedPalaceIds(palaces.map((p) => p.palaceId))}
                        className="text-[11px] text-muted-foreground hover:text-foreground"
                      >
                        全选
                      </button>
                      {initialPalaceId != null ? (
                        <button
                          type="button"
                          onClick={() => setSelectedPalaceIds([initialPalaceId])}
                          className="text-[11px] text-muted-foreground hover:text-foreground"
                        >
                          仅当前
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
                <div className="max-h-36 space-y-1 overflow-y-auto rounded-lg border border-border/70 bg-muted/20 p-1.5">
                  {palaces.map((palace) => {
                    const checked = selectedPalaceIds.includes(palace.palaceId)
                    const totalQ = palace.units.reduce((sum, u) => sum + u.mainTotal, 0)
                    return (
                      <label
                        key={palace.palaceId}
                        className={cn(
                          'flex cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1.5 text-xs transition-colors',
                          checked ? 'bg-primary-soft/60 text-foreground' : 'hover:bg-muted/50 text-muted-foreground',
                        )}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <Checkbox
                            checked={checked}
                            onCheckedChange={() => togglePalace(palace.palaceId)}
                          />
                          <span className="truncate font-medium text-foreground">{palace.title}</span>
                        </span>
                        <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
                          {totalQ > 0 ? `${totalQ} 题` : '无题'}
                        </span>
                      </label>
                    )
                  })}
                </div>
              </section>

              {/* 难度档位 */}
              <section className="space-y-2">
                <span className="text-xs font-semibold text-foreground">难度档位</span>
                <div className="flex flex-wrap gap-1.5">
                  {SUPPLEMENT_DIFFICULTY_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => updateConfig({ difficultyMode: opt.id })}
                      className={cn(
                        'rounded-md border px-2.5 py-1 text-xs font-medium transition-colors',
                        config.difficultyMode === opt.id
                          ? 'border-primary bg-primary-soft text-primary'
                          : 'border-border/70 bg-background text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </section>

              {/* 生成题量 */}
              <section className="space-y-2">
                <span className="text-xs font-semibold text-foreground">生成题量</span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {SUPPLEMENT_COUNT_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => updateConfig({ countMode: opt.id })}
                      className={cn(
                        'rounded-md border px-2.5 py-1 text-xs font-medium transition-colors',
                        config.countMode === opt.id
                          ? 'border-primary bg-primary-soft text-primary'
                          : 'border-border/70 bg-background text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                  {config.countMode === 'fixed_total' ? (
                    <div className="ml-1 flex items-center gap-1">
                      {FIXED_TOTAL_PRESETS.map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => updateConfig({ fixedTotalCount: n })}
                          className={cn(
                            'h-7 rounded-md border px-2 font-mono text-xs tabular-nums',
                            config.fixedTotalCount === n
                              ? 'border-primary/60 bg-primary-soft text-primary'
                              : 'border-border/70 text-muted-foreground hover:text-foreground',
                          )}
                        >
                          {n}
                        </button>
                      ))}
                      <Input
                        type="number"
                        min={1}
                        max={50}
                        aria-label="自定义总题数"
                        value={config.fixedTotalCount}
                        onChange={(e) => updateConfig({ fixedTotalCount: Math.max(1, Math.min(50, Number(e.target.value) || 1)) })}
                        className="h-7 w-16 px-2 text-xs tabular-nums"
                      />
                    </div>
                  ) : null}
                  {config.countMode === 'per_unit' ? (
                    <div className="ml-1 flex items-center gap-1">
                      {PER_UNIT_PRESETS.map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => updateConfig({ perUnitCount: n })}
                          className={cn(
                            'h-7 rounded-md border px-2 font-mono text-xs tabular-nums',
                            config.perUnitCount === n
                              ? 'border-primary/60 bg-primary-soft text-primary'
                              : 'border-border/70 text-muted-foreground hover:text-foreground',
                          )}
                        >
                          {n} 题
                        </button>
                      ))}
                      <Input
                        type="number"
                        min={1}
                        max={10}
                        aria-label="每单元题数"
                        value={config.perUnitCount}
                        onChange={(e) => updateConfig({ perUnitCount: Math.max(1, Math.min(10, Number(e.target.value) || 1)) })}
                        className="h-7 w-16 px-2 text-xs tabular-nums"
                      />
                    </div>
                  ) : null}
                </div>
              </section>

              {/* 题型偏好 */}
              <section className="space-y-2">
                <span className="text-xs font-semibold text-foreground">题型偏好</span>
                <div className="flex flex-wrap gap-1.5">
                  {SUPPLEMENT_TYPE_MODE_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => updateConfig({ typeMode: opt.id })}
                      className={cn(
                        'rounded-md border px-2.5 py-1 text-xs font-medium transition-colors',
                        config.typeMode === opt.id
                          ? 'border-primary bg-primary-soft text-primary'
                          : 'border-border/70 bg-background text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                {config.typeMode === 'custom' ? (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {SUPPLEMENT_QUESTION_TYPE_OPTIONS.map((opt) => {
                      const active = config.selectedTypes.includes(opt.id)
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => toggleQuestionType(opt.id)}
                          className={cn(
                            'rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors',
                            active
                              ? 'border-primary bg-primary text-primary-foreground'
                              : 'border-border/70 bg-background text-muted-foreground hover:text-foreground',
                          )}
                        >
                          {opt.label}
                        </button>
                      )
                    })}
                  </div>
                ) : null}
              </section>

              {/* 补充要求 */}
              <section>
                <Input
                  value={config.extraInstruction}
                  onChange={(e) => updateConfig({ extraInstruction: e.target.value })}
                  placeholder="补充要求（可选），如：多考人物与著作对应、贴近真题风格"
                  className="h-8 text-xs"
                />
              </section>

              {/* 外部 AI JSON 粘贴区 */}
              {pasteOpen ? (
                <section className="space-y-2 rounded-lg border border-border/70 bg-muted/20 p-3">
                  <Textarea
                    value={pasteText}
                    onChange={(e) => setPasteText(e.target.value)}
                    placeholder='粘贴外部 AI 返回的 JSON（{"q":[...]}）'
                    rows={5}
                    className="font-mono text-xs"
                  />
                  <div className="flex justify-end">
                    <Button
                      type="button"
                      size="sm"
                      disabled={!pasteText.trim() || selectedPalaces.length === 0}
                      onClick={handleParseExternalJson}
                    >
                      解析并预览
                    </Button>
                  </div>
                </section>
              ) : null}
            </div>

            <DialogFooter className="shrink-0 flex-row flex-wrap items-center justify-between gap-2 border-t border-border/70 bg-card/60 px-5 py-3">
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={copying || generating || selectedPalaces.length === 0}
                  onClick={() => void handleCopyPrompt()}
                >
                  {copying ? <LoaderCircle className="size-3.5 animate-spin" /> : <Copy className="size-3.5" />}
                  复制提示词
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={pasteOpen ? 'secondary' : 'outline'}
                  disabled={generating}
                  onClick={() => setPasteOpen((prev) => !prev)}
                >
                  <ClipboardPaste className="size-3.5" />
                  导入外部 JSON
                </Button>
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="size-8"
                  aria-label="AI 模型设置"
                  title={aiModelLabel ? `当前模型：${aiModelLabel}` : '配置内置 AI 模型'}
                  onClick={onOpenAiSettings}
                >
                  <Settings2 className="size-4" />
                </Button>
                {generating ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      abortRef.current?.abort()
                      abortRef.current = null
                      setGenerating(false)
                    }}
                  >
                    取消 ({genProgress.done}/{genProgress.total})
                  </Button>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    disabled={copying || selectedPalaces.length === 0}
                    onClick={() => void handleBuiltInGenerate()}
                  >
                    <Sparkles className="size-3.5" />
                    内置 AI 生成
                  </Button>
                )}
              </div>
            </DialogFooter>
          </>
        ) : (
          <>
            <fieldset disabled={importing} className="min-h-0 min-w-0 flex-1 space-y-2.5 overflow-y-auto px-5 py-4">
              <SupplementQuestionPreview
                candidates={candidates}
                setCandidates={setCandidates}
                palaceTitleById={palaceTitleById}
                showPalace={selectedPalaces.length > 1}
                editingId={editingId}
                setEditingId={setEditingId}
              />
            </fieldset>

            <DialogFooter className="shrink-0 flex-row flex-wrap items-center justify-between gap-2 border-t border-border/70 bg-card/60 px-5 py-3">
              <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
                <Checkbox
                  checked={addToCurrentStream}
                  onCheckedChange={(checked) => setAddToCurrentStream(Boolean(checked))}
                />
                <span>同步加入当前刷题流</span>
              </label>
              <Button
                type="button"
                size="sm"
                disabled={importing || candidates.length === 0 || editingId != null}
                onClick={() => void handleConfirmImport()}
              >
                {importing ? <LoaderCircle className="size-3.5 animate-spin" /> : null}
                确定导入（{candidates.length}）
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
