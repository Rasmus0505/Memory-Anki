import { useCallback, useEffect, useMemo, useState } from 'react'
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

type StatusFilter = EnglishPassageStatus | 'all'

const STATUS_FILTER_OPTIONS: { value: StatusFilter; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'unstarted', label: '未开始' },
  { value: 'in_progress', label: '进行中' },
  { value: 'needs_remediation', label: '待补漏' },
  { value: 'mastered', label: '已通关' },
]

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
  const [selectedYear, setSelectedYear] = useState<number | null>(null)
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')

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

  // Default to the year of the next passage to study, so the list opens on what matters now.
  const activeYear =
    selectedYear ?? nextPassage?.year ?? overview?.yearGroups[0]?.year ?? null
  const visiblePassages = useMemo(() => {
    const group = overview?.yearGroups.find((g) => g.year === activeYear)
    if (!group) return []
    return statusFilter === 'all'
      ? group.passages
      : group.passages.filter((p) => p.status === statusFilter)
  }, [overview, activeYear, statusFilter])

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

        {/* Year switcher + status filter: choose a year first, then a single passage */}
        {overview && overview.yearGroups.length > 0 ? (
          <div className="flex flex-col gap-3">
            <div
              role="tablist"
              aria-label="选择年份"
              className="flex gap-2 overflow-x-auto pb-1"
            >
              {overview.yearGroups.map((group) => {
                const active = group.year === activeYear
                const masteredCount = group.passages.filter((p) => p.status === 'mastered').length
                return (
                  <button
                    key={group.year}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setSelectedYear(group.year)}
                    className={cn(
                      'flex shrink-0 flex-col items-start rounded-xl border px-3.5 py-2 text-left transition-colors',
                      active
                        ? 'border-primary bg-primary/10 text-foreground'
                        : 'border-border/70 bg-card text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <span className="font-display text-sm font-semibold tabular-nums">{group.year} 年</span>
                    <span className="text-[11px] tabular-nums">
                      {masteredCount}/{group.passages.length} 通关
                    </span>
                  </button>
                )
              })}
            </div>

            <div role="group" aria-label="按状态筛选" className="flex flex-wrap gap-1.5">
              {STATUS_FILTER_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={statusFilter === option.value}
                  onClick={() => setStatusFilter(option.value)}
                  className={cn(
                    'rounded-full border px-3 py-1 text-xs transition-colors',
                    statusFilter === option.value
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border/70 bg-card text-muted-foreground hover:text-foreground',
                  )}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {/* Compact single-column list for the selected year */}
        <div className="flex flex-col divide-y divide-border/60 overflow-hidden rounded-2xl border border-border/80 bg-card shadow-soft">
          {visiblePassages.map((item) => (
            <div
              key={item.id}
              className="flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-muted/40"
            >
              <Link
                to={`/english/practice/${encodeURIComponent(item.id)}`}
                className="flex min-w-0 flex-1 items-center gap-3"
              >
                <span className="shrink-0 rounded-md bg-secondary px-2 py-0.5 text-xs font-medium text-secondary-foreground">
                  {item.slot}
                </span>
                <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
                  {item.title}
                </span>
                <span
                  className={cn(
                    'inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium',
                    statusPillClass(item.status),
                  )}
                >
                  {item.status === 'mastered' ? <CheckCircle2 className="size-3" /> : null}
                  {statusLabel(item.status)}
                </span>
              </Link>

              <div className="hidden shrink-0 items-center gap-2 text-xs tabular-nums text-muted-foreground sm:flex">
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
                  className="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
                  title="清空作答二刷（保留历史记录）"
                >
                  <RotateCcw className="size-3" />
                  二刷
                </button>
              ) : null}
            </div>
          ))}
          {overview && visiblePassages.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-muted-foreground">
              {overview.yearGroups.length === 0 ? '还没有导入真题' : '这一年没有符合该状态的篇目'}
            </div>
          ) : null}
        </div>
      </div>
    </EnglishZoneLayout>
  )
}
