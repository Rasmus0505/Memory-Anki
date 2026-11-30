import { useState } from 'react'
import { Check, ChevronDown, ChevronRight, Pencil, Trash2, X } from 'lucide-react'
import { Button } from '@/shared/components/ui/button'
import { Input } from '@/shared/components/ui/input'
import { cn } from '@/shared/lib/utils'
import {
  countDiagnosisStuckPoints,
  DIAGNOSIS_ROOT_CAUSE_LABELS,
  type RemediationDiagnosisEntry,
} from '@/widgets/quiz-wrong-export/diagnosisMemory'

export function QuizDiagnosisMemoryStrip({
  entries,
  onUpdateEntry,
  onRemoveEntry,
  compact = false,
}: {
  entries: readonly RemediationDiagnosisEntry[]
  onUpdateEntry?: (
    entryId: string,
    patch: Partial<Pick<RemediationDiagnosisEntry, 'stuckPoints' | 'nextAngle'>>,
  ) => void
  onRemoveEntry?: (entryId: string) => void
  compact?: boolean
}) {
  const [expanded, setExpanded] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draftStuck, setDraftStuck] = useState('')
  const [draftNext, setDraftNext] = useState('')

  if (entries.length === 0) return null

  const maxRound = entries.reduce((max, entry) => Math.max(max, entry.updatedRound), 1)
  const stuckCount = countDiagnosisStuckPoints(entries)
  const summaryLabel = stuckCount > 0
    ? `AI 已记住前 ${maxRound} 轮的 ${stuckCount} 个顽固坑`
    : `AI 已记录前 ${maxRound} 轮的 ${entries.length} 条诊断档案`

  const startEdit = (entry: RemediationDiagnosisEntry) => {
    setEditingId(entry.id)
    setDraftStuck(entry.stuckPoints.join('；'))
    setDraftNext(entry.nextAngle)
  }

  const commitEdit = (entryId: string) => {
    const stuckPoints = draftStuck
      .split(/[；;\n]/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 2)
    onUpdateEntry?.(entryId, {
      stuckPoints,
      nextAngle: draftNext.trim(),
    })
    setEditingId(null)
  }

  return (
    <div
      data-testid="diagnosis-memory-strip"
      className={cn(
        'rounded-xl border border-ai-border/45 bg-ai-surface/65 text-xs',
        compact ? 'px-2.5 py-1.5' : 'px-3 py-2',
      )}
    >
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((prev) => !prev)}
        className="flex w-full items-center justify-between gap-2 text-left"
      >
        <span className="flex min-w-0 items-center gap-2 font-medium text-ai-accent">
          <span className="size-1.5 shrink-0 rounded-full bg-ai-accent" aria-hidden="true" />
          <span className="truncate">{summaryLabel}</span>
        </span>
        <span className="inline-flex shrink-0 items-center gap-1 font-mono text-[11px] text-muted-foreground">
          {entries.length} 单元
          {expanded ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
        </span>
      </button>

      {expanded ? (
        <div className="mt-2 divide-y divide-border/60 border-t border-ai-border/30 pt-1">
          {entries.map((entry) => {
            const isEditing = editingId === entry.id
            return (
              <div key={entry.id} className="space-y-1.5 py-2 first:pt-1.5 last:pb-0.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate font-semibold text-foreground">{entry.unitTitle}</span>
                    <span className="shrink-0 rounded bg-ai-accent-soft px-1.5 py-0.5 text-[10.5px] font-medium text-ai-accent">
                      {DIAGNOSIS_ROOT_CAUSE_LABELS[entry.rootCause]}
                    </span>
                    <span className="shrink-0 font-mono text-[10.5px] text-muted-foreground">
                      R{entry.updatedRound}
                    </span>
                  </div>
                  {(onUpdateEntry || onRemoveEntry) && !isEditing ? (
                    <div className="flex shrink-0 items-center gap-0.5">
                      {onUpdateEntry ? (
                        <button
                          type="button"
                          aria-label={`编辑 ${entry.unitTitle} 错因`}
                          onClick={() => startEdit(entry)}
                          className="inline-flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                        >
                          <Pencil className="size-3" />
                        </button>
                      ) : null}
                      {onRemoveEntry ? (
                        <button
                          type="button"
                          aria-label={`删除 ${entry.unitTitle} 错因`}
                          onClick={() => onRemoveEntry(entry.id)}
                          className="inline-flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-muted/60 hover:text-mark"
                        >
                          <Trash2 className="size-3" />
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                {isEditing ? (
                  <div className="space-y-1.5">
                    <Input
                      value={draftStuck}
                      onChange={(e) => setDraftStuck(e.target.value)}
                      placeholder="顽固误区（多条用分号隔开）"
                      className="h-7 text-xs"
                    />
                    <Input
                      value={draftNext}
                      onChange={(e) => setDraftNext(e.target.value)}
                      placeholder="下轮切入角度"
                      className="h-7 text-xs"
                    />
                    <div className="flex items-center justify-end gap-1">
                      <Button type="button" size="sm" variant="ghost" className="h-6 px-2 text-[11px]" onClick={() => setEditingId(null)}>
                        <X className="size-3" />
                        取消
                      </Button>
                      <Button type="button" size="sm" className="h-6 px-2 text-[11px]" onClick={() => commitEdit(entry.id)}>
                        <Check className="size-3" />
                        保存
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-1 pl-0.5">
                    {entry.stuckPoints.map((point, idx) => (
                      <div key={idx} className="flex items-start gap-1.5 text-foreground/90">
                        <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-mark" aria-hidden="true" />
                        <span>{point}</span>
                      </div>
                    ))}
                    {entry.fixedPoints.length > 0 ? (
                      <div className="flex items-start gap-1.5 text-success-strong">
                        <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-success" aria-hidden="true" />
                        <span>已攻破：{entry.fixedPoints.join('；')}</span>
                      </div>
                    ) : null}
                    {entry.nextAngle ? (
                      <div className="text-[11px] text-muted-foreground">
                        切入：{entry.nextAngle}
                      </div>
                    ) : null}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}
