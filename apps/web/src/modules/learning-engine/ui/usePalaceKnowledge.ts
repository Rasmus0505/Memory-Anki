import { useCallback, useEffect, useMemo, useState } from 'react'
import { getPalaceGraphApi } from '../api/learningEngineApi'
import type { PalaceGraph, PointStatus } from '../model/types'

export const POINT_STATUS_LABELS: Record<PointStatus, string> = {
  fog: '还没学',
  fresh: '初识',
  amber: '快忘了，现在复习最划算',
  red: '已经过期',
  green: '稳固',
  gold: '精通',
}

export type PalacePoint = PalaceGraph['points'][number]

/** 「能记多久」的大白话：不到 1 天就直说。 */
export function keepsFor(days: number): string {
  return days < 1 ? '能记不到 1 天' : `能记 ${Math.round(days)} 天`
}

function describe(point: PalacePoint): string {
  const parts = [POINT_STATUS_LABELS[point.status]]
  if (point.recall != null) parts.push(`想起把握 ${Math.round(point.recall * 100)}%`)
  if (point.stability_days != null) parts.push(keepsFor(point.stability_days))
  return `${point.name} · ${parts.join(' · ')}`
}

/** 一座宫殿的知识点层：给导图上色用的 masteryByNodeUid、节点 → 知识点、相关节点。 */
export function usePalaceKnowledge(palaceId: number | null, enabled: boolean) {
  const [graph, setGraph] = useState<PalaceGraph | null>(null)

  const reload = useCallback(async () => {
    if (palaceId == null) return
    try {
      setGraph(await getPalaceGraphApi(palaceId))
    } catch {
      setGraph(null)
    }
  }, [palaceId])

  useEffect(() => {
    if (enabled) void reload()
  }, [enabled, reload])

  const { pointByNode, pointById, masteryByNodeUid } = useMemo(() => {
    const byNode = new Map<string, PalacePoint>()
    const byId = new Map<string, PalacePoint>()
    const mastery: Record<string, { status: string; manualLabel: string }> = {}
    for (const point of graph?.points ?? []) {
      byId.set(point.id, point)
      for (const uid of point.node_uids) {
        if (byNode.has(uid)) continue
        byNode.set(uid, point)
        mastery[uid] = { status: `knowledge-${point.status}`, manualLabel: describe(point) }
      }
    }
    return { pointByNode: byNode, pointById: byId, masteryByNodeUid: mastery }
  }, [graph])

  /** 和这个点有关系（前置 / 易混 / 对比 / 因果）的本宫殿节点：选中时在导图上点亮。 */
  const relatedNodeUids = useCallback((pointId: string | null): string[] => {
    if (!pointId || !graph) return []
    const others = graph.edges.flatMap((e) => (e.src === pointId ? [e.dst] : e.dst === pointId ? [e.src] : []))
    return others.flatMap((id) => pointById.get(id)?.node_uids.slice(0, 1) ?? [])
  }, [graph, pointById])

  return { graph, reload, pointByNode, pointById, masteryByNodeUid, relatedNodeUids }
}
