import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  FilePlus2,
  RotateCcw,
  Sparkles,
  Target,
} from 'lucide-react'
import { Button } from '@/shared/components/ui/button'
import { cn } from '@/shared/lib/utils'
import {
  getEnglishPracticeOverviewApi,
  importEnglishPracticePassagesApi,
  resetEnglishPracticePassageApi,
} from '../../domain/english-entity/api'
import {
  ERROR_LAYER_LABELS,
  formatDurationCompact,
  type EnglishPassageStatus,
  type EnglishPracticeOverviewResponse,
} from '../../domain/english-practice/types'
import { EnglishZoneLayout } from '../english-shell'

function statusLabel(status: EnglishPassageStatus): string {
  if (status === 'mastered') return '已通关'
  if (status === 'needs_remediation') return '待补漏'
  if (status === 'in_progress') return '进行中'
  return '未开始'
}

function statusPillClass(status: EnglishPassageStatus): string {
  if (status === 'mastered') return 'bg-success-soft text-success-strong border-success/30'
  if (status === 'needs_remediation') return 'bg-warning-soft text-warning-strong border-warning/30'
  if (status === 'in_progress') return 'bg-info-soft text-info-strong border-info/30'
  return 'bg-muted text-muted-foreground border-border'
}

export default function EnglishPracticeHubView() {
  const navigate = useNavigate()
  const [overview, setOverview] = useState<EnglishPracticeOverviewResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [importOpen, setImportOpen] = useState(false)
  const [importRaw, setImportRaw] = useState('')
  const [importError, setImportError] = useState('')
  const [importing, setImporting] = useState(false)
  const [busyResetId, setBusyResetId] = useState<string | null>(null)

  const loadOverview = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const data = await getEnglishPracticeOverviewApi()
      setOverview(data)
    } catch {
      setError('英语刷题流暂时加载失败，请稍后重试。')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadOverview()
  }, [loadOverview])

  async function handleImport() {
    if (!importRaw.trim()) return
    setImporting(true)
    setImportError('')
    try {
      const res = await importEnglishPracticePassagesApi(importRaw)
      setOverview(res.overview)
      setImportRaw('')
      setImportOpen(false)
    } catch (err) {
      setImportError(err instanceof Error ? err.message : '导入失败，请检查 JSON 格式。')
    } finally {
      setImporting(false)
    }
  }

  async function handleReset(passageId: string) {
    setBusyResetId(passageId)
    try {
      await resetEnglishPracticePassageApi(passageId)
      await loadOverview()
    } finally {
      setBusyResetId(null)
    }
  }

  const nextPassage = overview?.nextPassage ?? null

  return (
    <EnglishZoneLayout zone="hub" title="英语刷题流" description="" showZoneNav={false}>
      <div className="flex flex-col gap-5" data-testid="english-practice-hub">
        {/* Top quick-start row */}
        <div className="grid gap-3 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <div className="flex flex-col justify-between gap-4 rounded-2xl border border-border/80 bg-card p-5 shadow-soft">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="truncate font-display text-xl font-semibold text-foreground">
                  {nextPassage ? nextPassage.title : loading ? '正在准备篇目…' : '等待导入英二真题'}
                </h2>
                {nextPassage ? (
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground tabular-nums">
                    <span className={cn('rounded-full border px-2 py-0.5 font-medium', statusPillClass(nextPassage.status))}>
                      {statusLabel(nextPassage.status)}
                    </span>
                    <span>{nextPassage.questionCount} 题</span>
                    {nextPassage.markCount > 0 ? <span>标黄 {nextPassage.markCount} 处</span> : null}
                    {nextPassage.elapsedMs > 0 ? (
                      <span className="inline-flex items-center gap-1">
                        <Clock className="size-3.5" />
                        {formatDurationCompact(nextPassage.elapsedMs)}
                      </span>
                    ) : null}
                  </div>
                ) : null}
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setImportOpen((v) => !v)}
                className="shrink-0 gap-1.5"
              >
                <FilePlus2 className="size-4" />
                导入真题
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {nextPassage ? (
                <Button
                  onClick={() => navigate(`/english/practice/${encodeURIComponent(nextPassage.id)}`)}
                  className="min-h-11 gap-2 px-5"
                  data-testid="english-practice-start-next"
                >
                  {nextPassage.status === 'unstarted' ? '开始刷这篇' : '继续刷这篇'}
                  <ArrowRight className="size-4" />
                </Button>
              ) : null}
              {overview ? (
                <span className="ml-auto text-xs tabular-nums text-muted-foreground">
                  已通关 {overview.masteredPassages} / {overview.totalPassages} 篇
                </span>
              ) : null}
            </div>
          </div>

          <div className="flex flex-col justify-between gap-4 rounded-2xl border border-ai-border/60 bg-ai-surface p-5 shadow-soft">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-baseline gap-2">
                <span className="font-display text-3xl font-semibold tabular-nums text-foreground">
                  {overview?.dueReviewCount ?? 0}
                </span>
                <span className="text-sm text-muted-foreground">
                  到期 / 共 {overview?.totalReviewCount ?? 0} 条卡点
                </span>
              </div>
              <Sparkles className="size-5 text-ai-accent" />
            </div>
            <div className="flex items-center gap-2">
              <Button
                asChild
                variant={overview && overview.dueReviewCount > 0 ? 'default' : 'outline'}
                className="min-h-11 flex-1 gap-1.5"
                data-testid="english-practice-open-review-pool"
              >
                <Link to="/english/practice/review">
                  <Target className="size-4" />
                  {overview && overview.dueReviewCount > 0 ? '开始轻回访' : '查看卡点池'}
                </Link>
              </Button>
            </div>
          </div>
        </div>

        {/* Optional Import Panel */}
        {importOpen ? (
          <div className="rounded-2xl border border-border bg-card p-4 shadow-soft">
            <div className="flex items-center justify-between gap-2">
              <div className="text-sm font-medium text-foreground">粘贴结构化英二真题 JSON（完形 / 阅读）</div>
              <Button variant="ghost" size="sm" onClick={() => setImportOpen(false)}>
                收起
              </Button>
            </div>
            <textarea
              value={importRaw}
              onChange={(e) => setImportRaw(e.target.value)}
              rows={6}
              placeholder='支持单个篇章对象或 { "passages": [...] }'
              className="mt-2 w-full rounded-xl border border-border bg-background p-3 font-mono text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            {importError ? <p className="mt-2 text-xs text-destructive">{importError}</p> : null}
            <div className="mt-3 flex justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setImportOpen(false)}>
                取消
              </Button>
              <Button size="sm" disabled={importing || !importRaw.trim()} onClick={() => void handleImport()}>
                {importing ? '导入中…' : '导入真题'}
              </Button>
            </div>
          </div>
        ) : null}

        {/* 4-Layer Error Stats Strip */}
        {overview &&
        Object.values(overview.errorLayerStats).some((count) => count > 0) ? (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {(['L1', 'L2', 'L3', 'L4'] as const).map((layer) => (
              <div
                key={layer}
                className="flex items-center justify-between rounded-xl border border-border/70 bg-card px-3.5 py-2.5"
              >
                <span className="text-xs text-muted-foreground">{ERROR_LAYER_LABELS[layer]}</span>
                <span className="font-mono text-sm font-semibold tabular-nums text-foreground">
                  {overview.errorLayerStats[layer]}
                </span>
              </div>
            ))}
          </div>
        ) : null}

        {error ? <p className="text-sm text-destructive">{error}</p> : null}

        {/* Year-Grouped Passages List */}
        <div className="flex flex-col gap-3">
          {(overview?.yearGroups ?? []).map((group) => (
            <section
              key={group.year}
              className="rounded-2xl border border-border/80 bg-card p-4 shadow-soft"
            >
              <div className="mb-3 flex items-center justify-between">
                <h3 className="font-display text-base font-semibold tabular-nums text-foreground">
                  {group.year} 年
                </h3>
                <span className="text-xs tabular-nums text-muted-foreground">
                  {group.passages.filter((p) => p.status === 'mastered').length} / {group.passages.length} 通关
                </span>
              </div>

              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {group.passages.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-col justify-between gap-2.5 rounded-xl border border-border/70 bg-background p-3.5 transition-colors hover:border-primary/40"
                  >
                    <Link
                      to={`/english/practice/${encodeURIComponent(item.id)}`}
                      className="flex flex-col gap-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="rounded-md bg-secondary px-2 py-0.5 text-xs font-medium text-secondary-foreground">
                          {item.slot}
                        </span>
                        <span
                          className={cn(
                            'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium',
                            statusPillClass(item.status),
                          )}
                        >
                          {item.status === 'mastered' ? <CheckCircle2 className="size-3" /> : null}
                          {statusLabel(item.status)}
                        </span>
                      </div>
                      <div className="line-clamp-2 text-sm font-medium text-foreground">
                        {item.title}
                      </div>
                    </Link>

                    <div className="flex items-center justify-between gap-2 border-t border-border/50 pt-2 text-xs tabular-nums text-muted-foreground">
                      <div className="flex items-center gap-2">
                        <span>
                          {item.graded
                            ? `${item.correctCount}/${item.questionCount} 对`
                            : `${item.answeredCount}/${item.questionCount} 题`}
                        </span>
                        {item.elapsedMs > 0 ? <span>{formatDurationCompact(item.elapsedMs)}</span> : null}
                        {item.markCount > 0 ? <span>标 {item.markCount}</span> : null}
                      </div>
                      {item.graded || item.answeredCount > 0 ? (
                        <button
                          type="button"
                          disabled={busyResetId === item.id}
                          onClick={() => void handleReset(item.id)}
                          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                          title="清空作答二刷（保留历史记录）"
                        >
                          <RotateCcw className="size-3" />
                          二刷
                        </button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>
    </EnglishZoneLayout>
  )
}
