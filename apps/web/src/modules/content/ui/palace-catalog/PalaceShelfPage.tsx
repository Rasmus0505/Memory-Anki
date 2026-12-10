import { ChevronsDownUp, FolderTree, MoreHorizontal, Plus, Search, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/shared/components/ui/dropdown-menu'
import { cn } from '@/shared/lib/utils'
import { NewPalaceDialog } from './components/NewPalaceDialog'
import { SubjectPalacePanel } from './PalaceListPage'
import { useRouteResidency } from '@/shared/routing/RouteResidency'
import { PageHeader } from '@/shared/components/layout/PageHeader'
import { PageContainer } from '@/shared/components/layout/PageLayout'
import type { PalaceGroupedListResponse, PalaceSubjectShelfItem } from '@/shared/api/contracts'
import {
  getPalacesGroupedApi,
  getPalaceSubjectShelfApi,
  PALACE_CATALOG_INVALIDATED_EVENT,
} from '@/modules/content/domain/palace-entity/api'
import { isStudyTextLibraryPending, peekGroupedPalaces, peekSubjectShelf } from '@/shared/study-text/studyTextLibrary'
import { Button } from '@/shared/components/ui/button'
import { Card } from '@/shared/components/ui/card'
import { Input } from '@/shared/components/ui/input'
import { EmptyState, ErrorState } from '@/shared/components/state-placeholders'
import { PalaceShelfSkeleton } from './components/PalaceShelfSkeleton'
import { PalaceCatalogTree } from './components/PalaceCatalogTree'
import { usePalaceListCardActions } from '@/modules/content/ui/palace-catalog/components/palace-list/usePalaceListCardActions'
import { onAppEvent } from '@/shared/events/appEvents'
import {
  buildPalaceCatalogQuery,
  createEmptyPalaceGroupedListResponse,
  flattenGroupedPalaces,
} from '@/modules/content/ui/palace-catalog/model/palaceCatalog'

/** Fold memory for the shelf tree; separate from the editor's directory. */
const SHELF_TREE_VIEW_STATE_KEY = 'palace-shelf-tree'

/**
 * 知识库：左边一列学科，右边是选中学科的宫殿（没选时是整棵书架树）。
 * 页头只有搜索、一个主按钮「新建宫殿」（弹窗）和 ⋯（编辑知识结构、全部收起）。
 */
export default function PalaceShelfPage() {
  const navigate = useNavigate()
  const { isActive, becameActiveAt } = useRouteResidency()
  const seenActiveAtRef = useRef<number | null>(null)
  const [searchParams, setSearchParams] = useSearchParams()
  const search = searchParams.get('search') || ''
  const selectedSubjectId = searchParams.get('subjectId')
  const showUncategorizedOnly = searchParams.get('uncategorized') === 'true'
  const scoped = Boolean(selectedSubjectId) || showUncategorizedOnly
  const newOpen = searchParams.get('new') === '1'
  const searchRef = useRef<HTMLInputElement | null>(null)
  useEffect(() => {
    if (searchParams.get('focusSearch') !== 'true') return
    searchRef.current?.focus()
  }, [searchParams])
  const [items, setItems] = useState<PalaceSubjectShelfItem[]>(() => (search ? [] : peekSubjectShelf()?.items ?? []))
  const [groupedData, setGroupedData] = useState<PalaceGroupedListResponse | null>(() => (
    search ? null : peekGroupedPalaces()
  ))
  const [loadError, setLoadError] = useState<string | null>(null)
  const [collapseSignal, setCollapseSignal] = useState(0)

  const fetchShelfData = useCallback(async () => {
    const params = buildPalaceCatalogQuery({ search, selectedSubjectId: null })
    const shelfResponse = await getPalaceSubjectShelfApi(params)
    setItems(shelfResponse.items || [])
  }, [search])

  const fetchGroupedData = useCallback(async () => {
    const params = buildPalaceCatalogQuery({ search, selectedSubjectId: null })
    const groupedResponse = await getPalacesGroupedApi(params)
    setGroupedData(groupedResponse)
    return groupedResponse
  }, [search])

  const fetchData = useCallback(async () => {
    setLoadError(null)
    try {
      const [, grouped] = await Promise.all([fetchShelfData(), fetchGroupedData()])
      return grouped
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : '加载学科书架失败。')
      throw error
    }
  }, [fetchGroupedData, fetchShelfData])

  useEffect(() => { void fetchData().catch(() => undefined) }, [fetchData])

  useEffect(() => {
    return onAppEvent(PALACE_CATALOG_INVALIDATED_EVENT, () => { void fetchData().catch(() => undefined) })
  }, [fetchData])

  useEffect(() => {
    if (!isActive) return
    if (seenActiveAtRef.current === becameActiveAt) return
    const isFirstActivation = seenActiveAtRef.current == null
    seenActiveAtRef.current = becameActiveAt
    if (isFirstActivation) return
    void fetchData().catch(() => undefined)
  }, [becameActiveAt, fetchData, isActive])

  const subjectSummaries = useMemo(
    () => new Map(items.filter((item) => item.subject).map((item) => [item.subject!.id, item])),
    [items],
  )
  const hasPalaces = useMemo(
    () => flattenGroupedPalaces(groupedData ?? createEmptyPalaceGroupedListResponse()).length > 0
      || (groupedData?.ungrouped.length ?? 0) > 0,
    [groupedData],
  )
  const cardActions = usePalaceListCardActions({
    fetchData: async () => (await fetchData()) ?? createEmptyPalaceGroupedListResponse(),
    navigate,
  })

  const setSearch = (value: string) =>
    setSearchParams((params) => {
      if (value) params.set('search', value)
      else params.delete('search')
      return params
    }, { replace: true })
  const setNewOpen = (open: boolean) =>
    setSearchParams((params) => {
      if (open) params.set('new', '1')
      else params.delete('new')
      return params
    }, { replace: true })
  const selectScope = (next: { subjectId?: number; uncategorized?: boolean } | null) =>
    setSearchParams((params) => {
      params.delete('subjectId')
      params.delete('uncategorized')
      if (next?.subjectId) params.set('subjectId', String(next.subjectId))
      if (next?.uncategorized) params.set('uncategorized', 'true')
      return params
    })
  const subjects = items.filter((item) => item.subject)
  // 没有学科的宫殿（不是旧的「分组」概念）。
  const hasUngrouped = items.some((item) => !item.subject && item.palace_count > 0)

  const searchBox = (
    <div className="relative w-full min-w-0 sm:w-64">
      <Search className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        ref={searchRef}
        aria-label="搜索学科或宫殿"
        placeholder="搜索宫殿…"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        className="h-9 pl-9 pr-9"
      />
      {search ? (
        <button
          type="button"
          aria-label="清除搜索"
          title="清除搜索"
          onClick={() => setSearch('')}
          className="absolute right-1.5 top-1/2 flex size-7 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <X className="size-4" />
        </button>
      ) : null}
    </div>
  )

  const scopeItem = (key: string, label: string, active: boolean, onSelect: () => void, meta?: { count?: number; due?: number; color?: string | null }) => (
    <button
      key={key}
      type="button"
      onClick={onSelect}
      aria-current={active ? 'true' : undefined}
      className={cn(
        'ma-pressable flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors md:w-full',
        active ? 'bg-primary-soft font-medium text-primary-strong' : 'text-foreground/80 hover:bg-accent hover:text-foreground',
      )}
    >
      {meta?.color !== undefined ? <span className="size-2 shrink-0 rounded-[2px]" style={{ backgroundColor: meta.color || 'var(--color-muted-foreground)' }} /> : null}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {meta?.due ? <span className="rounded-full bg-mark-soft px-1.5 text-[11px] font-semibold tabular-nums text-mark" title="到期单元">{meta.due}</span> : null}
      {meta?.count != null ? <span className="hidden text-xs tabular-nums text-ink-faint md:inline">{meta.count}</span> : null}
    </button>
  )

  return (
    <PageContainer wide>
      <PageHeader
        title="知识库"
        actions={
          <>
            <div className="max-sm:hidden">{searchBox}</div>
            <Button size="sm" onClick={() => setNewOpen(true)}><Plus />新建宫殿</Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="icon" variant="ghost" className="size-9 text-muted-foreground" aria-label="更多">
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-40">
                <DropdownMenuItem onSelect={() => navigate('/knowledge')}><FolderTree />编辑知识结构</DropdownMenuItem>
                <DropdownMenuItem disabled={Boolean(search)} onSelect={() => setCollapseSignal((value) => value + 1)}><ChevronsDownUp />全部收起</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        }
      />
      <div className="sm:hidden">{searchBox}</div>

      <div className="flex flex-col gap-4 md:flex-row md:items-start md:gap-6">
        <nav aria-label="学科" className={cn(!scoped && 'max-md:hidden', '-mx-1 flex gap-1 overflow-x-auto px-1 pb-1 [scrollbar-width:none] md:sticky md:top-4 md:mx-0 md:w-56 md:shrink-0 md:flex-col md:overflow-visible md:p-0')}>
          {scopeItem('all', '全部学科', !scoped, () => selectScope(null))}
          {subjects.map((item) => scopeItem(
            `subject:${item.subject!.id}`,
            item.subject!.name,
            selectedSubjectId === String(item.subject!.id),
            () => selectScope({ subjectId: item.subject!.id }),
            { count: item.palace_count, due: item.due_now_count, color: item.subject!.color ?? null },
          ))}
          {hasUngrouped ? scopeItem('uncategorized', '未分类', showUncategorizedOnly, () => selectScope({ uncategorized: true }), { color: null }) : null}
        </nav>

        <section className="min-w-0 flex-1">
      {scoped ? (
        <SubjectPalacePanel
          selectedSubjectId={selectedSubjectId}
          showUncategorizedOnly={showUncategorizedOnly}
          search={search}
          collapseSignal={collapseSignal}
        />
      ) : loadError && !groupedData ? (
        <ErrorState
          title="学科书架加载失败"
          description={loadError}
          action={
            <Button type="button" variant="outline" size="sm" onClick={() => void fetchData().catch(() => undefined)}>
              重新加载
            </Button>
          }
        />
      ) : !groupedData ? (
        <PalaceShelfSkeleton />
      ) : hasPalaces || items.length > 0 ? (
        <Card className="p-1" data-testid="shelf-tree">
          <PalaceCatalogTree
            grouped={groupedData}
            subjectSummaries={subjectSummaries}
            onPalaceReview={cardActions.onPalaceReview}
            onDelete={cardActions.onDelete}
            expandAll={Boolean(search)}
            highlight={search}
            collapseSignal={collapseSignal}
            viewStateKey={SHELF_TREE_VIEW_STATE_KEY}
            emptyState={search ? '没有匹配的学科或宫殿。' : '还没有宫殿。'}
          />
        </Card>
      ) : isStudyTextLibraryPending() ? (
        <PalaceShelfSkeleton />
      ) : (
        <Card>
          <EmptyState
            variant="create"
            title={search ? '没有匹配的学科或宫殿' : '先从一本书开始'}
            description={search ? '换一个关键词试试。' : (
              <div className="space-y-1.5">
                <p>把一个章节建成宫殿：导图就是复习单元，之后每天回来翻卡。</p>
                <ol className="mx-auto max-w-xs space-y-1 text-left text-[13px]">
                  <li><span className="ma-figure mr-1.5 text-ink-faint">01</span>新建宫殿，绑定一个章节</li>
                  <li><span className="ma-figure mr-1.5 text-ink-faint">02</span>在导图里写下知识节点</li>
                  <li><span className="ma-figure mr-1.5 text-ink-faint">03</span>回到思维导图，开始第一次翻卡</li>
                </ol>
              </div>
            )}
            action={
              <Button variant="outline" size="sm" onClick={() => setNewOpen(true)}><Plus />创建第一个宫殿</Button>
            }
          />
        </Card>
      )}
        </section>
      </div>
      <NewPalaceDialog
        open={newOpen}
        onOpenChange={setNewOpen}
        subjectId={selectedSubjectId && /^\d+$/.test(selectedSubjectId) ? Number(selectedSubjectId) : null}
      />
    </PageContainer>
  )
}
