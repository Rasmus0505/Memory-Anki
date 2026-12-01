import { useCallback, useEffect, useRef, useState, type MutableRefObject, type RefObject } from 'react'
import { dispatchGlobalFeedback } from '@/shared/feedback/globalFeedbackModel'
import { isEditableKeyboardTarget } from '../mindMapEditorSurfaceDom'
import type { MindMapInteractionState } from '../mindMapEditorSurfaceKeyboard'
import type { MindMapEditorSurfaceProps } from '../MindMapEditorSurface.types'

type ViewMode = 'map' | 'article'

/** 脑图 ↔ 文章视图的切换：记住两边各看到哪个节点，并接管 Alt+R。 */
export function useMindMapViewMode({
  defaultViewMode,
  onViewModeChange,
  frameRef,
  interactionRef,
  commitEditingDraft,
  selectNode,
  selectedNodeId,
  focusRequestNodeUid,
  focusRequestNonce,
  initialFocusNodeUid,
  highlightedNodeUids,
}: Pick<
  MindMapEditorSurfaceProps,
  'onViewModeChange' | 'focusRequestNodeUid' | 'focusRequestNonce' | 'initialFocusNodeUid' | 'highlightedNodeUids'
> & {
  defaultViewMode: ViewMode
  frameRef: RefObject<HTMLDivElement | null>
  interactionRef: MutableRefObject<MindMapInteractionState>
  commitEditingDraft: () => void
  selectNode: (nodeId: string | null) => void
  selectedNodeId: string | null
}) {
  const [viewMode, setViewModeState] = useState<ViewMode>(defaultViewMode)
  const viewModeRef = useRef<ViewMode>(viewMode)
  viewModeRef.current = viewMode
  const onViewModeChangeRef = useRef(onViewModeChange)
  onViewModeChangeRef.current = onViewModeChange
  const [articleLocateTarget, setArticleLocateTarget] = useState<{
    uid: string | null
    nonce: number
  }>({ uid: null, nonce: 0 })
  const [mapReturnFocusNodeId, setMapReturnFocusNodeId] = useState<string | null>(null)
  const activeArticleReadingNodeRef = useRef<string | null>(null)

  const locateInArticle = useCallback((uid: string) => {
    setArticleLocateTarget((prev) => ({ uid, nonce: prev.nonce + 1 }))
  }, [])
  const trackArticleReadingNode = useCallback((uid: string | null) => {
    activeArticleReadingNodeRef.current = uid
  }, [])

  const switchViewMode = useCallback(
    (nextMode: 'map' | 'article', explicitFocusNodeUid?: string | null) => {
      if (interactionRef.current.mode === 'editing') {
        commitEditingDraft()
      }
      if (nextMode === 'article') {
        const targetUid =
          explicitFocusNodeUid ??
          selectedNodeId ??
          focusRequestNodeUid ??
          initialFocusNodeUid ??
          highlightedNodeUids?.[0] ??
          null
        setArticleLocateTarget((prev) => ({ uid: targetUid, nonce: prev.nonce + 1 }))
        setViewModeState('article')
        onViewModeChangeRef.current?.('article')
        dispatchGlobalFeedback('mode_switch', { origin: 'toolbar', label: 'ARTICLE' })
        return
      }
      const returnUid =
        explicitFocusNodeUid ??
        selectedNodeId ??
        activeArticleReadingNodeRef.current ??
        null
      if (returnUid) {
        setMapReturnFocusNodeId(returnUid)
        selectNode(returnUid)
      }
      setViewModeState('map')
      onViewModeChangeRef.current?.('map')
      dispatchGlobalFeedback('mode_switch', { origin: 'toolbar', label: 'MINDMAP' })
    },
    [
      commitEditingDraft,
      focusRequestNodeUid,
      highlightedNodeUids,
      initialFocusNodeUid,
      interactionRef,
      selectNode,
      selectedNodeId,
    ],
  )

  // Sync incoming focus requests (e.g. from lookup dialog or search jump) while in article mode.
  useEffect(() => {
    if (viewMode !== 'article' || !focusRequestNodeUid) return
    setArticleLocateTarget((prev) => ({ uid: focusRequestNodeUid, nonce: prev.nonce + 1 }))
  }, [focusRequestNodeUid, focusRequestNonce, viewMode])

  // Global Alt+R shortcut toggles map ↔ article on the topmost visible mindmap surface.
  useEffect(() => {
    if (typeof window === 'undefined') return
    const handleGlobalKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || !event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      if (event.key.toLowerCase() !== 'r') return
      const target = event.target instanceof HTMLElement ? event.target : null
      if (isEditableKeyboardTarget(target)) return
      const frame = frameRef.current
      if (!frame) return
      const isVisibleElement = (el: HTMLElement) => {
        if (!el.isConnected) return false
        const style = window.getComputedStyle(el)
        if (style.display === 'none' || style.visibility === 'hidden') return false
        const rect = el.getBoundingClientRect()
        // In jsdom getBoundingClientRect returns 0x0; allow when style isn't hidden.
        return rect.width > 0 || rect.height > 0 || el.offsetParent !== null || navigator.userAgent.includes('jsdom')
      }
      if (!isVisibleElement(frame)) return
      const activeEl = document.activeElement instanceof HTMLElement ? document.activeElement : null
      if (activeEl && frame.contains(activeEl)) {
        event.preventDefault()
        switchViewMode(viewModeRef.current === 'article' ? 'map' : 'article')
        return
      }
      const allVisibleHosts = Array.from(
        document.querySelectorAll<HTMLElement>('[data-mindmap-view-host="true"]'),
      ).filter(isVisibleElement)
      if (allVisibleHosts[allVisibleHosts.length - 1] !== frame) return
      event.preventDefault()
      switchViewMode(viewModeRef.current === 'article' ? 'map' : 'article')
    }
    window.addEventListener('keydown', handleGlobalKeyDown)
    return () => window.removeEventListener('keydown', handleGlobalKeyDown)
  }, [frameRef, switchViewMode])

  return {
    viewMode,
    viewModeRef,
    switchViewMode,
    articleLocateTarget,
    mapReturnFocusNodeId,
    locateInArticle,
    trackArticleReadingNode,
  }
}
