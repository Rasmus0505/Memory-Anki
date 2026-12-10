import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useRouteResidency } from '@/shared/routing/RouteResidency'
import { PalaceCatalogTree } from '@/modules/content/ui/palace-catalog/components/PalaceCatalogTree'
import { getPalacesGroupedApi, PALACE_CATALOG_INVALIDATED_EVENT } from '@/modules/content/domain/palace-entity/api'
import { Button } from '@/shared/components/ui/button'
import { Card } from '@/shared/components/ui/card'
import { EmptyState } from '@/shared/components/state-placeholders'
import {
  SubjectMemoryLadder,
  stageLabel,
  useSubjectMemoryLadder,
  type SubjectMemoryLadderKey,
} from '@/modules/memory/public'
import { ErrorState } from '@/shared/components/state-placeholders'
import { onAppEvent } from '@/shared/events/appEvents'
import { SkeletonListRows } from '@/shared/components/ui/skeleton-layout'
import { usePalaceListCardActions } from '@/modules/content/ui/palace-catalog/components/palace-list/usePalaceListCardActions'
import {
  PALACE_CATALOG_GROUPED_QUERY_KEY,
  buildPalaceCatalogGroupedQueryKey,
  buildPalaceCatalogQuery,
  createEmptyPalaceGroupedListResponse,
  filterGroupedPalacesByPalaceIds,
  filterGroupedPalacesBySearch,
  filterGroupedPalacesByScope,
  flattenGroupedPalaces,
} from '@/modules/content/ui/palace-catalog/model/palaceCatalog'

/** Old bookmark: the subject list now lives inside 知识库 (`/palaces?subjectId=…`). */
export default function PalaceList() {
  const { search } = useLocation()
  return <Navigate to={`/palaces${search}`} replace />
}

/**
 * 知识库右栏（选中一个学科时）：记忆阶梯 + 这本书的宫殿树。
 * 搜索框和「全部收起」由知识库页头统一提供。
 */
export function SubjectPalacePanel({ selectedSubjectId, showUncategorizedOnly, search, collapseSignal }: {
  selectedSubjectId: string | null
  showUncategorizedOnly: boolean
  search: string
  collapseSignal: number
}) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { isActive, becameActiveAt } = useRouteResidency()
  const seenActiveAtRef = useRef<number | null>(null)
  const catalogScope = useMemo(
    () => ({ selectedSubjectId, showUncategorizedOnly }),
    [selectedSubjectId, showUncategorizedOnly],
  )
  const catalogQueryParams = useMemo(
    () => buildPalaceCatalogQuery({ search: '', selectedSubjectId }),
    [selectedSubjectId],
  )
  const subjectKey = useMemo<SubjectMemoryLadderKey | null>(() => {
    if (showUncategorizedOnly) return 'unassigned'
    if (!selectedSubjectId) return null
    if (!/^\d+$/.test(selectedSubjectId)) return 'unassigned'
    const subjectId = Number(selectedSubjectId)
    return Number.isSafeInteger(subjectId) && subjectId > 0 ? subjectId : null
  }, [selectedSubjectId, showUncategorizedOnly])
  const memoryLadder = useSubjectMemoryLadder(subjectKey)
  // 间隔段筛选是这本书内的临时视图，换学科时自动回到“全部”。
  const [stageFilter, setStageFilter] = useState<number | null>(null)
  useEffect(() => { setStageFilter(null) }, [subjectKey])
  const activeStage = stageFilter == null
    ? null
    : memoryLadder.stages.find((item) => item.stage_index === stageFilter) ?? null
  const stagePalaceIds = useMemo(
    () => (activeStage ? new Set(activeStage.palaces.map((palace) => palace.palace_id)) : null),
    [activeStage],
  )

  const palaceCatalogQuery = useQuery({
    queryKey: buildPalaceCatalogGroupedQueryKey(catalogQueryParams),
    queryFn: () => getPalacesGroupedApi(catalogQueryParams),
    select: (data) => {
      const scopedData = filterGroupedPalacesByScope(data, catalogScope)
      return filterGroupedPalacesBySearch(scopedData, search)
    },
  })

  const groupedData = palaceCatalogQuery.data ?? createEmptyPalaceGroupedListResponse()
  const loadError = palaceCatalogQuery.error
    ? palaceCatalogQuery.error instanceof Error ? palaceCatalogQuery.error.message : '加载记忆宫殿失败。'
    : null
  const hasLoaded = palaceCatalogQuery.data !== undefined
  const isInitialLoading = palaceCatalogQuery.isPending && !hasLoaded

  const fetchData = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: PALACE_CATALOG_GROUPED_QUERY_KEY, refetchType: 'none' })
    const result = await palaceCatalogQuery.refetch()
    if (result.error) throw result.error
    return result.data ?? createEmptyPalaceGroupedListResponse()
  }, [palaceCatalogQuery, queryClient])

  const visibleGroupedData = useMemo(
    () => (stagePalaceIds ? filterGroupedPalacesByPalaceIds(groupedData, stagePalaceIds) : groupedData),
    [groupedData, stagePalaceIds],
  )
  const hasVisiblePalaces = useMemo(() => flattenGroupedPalaces(visibleGroupedData).length > 0, [visibleGroupedData])

  useEffect(() => {
    return onAppEvent(PALACE_CATALOG_INVALIDATED_EVENT, () => {
      void queryClient.invalidateQueries({ queryKey: PALACE_CATALOG_GROUPED_QUERY_KEY })
    })
  }, [queryClient])

  useEffect(() => {
    if (!isActive) return
    if (seenActiveAtRef.current === becameActiveAt) return
    const isFirstActivation = seenActiveAtRef.current == null
    seenActiveAtRef.current = becameActiveAt
    if (isFirstActivation) return
    void queryClient.invalidateQueries({ queryKey: PALACE_CATALOG_GROUPED_QUERY_KEY })
  }, [becameActiveAt, isActive, queryClient])

  const cardActions = usePalaceListCardActions({ fetchData, navigate, subjectId: selectedSubjectId })

  if (isInitialLoading) { return <SkeletonListRows rows={6} withTrailing framed trailingClassName="h-5 w-14 rounded-full" /> }

  if (loadError && !hasLoaded) {
    return (
      <ErrorState
        title="记忆宫殿加载失败"
        description={loadError}
        action={
          <Button type="button" variant="outline" size="sm" onClick={() => void fetchData().catch(() => undefined)}>
            重新加载
          </Button>
        }
      />
    )
  }

  return (
    <div className="flex flex-col gap-4">
      {subjectKey != null && (
        <SubjectMemoryLadder
          subjectKey={subjectKey}
          variant="full"
          selectedStageIndex={stageFilter}
          onStageSelect={setStageFilter}
        />
      )}

      {loadError ? (
        <ErrorState
          title="记忆宫殿刷新失败"
          description={loadError}
          action={
            <Button type="button" variant="outline" size="sm" onClick={() => void fetchData().catch(() => undefined)}>
              重新加载
            </Button>
          }
        />
      ) : (
        <>
          {activeStage && activeStage.palace_count > 0 ? (
            <div
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-info/25 bg-info/5 px-4 py-2.5 text-sm"
              data-testid="stage-filter-banner"
            >
              <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
                <span className="rounded-full bg-info/15 px-2.5 py-0.5 text-xs font-semibold text-foreground">
                  {stageLabel(activeStage.interval_days)}
                </span>
                <span>
                  下方只显示这一档的 <strong className="text-foreground">{activeStage.palace_count}</strong> 座宫殿
                  · {activeStage.unit_count} 个记忆单元
                </span>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="shrink-0 rounded-xl"
                onClick={() => setStageFilter(null)}
              >
                查看全部
              </Button>
            </div>
          ) : null}
          {hasVisiblePalaces ? (
            <Card className="p-1" data-testid="list-tree">
              <PalaceCatalogTree
                grouped={visibleGroupedData}
                onPalaceReview={cardActions.onPalaceReview}
                onDelete={cardActions.onDelete}
                expandAll={Boolean(search) || Boolean(activeStage)}
                highlight={search}
                hideSubjectRows
                defaultExpanded
                collapseSignal={collapseSignal}
                viewStateKey={`palace-list-tree:${selectedSubjectId ?? (showUncategorizedOnly ? 'uncategorized' : 'all')}`}
              />
            </Card>
          ) : (
            <Card>
              <EmptyState
                variant="create"
                title={
                  activeStage
                    ? (search ? '这一段间隔里没有匹配的宫殿' : `「${stageLabel(activeStage.interval_days)}」间隔段没有宫殿`)
                    : search ? '没有匹配的记忆宫殿' : '这个书架还没有宫殿'
                }
                description={
                  activeStage
                    ? (search ? '换一个关键词，或查看全部宫殿。' : '这一段间隔暂时没有宫殿；换一段，或查看全部宫殿。')
                    : search ? '换一个关键词，或清除搜索后查看全部宫殿。' : '用右上角「新建宫殿」建第一座，或在左边换一本书。'
                }
                action={
                  activeStage ? (
                    <Button type="button" variant="outline" size="sm" onClick={() => setStageFilter(null)}>
                      查看全部宫殿
                    </Button>
                  ) : null
                }
              />
            </Card>
          )}
        </>
      )}
    </div>
  )
}
