import { useEffect, useState } from 'react'
import { LoaderCircle, Trash2 } from 'lucide-react'
import {
  clearAiRemediationQuestionsApi,
  getAiRemediationSummaryApi,
  type AiRemediationSummaryResponse,
} from '@/modules/quiz/public'
import { Button } from '@/shared/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/shared/components/ui/dialog'
import { toast } from '@/shared/feedback/toast'

export function ClearAiQuestionsDialog({
  open,
  onOpenChange,
  palaceIds,
  tempCount,
  onClearTemp,
  onClearedSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  palaceIds: readonly number[]
  tempCount: number
  onClearTemp: () => void
  onClearedSaved?: (deletedIds: number[]) => void
}) {
  const [summary, setSummary] = useState<AiRemediationSummaryResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [clearingScope, setClearingScope] = useState<'palaces' | 'all' | null>(null)

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setLoading(true)
    void getAiRemediationSummaryApi(palaceIds)
      .then((res) => {
        if (!cancelled) setSummary(res)
      })
      .catch(() => {
        if (!cancelled) setSummary(null)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => { cancelled = true }
  }, [open, palaceIds])

  const handleClearSaved = async (scope: 'palaces' | 'all') => {
    setClearingScope(scope)
    try {
      const res = await clearAiRemediationQuestionsApi({ scope, palaceIds })
      toast.success(`已清除 ${res.deleted_count} 道已收录 AI 题（已移入回收站）。`)
      onClearedSaved?.(res.deleted_ids)
      const next = await getAiRemediationSummaryApi(palaceIds).catch(() => null)
      if (next) setSummary(next)
      if (res.deleted_count > 0 && scope === 'all') onOpenChange(false)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '清除 AI 题失败。')
    } finally {
      setClearingScope(null)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!clearingScope) onOpenChange(next) }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>一键清除 AI 题</DialogTitle>
        </DialogHeader>
        <div className="space-y-2.5">
          <Button
            type="button"
            variant="outline"
            className="w-full justify-between"
            disabled={tempCount === 0 || clearingScope != null}
            onClick={() => {
              onClearTemp()
              onOpenChange(false)
            }}
          >
            <span className="flex items-center gap-2">
              <Trash2 className="size-4" />
              清空本轮临时补漏题
            </span>
            <span className="font-mono text-xs text-muted-foreground">{tempCount} 题</span>
          </Button>

          {loading ? (
            <div className="flex items-center justify-center gap-2 py-4 text-xs text-muted-foreground">
              <LoaderCircle className="size-4 animate-spin" />
              读取已收录 AI 题…
            </div>
          ) : (
            <>
              <Button
                type="button"
                variant="outline"
                className="w-full justify-between"
                disabled={!summary || summary.scoped_count === 0 || palaceIds.length === 0 || clearingScope != null}
                onClick={() => void handleClearSaved('palaces')}
              >
                <span className="flex items-center gap-2">
                  <Trash2 className="size-4" />
                  清除当前范围已收录 AI 题
                </span>
                <span className="font-mono text-xs text-muted-foreground">
                  {clearingScope === 'palaces' ? '清除中…' : `${summary?.scoped_count ?? 0} 题`}
                </span>
              </Button>

              <Button
                type="button"
                variant="destructive"
                className="w-full justify-between"
                disabled={!summary || summary.total_count === 0 || clearingScope != null}
                onClick={() => void handleClearSaved('all')}
              >
                <span className="flex items-center gap-2">
                  <Trash2 className="size-4" />
                  清除全部宫殿已收录 AI 题
                </span>
                <span className="font-mono text-xs opacity-90">
                  {clearingScope === 'all' ? '清除中…' : `${summary?.total_count ?? 0} 题`}
                </span>
              </Button>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
