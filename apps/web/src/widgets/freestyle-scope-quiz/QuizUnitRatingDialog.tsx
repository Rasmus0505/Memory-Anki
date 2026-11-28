import { useEffect, useMemo, useState } from 'react'
import { getPalaceEditorApi } from '@/modules/content/public'
import { listPalaceQuizNodeBindingsApi, listPalaceUnitPassStatesApi, type QuizRuntimeState } from '@/modules/quiz/public'
import type { FreestyleCard, PalaceQuizQuestion, QuizNodeBindingEdge } from '@/shared/api/contracts'
import { Button } from '@/shared/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/shared/components/ui/dialog'
import { toast } from '@/shared/feedback/toast'
import { summarizeQuizUnitRatings, type QuizUnitRating, type QuizUnitResult } from './quizUnitRatings'

export function QuizUnitRatingDialog({ open, onOpenChange, questions, states, cards, onSync }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  questions: readonly PalaceQuizQuestion[]
  states: Readonly<Record<number, QuizRuntimeState>>
  cards: readonly FreestyleCard[]
  onSync: (items: readonly { cardId: string; rating: QuizUnitRating }[]) => Promise<void>
}) {
  const [bindingData, setBindingData] = useState<{ bindings: QuizNodeBindingEdge[]; roots: Record<number, string>; members: Record<string, string[]> } | null>(null)
  const [error, setError] = useState('')
  const [strict, setStrict] = useState(false)
  const [edits, setEdits] = useState<Record<string, { selected?: boolean; rating?: QuizUnitRating }>>({})
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    if (!open) return
    let cancelled = false
    setBindingData(null)
    setError('')
    setEdits({})
    const palaceIds = [...new Set(questions.map((question) => question.palace_id).filter((id): id is number => id != null))]
    void Promise.all(palaceIds.map(async (id) => {
      const [bindings, editor, units] = await Promise.all([listPalaceQuizNodeBindingsApi(id), getPalaceEditorApi(id), listPalaceUnitPassStatesApi(id)])
      const doc = typeof editor.editor_doc === 'string' ? JSON.parse(editor.editor_doc) : editor.editor_doc
      const data = doc?.root?.data
      return { id, bindings: bindings.items, units: units.items, root: String(data?.uid || data?.memoryAnkiId || '') }
    })).then((items) => {
      if (!cancelled) setBindingData({ bindings: items.flatMap((item) => item.bindings), roots: Object.fromEntries(items.map((item) => [item.id, item.root])), members: Object.fromEntries(items.flatMap((item) => item.units.map((unit) => [unit.unit_id, unit.node_uids]))) })
    }).catch((reason: unknown) => {
      if (!cancelled) setError(reason instanceof Error ? reason.message : '无法读取题目所属单元。')
    })
    return () => { cancelled = true }
  }, [open, questions])
  const rows = useMemo(() => bindingData ? summarizeQuizUnitRatings({ questions, states, cards: cards.map((card) => card.type === 'mindmap_branch' ? { ...card, node_uids: bindingData.members[card.unit_id] ?? card.node_uids } : card), bindings: bindingData.bindings, rootUids: bindingData.roots, strict }) : [], [bindingData, cards, questions, states, strict])
  const resolved = rows.map((row) => ({ ...row, ...edits[row.unitId] }))
  const selected = resolved.filter((row) => row.selected)
  const update = (row: QuizUnitResult, patch: { selected?: boolean; rating?: QuizUnitRating }) => setEdits((current) => ({ ...current, [row.unitId]: { ...current[row.unitId], ...patch } }))
  const submit = async () => {
    setSaving(true)
    setError('')
    try {
      await onSync(selected.map(({ cardId, rating }) => ({ cardId, rating })))
      const count = (rating: QuizUnitRating) => selected.filter((row) => row.rating === rating).length
      toast.success(`已同步 ${selected.length} 个复习单元评分（${count(3)} 记得 · ${count(2)} 困难 · ${count(1)} 忘记）`)
      onOpenChange(false)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '评分未保存，请重试。')
    } finally {
      setSaving(false)
    }
  }
  return <Dialog open={open} onOpenChange={(next) => { if (!saving) onOpenChange(next) }}>
    <DialogContent className="max-w-2xl" showCloseButton={!saving}>
      <DialogHeader>
        <DialogTitle>同步评分到单元</DialogTitle>
        <DialogDescription>只同步勾选的单元；未判定对错的作答不计入战绩。</DialogDescription>
      </DialogHeader>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={strict} disabled={saving} onChange={(event) => { setStrict(event.target.checked); setEdits((current) => Object.fromEntries(Object.entries(current).map(([id, edit]) => [id, { selected: edit.selected }]))) }} />
        {strict ? '严格两档模式' : '三档模式（默认）'}
      </label>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      {!bindingData && !error ? <p className="text-sm text-muted-foreground">正在汇总战绩…</p> : null}
      {bindingData && !rows.length ? <p className="text-sm text-muted-foreground">没有可同步的已答题单元。</p> : null}
      <div className="max-h-[55vh] space-y-2 overflow-y-auto">
        {resolved.map((row) => <div key={row.unitId} className="flex items-center gap-3 rounded-lg border p-3">
          <input type="checkbox" aria-label={`同步 ${row.title}`} checked={row.selected} disabled={saving} onChange={(event) => update(row, { selected: event.target.checked })} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{row.title}</p>
            <p className="text-xs text-muted-foreground">{row.answered}/{row.total} {row.wrong ? `错 ${row.wrong} 题` : row.answered === row.total ? '全对' : `未答完 (${row.answered}/${row.total})`}</p>
          </div>
          <select aria-label={`${row.title} 建议评分`} className="rounded-md border bg-background px-2 py-1 text-sm" value={row.rating} disabled={saving} onChange={(event) => update(row, { rating: Number(event.target.value) as QuizUnitRating })}>
            <option value={1}>忘记</option><option value={2}>困难</option><option value={3}>记得</option>
          </select>
        </div>)}
      </div>
      <Button disabled={saving || !selected.length} onClick={() => void submit()}>{saving ? '正在同步…' : `确认同步 ${selected.length} 个单元`}</Button>
    </DialogContent>
  </Dialog>
}
