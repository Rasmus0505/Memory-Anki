import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  CheckCircle2,
  Copy,
  History,
  LoaderCircle,
  Trash2,
} from 'lucide-react'
import { getFreestyleRoundQuizHistoryApi } from '@/modules/practice/public'
import {
  getWrongPalaceQuizQuestionsApi,
  type WrongPalaceQuizQuestionItem,
} from '@/modules/quiz/public'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import { Badge } from '@/shared/components/ui/badge'
import { Button } from '@/shared/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/shared/components/ui/dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/components/ui/tabs'
import { cn } from '@/shared/lib/utils'
import { QuizArchivePracticeView } from './QuizArchivePracticeView'
import { QuizDiagnosisMemoryStrip } from './QuizDiagnosisMemoryStrip'
import {
  ARCHIVE_STATUS_META,
  countPendingArchiveWrongs,
  deleteQuizRoundArchive,
  listQuizRoundArchives,
  markArchiveQuestionResolved,
  markArchiveRoundAiRemediated,
  mergeServerRoundHistoryIntoArchives,
  type QuizRoundArchiveRecord,
} from './quizRoundArchiveStore'

type RoundFilter = 'all' | 'pending' | 'cleared'

interface PracticeTarget {
  archiveId: string | null
  title: string
  questions: PalaceQuizQuestion[]
  initialMode: 'retry' | 'ai'
  openPackOnMount?: boolean
}

function formatTime(ts: number): string {
  const d = new Date(ts)
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export function QuizHistoryArchiveDialog({
  open,
  onOpenChange,
  onArchiveChange,
  onSelectRecord,
  onReturnToCurrent,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onArchiveChange?: () => void
  onSelectRecord?: (record: QuizRoundArchiveRecord) => void
  onReturnToCurrent?: () => void
}) {
  const [tab, setTab] = useState<'rounds' | 'global'>('rounds')
  const [records, setRecords] = useState<QuizRoundArchiveRecord[]>([])
  const [roundFilter, setRoundFilter] = useState<RoundFilter>('all')

  const [globalItems, setGlobalItems] = useState<WrongPalaceQuizQuestionItem[]>([])
  const [globalLoading, setGlobalLoading] = useState(false)
  const [globalLoaded, setGlobalLoaded] = useState(false)
  const [globalError, setGlobalError] = useState('')
  const [globalPalaceFilter, setGlobalPalaceFilter] = useState<number | 'all'>('all')
  const [selectedGlobalIds, setSelectedGlobalIds] = useState<Set<number>>(() => new Set())
  const [sessionPassedGlobalIds, setSessionPassedGlobalIds] = useState<Set<number>>(() => new Set())

  const [practiceTarget, setPracticeTarget] = useState<PracticeTarget | null>(null)

  const refreshArchives = useCallback(() => {
    setRecords(listQuizRoundArchives())
    onArchiveChange?.()
  }, [onArchiveChange])

  useEffect(() => {
    if (!open) {
      setPracticeTarget(null)
      return
    }
    setRecords(listQuizRoundArchives())
    let cancelled = false
    void getFreestyleRoundQuizHistoryApi(30)
      .then((res) => {
        if (cancelled || !Array.isArray(res.items)) return
        const merged = mergeServerRoundHistoryIntoArchives(res.items)
        setRecords(merged)
        onArchiveChange?.()
      })
      .catch(() => {
        // Keep local archives if offline
      })
    return () => {
      cancelled = true
    }
  }, [onArchiveChange, open])

  const loadGlobalWrongs = useCallback(async () => {
    setGlobalLoading(true)
    setGlobalLoaded(true)
    setGlobalError('')
    try {
      const res = await getWrongPalaceQuizQuestionsApi(200)
      setGlobalItems(res.items || [])
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : '加载历史错题失败')
    } finally {
      setGlobalLoading(false)
    }
  }, [])

  useEffect(() => {
    if (open && tab === 'global' && !globalLoaded && !globalLoading) {
      void loadGlobalWrongs()
    }
  }, [globalLoaded, globalLoading, loadGlobalWrongs, open, tab])

  const pendingTotal = useMemo(() => countPendingArchiveWrongs(records), [records])

  const filteredRecords = useMemo(() => {
    if (roundFilter === 'pending') {
      return records.filter(
        (r) => r.status === 'base_done_need_ai' || r.status === 'incomplete',
      )
    }
    if (roundFilter === 'cleared') {
      return records.filter((r) => r.status === 'cleared_all' || r.status === 'ai_remediated')
    }
    return records
  }, [records, roundFilter])

  const globalPalaces = useMemo(() => {
    const map = new Map<number, string>()
    for (const item of globalItems) {
      if (item.palace_id != null) {
        map.set(item.palace_id, item.palace_title || `宫殿 ${item.palace_id}`)
      }
    }
    return Array.from(map.entries()).map(([id, title]) => ({ id, title }))
  }, [globalItems])

  const filteredGlobalItems = useMemo(() => {
    if (globalPalaceFilter === 'all') return globalItems
    return globalItems.filter((item) => item.palace_id === globalPalaceFilter)
  }, [globalItems, globalPalaceFilter])

  // AI 攻坚 opens the practice view of *this* history round on the AI tab:
  // copy the pack and paste the returned JSON in the same place, so imported
  // questions settle this round instead of the live one.
  const handleCopyQuestionsForAi = useCallback((
    title: string,
    qs: readonly PalaceQuizQuestion[],
    archiveId: string | null = null,
  ) => {
    if (qs.length === 0) return
    setPracticeTarget({ archiveId, title, questions: [...qs], initialMode: 'ai', openPackOnMount: true })
  }, [])

  const toggleGlobalSelect = (id: number) => {
    setSelectedGlobalIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[88vh] max-w-3xl flex-col overflow-hidden">
        <DialogHeader>
          <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
            <DialogTitle className="flex items-center gap-2 text-base">
              <History className="size-4" />
              历史战绩与错题
            </DialogTitle>
            {pendingTotal > 0 ? (
              <Badge variant="outline" className="border-mark/40 bg-mark-soft text-mark">
                待攻坚 {pendingTotal} 题
              </Badge>
            ) : null}
          </div>
        </DialogHeader>

        {practiceTarget ? (
          <div className="min-h-0 flex-1 overflow-y-auto pr-1">
            <QuizArchivePracticeView
              key={`${practiceTarget.archiveId ?? 'global'}:${practiceTarget.initialMode}:${practiceTarget.questions.map((q) => q.id).join(',')}`}
              sessionId={practiceTarget.archiveId ?? 'global'}
              title={practiceTarget.title}
              questions={practiceTarget.questions}
              initialMode={practiceTarget.initialMode}
              openPackOnMount={practiceTarget.openPackOnMount}
              onBack={() => {
                setPracticeTarget(null)
                refreshArchives()
              }}
              onQuestionPassed={(questionId) => {
                if (practiceTarget.archiveId) {
                  setRecords(markArchiveQuestionResolved(practiceTarget.archiveId, questionId, 'retry'))
                  onArchiveChange?.()
                } else {
                  setSessionPassedGlobalIds((prev) => new Set(prev).add(questionId))
                }
              }}
              onAiRemediationAllPassed={(passedSourceIds) => {
                if (practiceTarget.archiveId) {
                  setRecords(
                    markArchiveRoundAiRemediated(practiceTarget.archiveId, passedSourceIds),
                  )
                  onArchiveChange?.()
                } else {
                  setSessionPassedGlobalIds((prev) => {
                    const next = new Set(prev)
                    for (const id of passedSourceIds) next.add(id)
                    return next
                  })
                }
              }}
            />
          </div>
        ) : (
          <Tabs
            value={tab}
            onValueChange={(v) => setTab(v === 'global' ? 'global' : 'rounds')}
            className="flex min-h-0 flex-1 flex-col"
          >
            <TabsList className="shrink-0 self-start">
              <TabsTrigger value="rounds">
                轮次战绩 ({records.length})
              </TabsTrigger>
              <TabsTrigger value="global">
                全库历史错题{globalItems.length > 0 ? ` (${globalItems.length})` : ''}
              </TabsTrigger>
            </TabsList>

            <TabsContent value="rounds" className="mt-3 flex min-h-0 flex-1 flex-col gap-3">
              <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                {(
                  [
                    ['all', `全部 (${records.length})`],
                    [
                      'pending',
                      `待攻坚 (${records.filter((r) => r.status === 'base_done_need_ai' || r.status === 'incomplete').length})`,
                    ],
                    [
                      'cleared',
                      `已通关 (${records.filter((r) => r.status === 'cleared_all' || r.status === 'ai_remediated').length})`,
                    ],
                  ] as const
                ).map(([key, label]) => (
                  <Button
                    key={key}
                    type="button"
                    size="sm"
                    variant={roundFilter === key ? 'default' : 'outline'}
                    onClick={() => setRoundFilter(key)}
                  >
                    {label}
                  </Button>
                ))}
              </div>

              <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto pr-1">
                {onReturnToCurrent ? (
                  <button
                    type="button"
                    className="sticky top-0 z-10 block w-full rounded-xl border border-border/70 border-l-4 border-l-primary bg-background p-3 text-left text-sm font-medium shadow-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={onReturnToCurrent}
                  >
                    返回当前练习
                  </button>
                ) : null}
                {filteredRecords.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-border/70 py-10 text-center text-sm text-muted-foreground">
                    暂无匹配的轮次记录，结算一轮后会自动归档到这里
                  </div>
                ) : (
                  filteredRecords.map((record) => {
                    const meta = ARCHIVE_STATUS_META[record.status]
                    const remainingWrongs = record.wrongItems.filter((w) => !w.resolvedLater)
                    return (
                      <div
                        key={record.id}
                        className={cn(
                          'relative rounded-xl border border-border/70 border-l-4 bg-background/80 p-3',
                          meta.accentBorderClass,
                        )}
                      >
                        <button
                          type="button"
                          aria-label={record.palaceTitles.join(' / ') || '刷题流轮次'}
                          className="absolute inset-0 rounded-xl text-left transition-colors hover:bg-muted/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          disabled={!onSelectRecord}
                          onClick={() => {
                            onSelectRecord?.(record)
                            onOpenChange(false)
                          }}
                        />
                        <div className="pointer-events-none relative flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={cn(
                                  'inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold',
                                  meta.toneClass,
                                )}
                              >
                                {meta.label}
                              </span>
                              <span className="text-xs text-muted-foreground">
                                {formatTime(record.settledAt)}
                              </span>
                              {record.aiRemediationRoundsDone > 0 ? (
                                <Badge variant="outline" className="text-[11px]">
                                  AI · R{record.aiRemediationRoundsDone}
                                </Badge>
                              ) : null}
                            </div>
                            <div className="max-w-full truncate text-sm font-medium">
                              {record.palaceTitles.length > 0
                                ? record.palaceTitles.join(' / ')
                                : '刷题流轮次'}
                            </div>
                            <div className="text-xs text-muted-foreground">
                              主线 {record.mainAnswered}/{record.mainTotal} · 错题 {record.mainWrongInitial}
                              {remainingWrongs.length > 0
                                ? ` · 仍待攻坚 ${remainingWrongs.length}`
                                : record.mainWrongInitial > 0
                                  ? ' · 已全部消号'
                                  : ''}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              aria-label="删除轮次记录"
                              className="pointer-events-auto relative z-10"
                              onClick={(event) => {
                                event.stopPropagation()
                                setRecords(deleteQuizRoundArchive(record.id))
                                onArchiveChange?.()
                              }}
                            >
                              <Trash2 className="size-3.5 text-muted-foreground" />
                            </Button>
                          </div>
                        </div>
                        {record.diagnosisEntries && record.diagnosisEntries.length > 0 ? (
                          <div className="relative z-10 mt-2" onClick={(e) => e.stopPropagation()}>
                            <QuizDiagnosisMemoryStrip entries={record.diagnosisEntries} compact />
                          </div>
                        ) : null}
                      </div>
                    )
                  })
                )}
              </div>
            </TabsContent>

            <TabsContent value="global" className="mt-3 flex min-h-0 flex-1 flex-col gap-3">
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant={globalPalaceFilter === 'all' ? 'default' : 'outline'}
                    onClick={() => setGlobalPalaceFilter('all')}
                  >
                    全部宫殿
                  </Button>
                  {globalPalaces.map((p) => (
                    <Button
                      key={p.id}
                      type="button"
                      size="sm"
                      variant={globalPalaceFilter === p.id ? 'default' : 'outline'}
                      onClick={() => setGlobalPalaceFilter(p.id)}
                    >
                      {p.title}
                    </Button>
                  ))}
                </div>
                <div className="flex items-center gap-1.5">
                  {selectedGlobalIds.size > 0 ? (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => {
                        const chosen = filteredGlobalItems
                          .filter((item) => selectedGlobalIds.has(item.question.id))
                          .map((item) => item.question)
                        setPracticeTarget({
                          archiveId: null,
                          title: `全库错题重练 (${chosen.length}题)`,
                          questions: chosen,
                          initialMode: 'retry',
                        })
                      }}
                    >
                      重练已选 ({selectedGlobalIds.size})
                    </Button>
                  ) : null}
                  {filteredGlobalItems.length > 0 ? (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          setPracticeTarget({
                            archiveId: null,
                            title: `全库错题 (${filteredGlobalItems.length}题)`,
                            questions: filteredGlobalItems.map((i) => i.question),
                            initialMode: 'retry',
                          })
                        }
                      >
                        全部重练
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          void handleCopyQuestionsForAi(
                            '全库历史错题',
                            (selectedGlobalIds.size > 0
                              ? filteredGlobalItems.filter((i) =>
                                  selectedGlobalIds.has(i.question.id),
                                )
                              : filteredGlobalItems
                            ).map((i) => i.question),
                          )
                        }
                      >
                        <Copy className="size-3.5" />
                        复制给 AI
                      </Button>
                    </>
                  ) : null}
                </div>
              </div>

              <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
                {globalLoading ? (
                  <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
                    <LoaderCircle className="size-4 animate-spin" />
                    加载全库错题…
                  </div>
                ) : globalError ? (
                  <div className="py-8 text-center text-sm text-destructive">
                    <p>{globalError}</p>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="mt-2"
                      onClick={() => void loadGlobalWrongs()}
                    >
                      重试
                    </Button>
                  </div>
                ) : filteredGlobalItems.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-border/70 py-10 text-center text-sm text-muted-foreground">
                    暂无历史错题记录
                  </div>
                ) : (
                  filteredGlobalItems.map((item) => {
                    const checked = selectedGlobalIds.has(item.question.id)
                    const passed = sessionPassedGlobalIds.has(item.question.id)
                    return (
                      <div
                        key={item.question.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-border/70 bg-background/80 px-3 py-2.5 text-xs"
                      >
                        <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleGlobalSelect(item.question.id)}
                            className="mt-0.5 size-4 rounded border-border"
                          />
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="line-clamp-2 text-sm font-medium">
                              {item.question.stem}
                            </div>
                            <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                              <span>{item.palace_title || '未归属宫殿'}</span>
                              <span className="text-mark">
                                错 {item.incorrect_count} / 做 {item.attempt_count}
                              </span>
                              {item.last_wrong_at ? <span>· {item.last_wrong_at}</span> : null}
                            </div>
                          </div>
                        </label>
                        {passed ? (
                          <Badge variant="success" className="shrink-0 gap-1">
                            <CheckCircle2 className="size-3" />
                            已重练通过
                          </Badge>
                        ) : (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="shrink-0"
                            onClick={() =>
                              setPracticeTarget({
                                archiveId: null,
                                title: item.palace_title || '错题重练',
                                questions: [item.question],
                                initialMode: 'retry',
                              })
                            }
                          >
                            重练
                          </Button>
                        )}
                      </div>
                    )
                  })
                )}
              </div>
            </TabsContent>
          </Tabs>
        )}
      </DialogContent>
    </Dialog>
  )
}
