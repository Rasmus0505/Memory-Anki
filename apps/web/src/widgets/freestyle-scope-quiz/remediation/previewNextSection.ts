import type { UnitPreviewCoverage } from './previewModel'
import type { RemediationQuestionItem } from './remediationJsonParser'
import type { UnitLiveSnapshot } from './unitStatusModel'

/**
 * 「预习下一节」：按章节地图顺序，从本次预习的最后一节往后找第一个还没预习完的单元。
 * 预习完 = 有覆盖统计且考点全覆盖；没有考点统计的单元只要出过预习题就算预习过。
 */
export function findNextPreviewUnit({
  units,
  selectedUnitIds,
  previewItems,
  coverage,
}: {
  units: readonly UnitLiveSnapshot[]
  selectedUnitIds: readonly string[]
  previewItems: readonly RemediationQuestionItem[]
  coverage: ReadonlyMap<string, UnitPreviewCoverage>
}): UnitLiveSnapshot | null {
  if (units.length === 0) return null
  const current = new Set<string>([
    ...selectedUnitIds,
    ...previewItems.map((item) => item.remediationMeta.unitId),
  ])
  if (current.size === 0) return null
  let anchor = -1
  units.forEach((unit, idx) => {
    if (current.has(unit.unitId)) anchor = idx
  })
  if (anchor < 0) return null
  const previewed = new Set(previewItems.map((item) => item.remediationMeta.unitId))
  for (let idx = anchor + 1; idx < units.length; idx += 1) {
    const unit = units[idx]
    if (current.has(unit.unitId)) continue
    const cov = coverage.get(unit.unitId)
    const done = cov && cov.totalNodes > 0
      ? cov.coveredNodes >= cov.totalNodes
      : previewed.has(unit.unitId) || (cov?.questionCount ?? 0) > 0
    if (!done) return unit
  }
  return null
}
