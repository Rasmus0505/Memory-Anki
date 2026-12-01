import { useCallback, useEffect, type MutableRefObject } from 'react'
import type { MindMapEditorState } from '@/shared/api/contracts'
import { buildSelectionFromDoc } from '../documentGraphProjection'
import { selectedInteraction, type MindMapInteractionState } from '../mindMapEditorSurfaceKeyboard'
import type { MindMapEditorSurfaceProps } from '../MindMapEditorSurface.types'

/** 节点选中：单选 / 多选切换，以及节点被删或移出当前分支后清掉失效的选中。 */
export function useMindMapSelection({
  interactionRef,
  replaceInteraction,
  commitEditingDraft,
  getCurrentEditorDoc,
  nodes,
  selectedNodeId,
  selectedNodeIds,
  onNodeActive,
  onNodeActiveRef,
}: {
  interactionRef: MutableRefObject<MindMapInteractionState>
  replaceInteraction: (next: MindMapInteractionState) => void
  commitEditingDraft: () => void
  getCurrentEditorDoc: () => MindMapEditorState['editor_doc']
  nodes: readonly { id: string }[]
  selectedNodeId: string | null
  selectedNodeIds: readonly string[]
  onNodeActive: MindMapEditorSurfaceProps['onNodeActive']
  onNodeActiveRef: MutableRefObject<MindMapEditorSurfaceProps['onNodeActive']>
}) {
  useEffect(() => {
    if (selectedNodeIds.length === 0) return
    const validIds = new Set(nodes.map((node) => node.id))
    const nextIds = selectedNodeIds.filter((id) => validIds.has(id))
    if (nextIds.length === selectedNodeIds.length && selectedNodeId && validIds.has(selectedNodeId)) {
      return
    }
    if (nextIds.length === 0) {
      replaceInteraction({ mode: 'idle' })
      onNodeActiveRef.current?.([])
      return
    }
    const primaryId =
      selectedNodeId && nextIds.includes(selectedNodeId)
        ? selectedNodeId
        : nextIds[nextIds.length - 1]!
    replaceInteraction(selectedInteraction(primaryId, nextIds))
    onNodeActiveRef.current?.(buildSelectionFromDoc(getCurrentEditorDoc(), primaryId))
  }, [
    getCurrentEditorDoc,
    nodes,
    onNodeActiveRef,
    replaceInteraction,
    selectedNodeId,
    selectedNodeIds,
  ])

  const selectNode = useCallback(
    (nodeId: string | null, options?: { additive?: boolean }) => {
      const current = interactionRef.current
      if (current.mode === 'editing' && current.nodeId === nodeId && !options?.additive) return
      if (current.mode === 'editing') commitEditingDraft()
      if (!nodeId) {
        replaceInteraction({ mode: 'idle' })
        onNodeActive?.([])
        return
      }
      // Skip redundant select→re-render on the second click of a double-click;
      // remounting yellow-emphasis markup mid-gesture can drop the dblclick event.
      if (
        !options?.additive &&
        current.mode === 'selected' &&
        current.primaryId === nodeId &&
        current.nodeIds.length === 1 &&
        current.nodeIds[0] === nodeId
      ) {
        return
      }
      if (options?.additive) {
        const existing =
          current.mode === 'selected'
            ? current.nodeIds
            : current.mode === 'editing'
              ? [current.nodeId]
              : []
        const set = new Set(existing)
        if (set.has(nodeId)) {
          set.delete(nodeId)
          if (set.size === 0) {
            replaceInteraction({ mode: 'idle' })
            onNodeActive?.([])
            return
          }
          const nodeIds = [...set]
          const primaryId =
            current.mode === 'selected' && set.has(current.primaryId)
              ? current.primaryId
              : nodeIds[nodeIds.length - 1]!
          replaceInteraction(selectedInteraction(primaryId, nodeIds))
          onNodeActive?.(buildSelectionFromDoc(getCurrentEditorDoc(), primaryId))
          return
        }
        set.add(nodeId)
        replaceInteraction(selectedInteraction(nodeId, [...set]))
        onNodeActive?.(buildSelectionFromDoc(getCurrentEditorDoc(), nodeId))
        return
      }
      replaceInteraction(selectedInteraction(nodeId))
      onNodeActive?.(buildSelectionFromDoc(getCurrentEditorDoc(), nodeId))
    },
    [commitEditingDraft, getCurrentEditorDoc, interactionRef, onNodeActive, replaceInteraction],
  )

  return selectNode
}
