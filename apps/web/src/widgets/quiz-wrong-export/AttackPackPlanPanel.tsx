import { useMemo, useState, type ReactNode } from 'react'
import { Check, Plus, RotateCcw, Trash2, X } from 'lucide-react'
import { Button } from '@/shared/components/ui/button'
import { Card, CardContent } from '@/shared/components/ui/card'
import { Input } from '@/shared/components/ui/input'
import { Textarea } from '@/shared/components/ui/textarea'
import { toast } from '@/shared/feedback/toast'
import { cn } from '@/shared/lib/utils'
import {
  ATTACK_PACK_QUESTION_TYPE_OPTIONS,
  BUILTIN_ATTACK_PACK_PRESETS,
  DEFAULT_ATTACK_PACK_CONFIG,
  MAX_SAVED_PRESETS,
  applyAttackPackPreset,
  matchAttackPackPreset,
  pickPresetModules,
  useAttackPackConfig,
  type AttackPackConfig,
  type AttackPackDifficulty,
  type AttackPackExplanationDepth,
  type AttackPackMaterialScope,
  type AttackPackQuestionType,
  type AttackPackTypeMode,
  type PreviewCountMode,
  type PreviewTypeMode,
} from './attackPackConfig'
import {
  DEFAULT_MAX_TOTAL_COUNT,
  MAX_PER_QUESTION_COUNT,
  MAX_TOTAL_REMEDIATION_COUNT,
  configuredPerQuestionCount,
  patchPerQuestionCount,
} from './remediationCountLimit'
import { REMEDIATION_PROMPT_STRATEGIES, type RemediationPromptStrategy } from './remediationPrompts'

function Segmented<T extends string>({ value, options, onChange, label }: {
  value: T
  options: ReadonlyArray<{ id: T; label: string; hint?: string }>
  onChange: (next: T) => void
  label: string
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          role="radio"
          aria-checked={value === option.id}
          title={option.hint}
          onClick={() => onChange(option.id)}
          className={cn(
            'rounded-lg border px-3 py-1.5 text-sm transition-colors',
            value === option.id ? 'border-primary bg-primary/10 font-medium text-foreground' : 'border-border text-muted-foreground hover:text-foreground',
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

function Module({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <div className="space-y-2">
      <div className="flex items-baseline gap-2">
        <h3 className="text-sm font-medium text-foreground">{title}</h3>
        {hint ? <span className="text-xs text-muted-foreground">{hint}</span> : null}
      </div>
      {children}
    </div>
  )
}

const DIFFICULTY: ReadonlyArray<{ id: AttackPackDifficulty; label: string; hint: string }> = [
  { id: 'foundation', label: '基础', hint: '考是什么、谁提出、属于哪类' },
  { id: 'exam', label: '真题', hint: '贴近考研选择题' },
  { id: 'challenge', label: '拔高', hint: '情境、因果、综合' },
]
const DEPTH: ReadonlyArray<{ id: AttackPackExplanationDepth; label: string; hint: string }> = [
  { id: 'brief', label: '简短', hint: '一句话点明考点' },
  { id: 'standard', label: '标准', hint: '考点 + 干扰项为何错' },
  { id: 'deep', label: '详细', hint: '再加记忆抓手' },
]
const COUNT: ReadonlyArray<{ id: 'auto' | 'per_question' | 'fixed_total'; label: string }> = [
  { id: 'auto', label: 'AI 自定' },
  { id: 'per_question', label: '每题指定' },
  { id: 'fixed_total', label: '固定总数' },
]
const TYPE_MODE: ReadonlyArray<{ id: AttackPackTypeMode; label: string }> = [
  { id: 'smart_mix', label: '智能混搭' },
  { id: 'interactive_focus', label: '偏多点交互' },
  { id: 'custom', label: '指定题型' },
]
const SCOPE: ReadonlyArray<{ id: AttackPackMaterialScope; label: string }> = [
  { id: 'wrong_with_mindmap', label: '错题 + 导图' },
  { id: 'wrong_only', label: '仅错题' },
  { id: 'wrong_with_full_palace', label: '再加整宫题库（防重复）' },
]
const PREVIEW_COUNT: ReadonlyArray<{ id: PreviewCountMode; label: string; hint: string }> = [
  { id: 'light', label: '轻量', hint: '每单元 1~2 题' },
  { id: 'auto', label: '适中', hint: '每单元 2~4 题' },
  { id: 'dense', label: '密集', hint: '每单元 4~6 题' },
]
const PREVIEW_TYPE: ReadonlyArray<{ id: PreviewTypeMode; label: string; hint: string }> = [
  { id: 'scan', label: '多点扫盲', hint: '连线、排序、归类为主' },
  { id: 'mixed', label: '均衡', hint: '多点题与选择题各半' },
  { id: 'choice', label: '选择为主', hint: '贴近考试手感' },
]

/**
 * 出题方案：把补漏 / 预习出题拆成可以自由组装的模块（策略、难度、题量、题型、解析详略…），
 * 也可以一键套用常用组合、把当前组合存成自己的。保存后下次出题（自动或复制）立即生效。
 */
export function AttackPackPlanPanel() {
  const [config, update, saveConfig] = useAttackPackConfig()
  const [naming, setNaming] = useState(false)
  const [name, setName] = useState('')

  const matched = useMemo(() => matchAttackPackPreset(config), [config])
  const perQuestion = configuredPerQuestionCount(config)
  const countUiMode: 'auto' | 'per_question' | 'fixed_total' = config.countMode === 'fixed_total'
    ? 'fixed_total'
    : perQuestion != null
      ? 'per_question'
      : 'auto'

  const toggleType = (type: AttackPackQuestionType) => {
    const has = config.selectedTypes.includes(type)
    const next = has ? config.selectedTypes.filter((t) => t !== type) : [...config.selectedTypes, type]
    if (next.length) update({ selectedTypes: next })
  }

  const savePreset = () => {
    const label = name.trim().slice(0, 20)
    if (!label) return
    if (config.presets.length >= MAX_SAVED_PRESETS) {
      toast.info(`最多保存 ${MAX_SAVED_PRESETS} 套，先删掉一套`)
      return
    }
    update({ presets: [...config.presets, { id: `user:${Date.now().toString(36)}`, name: label, config: pickPresetModules(config) }] })
    setNaming(false)
    setName('')
    toast.success(`已保存「${label}」`)
  }

  const allPresets = [...BUILTIN_ATTACK_PACK_PRESETS, ...config.presets]

  return (
    <div className="flex flex-col gap-4">
      <Card className="border-border/80">
        <CardContent className="space-y-3 pt-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-foreground">常用组合</h2>
            <span className="text-xs text-muted-foreground">{matched ? `当前 = ${matched.name}` : '当前 = 自定义'}</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {allPresets.map((preset) => {
              const user = preset.id.startsWith('user:')
              const active = matched?.id === preset.id
              return (
                <span key={preset.id} className={cn('inline-flex items-center rounded-full border text-sm', active ? 'border-primary bg-primary/10' : 'border-border')}>
                  <button type="button" onClick={() => saveConfig(applyAttackPackPreset(config, preset))} className="inline-flex items-center gap-1 px-3 py-1 text-foreground">
                    {active ? <Check className="size-3.5 text-primary" /> : null}
                    {preset.name}
                  </button>
                  {user ? (
                    <button type="button" aria-label={`删除 ${preset.name}`} onClick={() => update({ presets: config.presets.filter((p) => p.id !== preset.id) })} className="pr-2 text-muted-foreground hover:text-destructive">
                      <Trash2 className="size-3.5" />
                    </button>
                  ) : null}
                </span>
              )
            })}
            {naming ? (
              <span className="inline-flex items-center gap-1">
                <Input autoFocus value={name} maxLength={20} placeholder="给这套起个名" className="h-8 w-36" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') savePreset(); if (e.key === 'Escape') setNaming(false) }} />
                <Button type="button" size="sm" onClick={savePreset} disabled={!name.trim()}>保存</Button>
              </span>
            ) : (
              <button type="button" onClick={() => setNaming(true)} className="inline-flex items-center gap-1 rounded-full border border-dashed border-border px-3 py-1 text-sm text-muted-foreground hover:text-foreground">
                <Plus className="size-3.5" /> 存为我的组合
              </button>
            )}
          </div>
        </CardContent>
      </Card>

      <Card className="border-border/80">
        <CardContent className="space-y-5 pt-5">
          <h2 className="text-sm font-semibold text-foreground">补漏题（答错之后出）</h2>
          <Module title="出题策略">
            <Segmented
              label="出题策略"
              value={config.strategy}
              options={REMEDIATION_PROMPT_STRATEGIES.map((s) => ({ id: s.id, label: s.label }))}
              onChange={(strategy: RemediationPromptStrategy) => update({ strategy })}
            />
          </Module>
          <Module title="难度"><Segmented label="难度" value={config.difficulty} options={DIFFICULTY} onChange={(difficulty) => update({ difficulty })} /></Module>
          <Module title="题量" hint="单题即出按每题数，批量出题不超过上限，超出自动截断">
            <div className="flex flex-wrap items-center gap-2">
              <Segmented
                label="题量"
                value={countUiMode}
                options={COUNT}
                onChange={(mode) => {
                  if (mode === 'auto') update({ countMode: 'auto' })
                  else if (mode === 'per_question') update(patchPerQuestionCount(config.perQuestionCount))
                  else update({ countMode: 'fixed_total' })
                }}
              />
              {countUiMode === 'per_question' ? (
                <label className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
                  <Input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={MAX_PER_QUESTION_COUNT}
                    value={perQuestion ?? config.perQuestionCount}
                    onChange={(e) => update(patchPerQuestionCount(Number(e.target.value)))}
                    className="h-8 w-16 text-center"
                    aria-label="每题新题数"
                  />
                  <span>道 / 错题</span>
                </label>
              ) : null}
              {countUiMode === 'fixed_total' ? (
                <label className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
                  <Input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={MAX_TOTAL_REMEDIATION_COUNT}
                    value={config.fixedTotalCount}
                    onChange={(e) => update({ fixedTotalCount: Number(e.target.value) })}
                    className="h-8 w-20 text-center"
                    aria-label="固定总数"
                  />
                  <span>道</span>
                </label>
              ) : config.maxTotalCount != null ? (
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-muted/30 px-2.5 py-1 text-sm text-muted-foreground">
                  <span>单次最多</span>
                  <Input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={MAX_TOTAL_REMEDIATION_COUNT}
                    value={config.maxTotalCount}
                    onChange={(e) => update({ maxTotalCount: Number(e.target.value) || 1 })}
                    className="h-7 w-16 text-center"
                    aria-label="单次新题上限"
                  />
                  <span>道</span>
                  <button
                    type="button"
                    aria-label="取消单次上限"
                    onClick={() => update({ maxTotalCount: null })}
                    className="rounded p-0.5 text-muted-foreground hover:text-foreground"
                  >
                    <X className="size-3.5" />
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => update({ maxTotalCount: DEFAULT_MAX_TOTAL_COUNT })}
                  className="inline-flex items-center gap-1 rounded-lg border border-dashed border-border px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground"
                >
                  <Plus className="size-3.5" /> 设单次上限
                </button>
              )}
            </div>
          </Module>
          <Module title="题型">
            <Segmented label="题型" value={config.typeMode} options={TYPE_MODE} onChange={(typeMode) => update({ typeMode })} />
            {config.typeMode === 'custom' ? (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {ATTACK_PACK_QUESTION_TYPE_OPTIONS.map((option) => {
                  const on = config.selectedTypes.includes(option.id)
                  return (
                    <button key={option.id} type="button" aria-pressed={on} onClick={() => toggleType(option.id)} className={cn('rounded-full border px-3 py-1 text-xs', on ? 'border-primary bg-primary/10 text-foreground' : 'border-border text-muted-foreground')}>
                      {option.label}
                    </button>
                  )
                })}
              </div>
            ) : null}
          </Module>
          <Module title="解析详略"><Segmented label="解析详略" value={config.explanationDepth} options={DEPTH} onChange={(explanationDepth) => update({ explanationDepth })} /></Module>
          <Module title="给 AI 看的素材" hint="素材越多越准，也越慢"><Segmented label="素材范围" value={config.materialScope} options={SCOPE} onChange={(materialScope) => update({ materialScope })} /></Module>
          <Module title="补充要求" hint="每次补漏出题都会带上">
            <Textarea value={config.extraInstruction} rows={2} placeholder="例如：多出辨析题；人名、著作别考太冷门的" onChange={(e) => update({ extraInstruction: e.target.value })} />
          </Module>
        </CardContent>
      </Card>

      <Card className="border-border/80">
        <CardContent className="space-y-5 pt-5">
          <h2 className="text-sm font-semibold text-foreground">预习题（新学之前出）</h2>
          <Module title="题量"><Segmented label="预习题量" value={config.previewCountMode} options={PREVIEW_COUNT} onChange={(previewCountMode) => update({ previewCountMode })} /></Module>
          <Module title="题型"><Segmented label="预习题型" value={config.previewTypeMode} options={PREVIEW_TYPE} onChange={(previewTypeMode) => update({ previewTypeMode })} /></Module>
          <Module title="补充要求">
            <Textarea value={config.previewExtraInstruction} rows={2} placeholder="例如：每题都配一个口诀" onChange={(e) => update({ previewExtraInstruction: e.target.value })} />
          </Module>
        </CardContent>
      </Card>

      <Card className="border-border/80">
        <CardContent className="space-y-3 pt-5">
          <Module title="考试目标" hint="写进命题人身份；学科和章节会按宫殿自动带上，不用填">
            <Input value={config.examTarget} maxLength={40} placeholder="例如：333 教育综合" onChange={(e) => update({ examTarget: e.target.value })} className="max-w-xs" />
          </Module>
          <Button type="button" variant="ghost" size="sm" onClick={() => { saveConfig({ ...DEFAULT_ATTACK_PACK_CONFIG, presets: config.presets }); toast.success('已恢复默认出题方案') }}>
            <RotateCcw className="size-4" /> 恢复默认
          </Button>
        </CardContent>
      </Card>
    </div>
  )
}
