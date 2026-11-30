import { useEffect, useMemo, useState } from 'react'
import type { QuizRuntimeState } from '@/modules/quiz/public'
import type { FreestyleCard, PalaceQuizQuestion } from '@/shared/api/contracts'
import { Button } from '@/shared/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/shared/components/ui/dialog'
import { toast } from '@/shared/feedback/toast'
import {
  enrichCardsWithUnitMembers,
  extractQuizPalaceIds,
  loadQuizUnitBindingData,
  type QuizUnitBindingData,
} from './quizUnitBindingData'
import {
  summarizeQuizUnitRatings,
  type QuizUnitRating,
  type QuizUnitResult,
  type QuizUnitSyncHandler,
} from './quizUnitRatings'

export function QuizUnitRatingDialog({
  open,
  onOpenChange,
  questions,
  states,
  cards,
  onSync,
  strict: controlledStrict,
  onStrictChange,
  initialBindingData = null,
  onSynced,
  remediatedPassedUnitIds,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  questions: readonly PalaceQuizQuestion[]
  states: Readonly<Record<number, QuizRuntimeState>>
  cards: readonly FreestyleCard[]
  onSync: QuizUnitSyncHandler
  strict?: boolean
  onStrictChange?: (strict: boolean) => void
  initialBindingData?: QuizUnitBindingData | null
  onSynced?: (items: readonly { cardId: string; computedRating: QuizUnitRating }[]) => void
  remediatedPassedUnitIds?: ReadonlySet<string>
}) {
  const [bindingData, setBindingData] = useState<QuizUnitBindingData | null>(initialBindingData)
  const [error, setError] = useState('')
  const [localStrict, setLocalStrict] = useState(false)
  const strict = controlledStrict ?? localStrict
  const [edits, setEdits] = useState<Record<string, { selected?: boolean; rating?: QuizUnitRating }>>({})
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setError('')
    setEdits({})
    if (initialBindingData) {
      setBindingData(initialBindingData)
      return () => { cancelled = true }
    }
    setBindingData(null)
    const palaceIds = extractQuizPalaceIds(questions)
    void loadQuizUnitBindingData(palaceIds).then((data) => {
      if (!cancelled) setBindingData(data)
    }).catch((reason: unknown) => {
      if (!cancelled) setError(reason instanceof Error ? reason.message : '无法读取题目所属单元。')
    })
    return () => { cancelled = true }
  }, [initialBindingData, open, questions])

  const rows = useMemo(() => (
    bindingData
      ? summarizeQuizUnitRatings({
          questions,
          states,
          cards: enrichCardsWithUnitMembers(cards, bindingData.members),
          bindings: bindingData.bindings,
          rootUids: bindingData.roots,
          strict,
          remediatedPassedUnitIds,
        })
      : []
  ), [bindingData, cards, questions, remediatedPassedUnitIds, states, strict])

  const computedByCardId = useMemo(
    () => new Map(rows.map((row) => [row.cardId, row.rating])),
    [rows],
  )
  const resolved = rows.map((row) => ({ ...row, ...edits[row.unitId] }))
  const selected = resolved.filter((row) => row.selected)
  const update = (row: QuizUnitResult, patch: { selected?: boolean; rating?: QuizUnitRating }) => (
    setEdits((current) => ({ ...current, [row.unitId]: { ...current[row.unitId], ...patch } }))
  )

  const handleStrictChange = (nextStrict: boolean) => {
    if (onStrictChange) onStrictChange(nextStrict)
    else setLocalStrict(nextStrict)
    setEdits((current) => Object.fromEntries(
      Object.entries(current).map(([id, edit]) => [id, { selected: edit.selected }]),
    ))
  }

  const submit = async () => {
    setSaving(true)
    setError('')
    try {
      await onSync(selected.map(({ cardId, rating }) => ({ cardId, rating })))
      onSynced?.(selected.map((row) => ({
        cardId: row.cardId,
        computedRating: computedByCardId.get(row.cardId) ?? row.rating,
      })))
      const count = (rating: QuizUnitRating) => selected.filter((row) => row.rating === rating).length
      toast.success(`已同步 ${selected.length} 个复习单元评分（${count(3)} 记得 · ${count(2)} 困难 · ${count(1)} 忘记）`)
      onOpenChange(false)
    } catch (reason) {
      const message = reason instanceof Error
        ? reason.message
        : (typeof reason === 'object' && reason !== null && 'message' in reason && typeof (reason as { message: unknown }).message === 'string'
            ? (reason as { message: string }).message
            : '评分未保存，请重试。')
      setError(message || '评分未保存，请重试。')
      toast.error(message || '评分未保存，请重试。')
    } finally {
      setSaving(false)
    }
  }

  const submitLabel = saving
    ? (selected.length > 1 ? `正在同步 ${selected.length} 个单元…` : '正在同步…')
    : `确认同步 ${selected.length} 个单元`

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!saving) onOpenChange(next) }}>
      <DialogContent className="max-w-2xl" showCloseButton={!saving}>
        <DialogHeader>
          <DialogTitle>同步评分到单元</DialogTitle>
        </DialogHeader>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={strict}
            disabled={saving}
            onChange={(event) => handleStrictChange(event.target.checked)}
          />
          {strict ? '严格两档模式' : '三档模式（默认）'}
        </label>
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        {!bindingData && !error ? <p className="text-sm text-muted-foreground">正在汇总战绩…</p> : null}
        {bindingData && !rows.length ? <p className="text-sm text-muted-foreground">没有可同步的已答题单元。</p> : null}
        <div className="max-h-[55vh] space-y-2 overflow-y-auto">
          {resolved.map((row) => (
            <div key={row.unitId} className="flex items-center gap-3 rounded-lg border p-3">
              <input
                type="checkbox"
                aria-label={`同步 ${row.title}`}
                checked={row.selected}
                disabled={saving}
                onChange={(event) => update(row, { selected: event.target.checked })}
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{row.title}</p>
                <p className="text-xs text-muted-foreground">
                  {row.answered}/{row.total} {row.wrong ? `错 ${row.wrong} 题` : row.answered === row.total ? '全对' : `未答完 (${row.answered}/${row.total})`}
                </p>
              </div>
              <select
                aria-label={`${row.title} 建议评分`}
                className="rounded-md border bg-background px-2 py-1 text-sm"
                value={row.rating}
                disabled={saving}
                onChange={(event) => update(row, { rating: Number(event.target.value) as QuizUnitRating })}
              >
                <option value={1}>忘记</option>
                <option value={2}>困难</option>
                <option value={3}>记得</option>
              </select>
            </div>
          ))}
        </div>
        <Button disabled={saving || !selected.length} onClick={() => void submit()}>{submitLabel}</Button>
      </DialogContent>
    </Dialog>
  )
}
