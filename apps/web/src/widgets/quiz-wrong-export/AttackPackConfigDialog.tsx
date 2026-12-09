import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, Copy, LoaderCircle, Plus, RotateCcw, X } from 'lucide-react'
import { Badge } from '@/shared/components/ui/badge'
import { Button } from '@/shared/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/components/ui/dialog'
import { Input } from '@/shared/components/ui/input'
import { Textarea } from '@/shared/components/ui/textarea'
import { cn } from '@/shared/lib/utils'
import {
  ATTACK_PACK_QUESTION_TYPE_OPTIONS,
  DEFAULT_ATTACK_PACK_CONFIG,
  DEFAULT_ATTACK_PACK_TEMPLATE,
  PROMPT_TEMPLATE_VARIABLES,
  readAttackPackConfig,
  saveAttackPackConfig,
  type AttackPackConfig,
  type AttackPackMaterialScope,
  type AttackPackQuestionType,
  type AttackPackSourceCountMode,
  type AttackPackTypeMode,
} from './attackPackConfig'
import {
  DEFAULT_MAX_TOTAL_COUNT,
  MAX_PER_QUESTION_COUNT,
  MAX_TOTAL_REMEDIATION_COUNT,
  configuredPerQuestionCount,
  patchPerQuestionCount,
} from './remediationCountLimit'
import type { RemediationDiagnosisEntry } from './diagnosisMemory'
import {
  REMEDIATION_PROMPT_STRATEGIES,
  buildRemediationPromptHeader,
  type PriorRoundWrongRecord,
  type RemediationPromptStrategy,
  type UnitDiagnosisContext,
} from './remediationPrompts'

const MATERIAL_OPTIONS: ReadonlyArray<{ id: AttackPackMaterialScope; label: string }> = [
  { id: 'wrong_with_mindmap', label: '错题 + 导图' },
  { id: 'wrong_only', label: '仅错题' },
  { id: 'wrong_with_full_palace', label: '错题 + 导图 + 全宫殿题库' },
]

const SOURCE_COUNT_OPTIONS: ReadonlyArray<{ id: AttackPackSourceCountMode; label: string }> = [
  { id: 'all', label: '导出全部' },
  { id: 'count', label: '按题数' },
  { id: 'percent', label: '按百分比' },
]

const COUNT_OPTIONS: ReadonlyArray<{ id: 'auto' | 'per_question' | 'fixed_total'; label: string }> = [
  { id: 'auto', label: 'AI 自定' },
  { id: 'per_question', label: '每题指定' },
  { id: 'fixed_total', label: '固定总量' },
]

const TYPE_MODE_OPTIONS: ReadonlyArray<{ id: AttackPackTypeMode; label: string }> = [
  { id: 'smart_mix', label: 'AI 智能混搭' },
  { id: 'interactive_focus', label: '偏重多点交互' },
  { id: 'custom', label: '指定题型' },
]

export function AttackPackConfigDialog({
  open,
  onOpenChange,
  questionCount,
  unitCount,
  originalTotalCount,
  remainingCount,
  batchLocked = false,
  onReselectBatch,
  roundNumber = 1,
  unitDiagnoses = [],
  priorRoundWrongs = [],
  diagnosisEntries = [],
  initialStrategy,
  copying = false,
  title = '复制攻坚包',
  confirmLabel = '复制攻坚包',
  onConfirmCopy,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  questionCount: number
  unitCount?: number
  originalTotalCount?: number
  remainingCount?: number
  batchLocked?: boolean
  onReselectBatch?: () => void
  roundNumber?: number
  unitDiagnoses?: readonly UnitDiagnosisContext[]
  priorRoundWrongs?: readonly PriorRoundWrongRecord[]
  diagnosisEntries?: readonly RemediationDiagnosisEntry[]
  initialStrategy?: RemediationPromptStrategy
  copying?: boolean
  title?: string
  confirmLabel?: string
  onConfirmCopy: (config: AttackPackConfig) => Promise<void | boolean> | void | boolean
}) {
  const [config, setConfig] = useState<AttackPackConfig>(() => readAttackPackConfig())
  const [templateOpen, setTemplateOpen] = useState(false)
  const [templateTab, setTemplateTab] = useState<'edit' | 'preview'>('edit')
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)

  useEffect(() => {
    if (!open) return
    const loaded = readAttackPackConfig()
    setConfig(initialStrategy ? { ...loaded, strategy: initialStrategy } : loaded)
    setTemplateOpen(false)
    setTemplateTab('edit')
  }, [initialStrategy, open])

  const renderedPreview = useMemo(() => {
    if (config.strategy === 'raw_only') return '当前选择「仅题与导图」，复制内容不含提示词头。'
    return buildRemediationPromptHeader({
      strategy: config.strategy,
      roundNumber,
      unitDiagnoses,
      priorRoundWrongs,
      diagnosisEntries,
      packConfig: config,
      sourceCount: questionCount,
    })
  }, [config, diagnosisEntries, priorRoundWrongs, questionCount, roundNumber, unitDiagnoses])
  const perQuestion = configuredPerQuestionCount(config)
  const countUiMode: 'auto' | 'per_question' | 'fixed_total' = config.countMode === 'fixed_total'
    ? 'fixed_total'
    : perQuestion != null
      ? 'per_question'
      : 'auto'

  const toggleType = (typeId: AttackPackQuestionType) => {
    setConfig((prev) => {
      const exists = prev.selectedTypes.includes(typeId)
      if (exists && prev.selectedTypes.length <= 1) return prev
      const nextTypes = exists
        ? prev.selectedTypes.filter((item) => item !== typeId)
        : [...prev.selectedTypes, typeId]
      return { ...prev, selectedTypes: nextTypes }
    })
  }

  const insertVariable = (token: string) => {
    const currentText = config.customTemplate ?? DEFAULT_ATTACK_PACK_TEMPLATE
    const el = textareaRef.current
    if (!el || typeof el.selectionStart !== 'number') {
      setConfig((prev) => ({ ...prev, customTemplate: `${currentText}\n${token}` }))
      return
    }
    const start = el.selectionStart
    const end = el.selectionEnd ?? start
    const nextText = `${currentText.slice(0, start)}${token}${currentText.slice(end)}`
    setConfig((prev) => ({ ...prev, customTemplate: nextText }))
    window.requestAnimationFrame(() => {
      el.focus()
      const pos = start + token.length
      el.setSelectionRange(pos, pos)
    })
  }

  const handleConfirm = async () => {
    const saved = saveAttackPackConfig(config)
    const result = await onConfirmCopy(saved)
    if (result !== false) onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[88vh] max-w-xl flex-col overflow-hidden">
        <DialogHeader>
          <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
            <DialogTitle>{title}</DialogTitle>
            <Badge variant="outline" className="font-mono text-xs">
              {unitCount && unitCount > 0 ? `${unitCount} 单元 · ` : ''}
              {questionCount} 题
            </Badge>
          </div>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1 text-xs">
          <section className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-foreground">附带素材</span>
              <label className="flex cursor-pointer items-center gap-1.5 text-muted-foreground">
                <input
                  type="checkbox"
                  checked={config.includeAnswerInfo}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, includeAnswerInfo: e.target.checked }))
                  }
                  className="size-3.5 rounded border-border"
                />
                含作答与解析
              </label>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {MATERIAL_OPTIONS.map((opt) => (
                <Button
                  key={opt.id}
                  type="button"
                  size="sm"
                  variant={config.materialScope === opt.id ? 'default' : 'outline'}
                  onClick={() => setConfig((prev) => ({ ...prev, materialScope: opt.id }))}
                >
                  {opt.label}
                </Button>
              ))}
            </div>
          </section>

          <section className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-foreground">原题范围</span>
              {originalTotalCount != null || remainingCount != null ? (
                <span className="text-muted-foreground">
                  {originalTotalCount != null ? `共 ${originalTotalCount} 题` : ''}
                  {originalTotalCount != null && remainingCount != null ? ' · ' : ''}
                  {remainingCount != null ? `未导出 ${remainingCount} 题` : ''}
                </span>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {SOURCE_COUNT_OPTIONS.map((opt) => (
                <Button
                  key={opt.id}
                  type="button"
                  size="sm"
                  disabled={batchLocked}
                  aria-pressed={config.sourceCountMode === opt.id}
                  variant={config.sourceCountMode === opt.id ? 'default' : 'outline'}
                  onClick={() => setConfig((prev) => ({ ...prev, sourceCountMode: opt.id }))}
                >
                  {opt.label}
                </Button>
              ))}
              {config.sourceCountMode !== 'all' ? (
                <div className="flex items-center gap-1.5">
                  <Input
                    type="number"
                    min={1}
                    max={config.sourceCountMode === 'percent' ? 100 : Number.MAX_SAFE_INTEGER}
                    step={1}
                    disabled={batchLocked}
                    aria-label={config.sourceCountMode === 'percent' ? '原题百分比' : '原题题数'}
                    value={config.sourceCountMode === 'percent' ? config.sourcePercent : config.sourceCount}
                    onChange={(e) => {
                      const key = config.sourceCountMode === 'percent' ? 'sourcePercent' : 'sourceCount'
                      const max = key === 'sourcePercent' ? 100 : Number.MAX_SAFE_INTEGER
                      const value = Number(e.target.value)
                      setConfig((prev) => ({
                        ...prev,
                        [key]: Number.isFinite(value) ? Math.max(1, Math.min(max, Math.round(value))) : 1,
                      }))
                    }}
                    className="h-8 w-20 text-center font-mono"
                  />
                  <span className="text-muted-foreground">{config.sourceCountMode === 'percent' ? '%' : '题'}</span>
                </div>
              ) : null}
            </div>
            {config.sourceCountMode === 'percent' ? (
              <p className="text-muted-foreground">每批按首次原题总数的百分比计算，向上取整；最后一批取剩余题目。</p>
            ) : null}
            {batchLocked ? (
              <div className="space-y-1.5">
                <p role="status" className="text-muted-foreground">{onReselectBatch ? '本批已复制，尚未导入 AI 题，可重新选择范围。' : '本批尚未完成，原题范围暂不可改；仍可复制本批攻坚包继续练习。'}</p>
                {onReselectBatch ? <Button type="button" size="sm" variant="outline" disabled={copying} onClick={onReselectBatch}>重新选择本批范围</Button> : null}
              </div>
            ) : null}
          </section>

          <section className="space-y-1.5">
            <span className="block font-semibold text-foreground">AI 生成题量</span>
            <div className="flex flex-wrap items-center gap-1.5">
              {COUNT_OPTIONS.map((opt) => (
                <Button
                  key={opt.id}
                  type="button"
                  size="sm"
                  variant={countUiMode === opt.id ? 'default' : 'outline'}
                  onClick={() =>
                    setConfig((prev) => (
                      opt.id === 'per_question'
                        ? { ...prev, ...patchPerQuestionCount(prev.perQuestionCount) }
                        : { ...prev, countMode: opt.id }
                    ))
                  }
                >
                  {opt.label}
                </Button>
              ))}
              {countUiMode === 'per_question' ? (
                <div className="flex items-center gap-1.5">
                  <Input
                    type="number"
                    min={1}
                    max={MAX_PER_QUESTION_COUNT}
                    aria-label="每题新题数"
                    value={perQuestion ?? config.perQuestionCount}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        ...patchPerQuestionCount(Number(e.target.value) || 1),
                      }))
                    }
                    className="h-8 w-16 text-center font-mono"
                  />
                  <span className="text-muted-foreground">道/错题</span>
                </div>
              ) : null}
              {countUiMode === 'fixed_total' ? (
                <div className="flex items-center gap-1.5">
                  <Input
                    type="number"
                    min={1}
                    max={MAX_TOTAL_REMEDIATION_COUNT}
                    aria-label="固定题量"
                    value={config.fixedTotalCount}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        fixedTotalCount: Math.max(1, Math.min(MAX_TOTAL_REMEDIATION_COUNT, Number(e.target.value) || 1)),
                      }))
                    }
                    className="h-8 w-16 text-center font-mono"
                  />
                  <span className="text-muted-foreground">道</span>
                </div>
              ) : config.maxTotalCount != null ? (
                <div className="inline-flex items-center gap-1.5 rounded-lg border border-border/70 bg-muted/25 px-2 py-0.5">
                  <span className="text-muted-foreground">单次最多</span>
                  <Input
                    type="number"
                    min={1}
                    max={MAX_TOTAL_REMEDIATION_COUNT}
                    aria-label="单次新题上限"
                    value={config.maxTotalCount}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        maxTotalCount: Math.max(1, Math.min(MAX_TOTAL_REMEDIATION_COUNT, Number(e.target.value) || 1)),
                      }))
                    }
                    className="h-7 w-14 text-center font-mono"
                  />
                  <span className="text-muted-foreground">道</span>
                  <button
                    type="button"
                    aria-label="取消单次上限"
                    onClick={() => setConfig((prev) => ({ ...prev, maxTotalCount: null }))}
                    className="rounded p-0.5 text-muted-foreground hover:text-foreground"
                  >
                    <X className="size-3.5" />
                  </button>
                </div>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setConfig((prev) => ({ ...prev, maxTotalCount: DEFAULT_MAX_TOTAL_COUNT }))}
                >
                  <Plus className="size-3.5" />
                  设单次上限
                </Button>
              )}
            </div>
          </section>

          <section className="space-y-1.5">
            <span className="block font-semibold text-foreground">题型分配</span>
            <div className="flex flex-wrap gap-1.5">
              {TYPE_MODE_OPTIONS.map((opt) => (
                <Button
                  key={opt.id}
                  type="button"
                  size="sm"
                  variant={config.typeMode === opt.id ? 'default' : 'outline'}
                  onClick={() => setConfig((prev) => ({ ...prev, typeMode: opt.id }))}
                >
                  {opt.label}
                </Button>
              ))}
            </div>
            {config.typeMode === 'custom' ? (
              <div className="flex flex-wrap gap-1.5 rounded-xl border border-border/60 bg-muted/25 p-2.5">
                {ATTACK_PACK_QUESTION_TYPE_OPTIONS.map((item) => {
                  const active = config.selectedTypes.includes(item.id)
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => toggleType(item.id)}
                      className={cn(
                        'rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors',
                        active
                          ? 'border-primary bg-primary-soft text-primary'
                          : 'border-border/70 bg-background text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {item.label}
                    </button>
                  )
                })}
              </div>
            ) : null}
          </section>

          <section className="space-y-1.5">
            <span className="block font-semibold text-foreground">命题策略</span>
            <div className="flex flex-wrap gap-1.5">
              {REMEDIATION_PROMPT_STRATEGIES.map((item) => (
                <Button
                  key={item.id}
                  type="button"
                  size="sm"
                  variant={config.strategy === item.id ? 'default' : 'outline'}
                  onClick={() => setConfig((prev) => ({ ...prev, strategy: item.id }))}
                >
                  {item.label}
                </Button>
              ))}
            </div>
          </section>

          {config.strategy !== 'raw_only' ? (
            <>
              <section className="space-y-1.5">
                <span className="block font-semibold text-foreground">补充要求</span>
                <Input
                  value={config.extraInstruction}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, extraInstruction: e.target.value }))
                  }
                  placeholder="可选：如提高干扰项迷惑性、聚焦人物对比"
                  className="h-8 text-xs"
                />
              </section>

              <section className="rounded-xl border border-border/70 bg-muted/20">
                <div className="flex items-center justify-between px-3 py-2">
                  <button
                    type="button"
                    className="flex items-center gap-1.5 font-semibold text-foreground"
                    onClick={() => setTemplateOpen((v) => !v)}
                  >
                    {templateOpen ? (
                      <ChevronDown className="size-3.5" />
                    ) : (
                      <ChevronRight className="size-3.5" />
                    )}
                    提示词模板与预览
                    {config.customTemplate != null ? (
                      <Badge variant="outline" className="ml-1 text-[10px]">
                        已自定义
                      </Badge>
                    ) : null}
                  </button>
                  {config.customTemplate != null ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-6 px-2 text-[11px]"
                      onClick={() => setConfig((prev) => ({ ...prev, customTemplate: null }))}
                    >
                      恢复默认模板
                    </Button>
                  ) : null}
                </div>

                {templateOpen ? (
                  <div className="space-y-2 border-t border-border/60 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          size="sm"
                          variant={templateTab === 'edit' ? 'default' : 'outline'}
                          className="h-7 px-2.5 text-xs"
                          onClick={() => setTemplateTab('edit')}
                        >
                          编辑模板
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant={templateTab === 'preview' ? 'default' : 'outline'}
                          className="h-7 px-2.5 text-xs"
                          onClick={() => setTemplateTab('preview')}
                        >
                          实时预览
                        </Button>
                      </div>
                    </div>

                    {templateTab === 'edit' ? (
                      <div className="space-y-2">
                        <div className="flex flex-wrap gap-1">
                          {PROMPT_TEMPLATE_VARIABLES.map((token) => (
                            <button
                              key={token}
                              type="button"
                              onClick={() => insertVariable(token)}
                              className="rounded border border-border/70 bg-background px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground hover:border-primary/50 hover:text-foreground"
                            >
                              {token}
                            </button>
                          ))}
                        </div>
                        <Textarea
                          ref={textareaRef}
                          rows={8}
                          value={config.customTemplate ?? DEFAULT_ATTACK_PACK_TEMPLATE}
                          onChange={(e) =>
                            setConfig((prev) => ({ ...prev, customTemplate: e.target.value }))
                          }
                          className="font-mono text-[11.5px] leading-relaxed"
                        />
                      </div>
                    ) : (
                      <pre className="max-h-56 overflow-y-auto whitespace-pre-wrap rounded-lg border border-border/60 bg-background p-2.5 font-mono text-[11px] leading-relaxed text-foreground">
                        {renderedPreview}
                      </pre>
                    )}
                  </div>
                ) : null}
              </section>
            </>
          ) : null}
        </div>

        <DialogFooter className="flex-row items-center justify-between gap-2 border-t border-border/60 pt-3 sm:justify-between">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => setConfig((prev) => ({
              ...DEFAULT_ATTACK_PACK_CONFIG,
              ...(batchLocked ? {
                sourceCountMode: prev.sourceCountMode,
                sourceCount: prev.sourceCount,
                sourcePercent: prev.sourcePercent,
              } : {}),
            }))}
          >
            <RotateCcw className="size-3.5" />
            恢复默认
          </Button>
          <div className="flex items-center gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => onOpenChange(false)}>
              取消
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={copying || questionCount <= 0}
              onClick={() => void handleConfirm()}
            >
              {copying ? (
                <LoaderCircle className="size-3.5 animate-spin" />
              ) : (
                <Copy className="size-3.5" />
              )}
              {confirmLabel}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
