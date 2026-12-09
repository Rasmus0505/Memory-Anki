import type { MindMapEditorSurfaceProps } from '../MindMapEditorSurface.types'

export const EMPTY_SEGMENTS: NonNullable<MindMapEditorSurfaceProps['segments']> = []
export const EMPTY_UIDS: string[] = []
export const EMPTY_MASTERY_BY_UID: NonNullable<MindMapEditorSurfaceProps['masteryByNodeUid']> = {}
export const EMPTY_SEGMENT_RANGE_DRAFT: NonNullable<MindMapEditorSurfaceProps['segmentRangeDraft']> = {
  active: false,
  targetSegmentId: null,
  selectedNodeUids: [],
  overriddenConflictNodeUids: [],
}
