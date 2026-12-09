import { useMemo } from 'react'
import type { EditorDocGraphOptions } from './documentGraphProjection'
import { mergeMindMapGraphOptions, type MindMapCapability } from './capabilities'

export function useMindMapGraphOptionsSignature(inputs: {
  capabilities: readonly MindMapCapability[]
  segments: unknown
  activeSegmentId: unknown
  segmentColorMode: unknown
  segmentRangeDraft: unknown
  highlightedNodeUids: unknown
  outlinedNodeUids: unknown
  mutedNodeUids: unknown
  masteryByNodeUid: unknown
  statusChipsByNodeUid: unknown
  countBadgeByNodeUid: unknown
  nodeProgressByNodeUid?: unknown
  practiceModeActive: unknown
  providedCapabilities: unknown
}): { graphOptions: EditorDocGraphOptions; graphOptionsSignature: string } {
  const {
    capabilities,
    segments, activeSegmentId, segmentColorMode, segmentRangeDraft,
    highlightedNodeUids, outlinedNodeUids, mutedNodeUids,
    masteryByNodeUid, statusChipsByNodeUid, countBadgeByNodeUid, nodeProgressByNodeUid,
    practiceModeActive, providedCapabilities,
  } = inputs
  const graphOptions = useMemo(() => mergeMindMapGraphOptions(capabilities), [capabilities])
  const graphOptionsSignature = useMemo(
    () => JSON.stringify(graphOptions),
    // graphOptions is derived from exactly these inputs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      segments, activeSegmentId, segmentColorMode, segmentRangeDraft,
      highlightedNodeUids, outlinedNodeUids, mutedNodeUids,
      masteryByNodeUid, statusChipsByNodeUid, countBadgeByNodeUid, nodeProgressByNodeUid,
      practiceModeActive, providedCapabilities,
    ],
  )
  return { graphOptions, graphOptionsSignature }
}
