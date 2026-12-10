import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { FileText } from 'lucide-react'
import { useQuizLauncher } from '@/widgets/quiz-launcher'
import { usePalaceQuizNodeBindings } from '@/modules/quiz/public'
import { buildAttachmentUrl, getPalaceEditorApi, savePalaceEditorApi } from '@/modules/content/public'
import { PageHeader } from '@/shared/components/layout/PageHeader'
import { MindMapSplitLayout, SplitPanelToggle } from '@/shared/components/layout/MindMapSplitLayout'
import { LoadingState } from '@/shared/components/state-placeholders'
import { MindMapEditorSurface, MindMapPageToolbar, type MindMapEditorSurfaceHandle } from '@/modules/content/public'
import { PalaceModeSwitch } from '@/shared/components/layout/PalaceModeSwitch'
import { Card, CardContent } from '@/shared/components/ui/card'
import { useMindMapDocumentSession } from '@/shared/hooks/useMindMapDocumentSession'
import { MindMapDocumentConflictDialog } from '@/shared/components/mindmap-document-conflict'
import { cn } from '@/shared/lib/utils'
import { readMindMapEditorState } from '@/modules/content/public'
import {
  isStudyTextLibraryPending,
  peekPalaceEditor,
  rememberPalaceEditorDraft,
} from '@/shared/study-text/studyTextLibrary'
import { detectClientSource } from '@/shared/lib/clientSource'
import { useRouteResidency } from '@/shared/routing/RouteResidency'
import { usePalacePracticeMode } from '@/modules/content/public'
import { KnowledgeLegend, PointRelationsPanel, usePalaceKnowledge } from '@/modules/learning-engine/public'

interface PalaceMeta {
  id: number
  title: string
  description: string
  attachments: Array<{ id: number; original_name: string }>
  chapters: Array<{ id: number; name: string; subject?: { id: number; name: string } | null }>
}

export default function PalaceView() {
  const { isActive, fullPath } = useRouteResidency()
  const { id } = useParams()
  const { openQuizLauncher } = useQuizLauncher()
  const parsedPalaceId = id ? Number(id) : null
  const palaceId =
    parsedPalaceId != null && Number.isFinite(parsedPalaceId) && parsedPalaceId > 0 ? parsedPalaceId : null
  const isPwaClient = detectClientSource() === 'pwa'
  const mindMapFrameRef = useRef<MindMapEditorSurfaceHandle | null>(null)
  const [mindMapFullscreen, setMindMapFullscreen] = useState(false)
  const [mindMapNativeFullscreen, setMindMapNativeFullscreen] = useState(false)
  const [mindMapUiCleared, setMindMapUiCleared] = useState(false)
  // 宫殿信息默认收起：打开宫殿先看到整张导图，需要时再展开。
  const [sidePanelCollapsed, setSidePanelCollapsed] = useState(true)
  const [shouldMountMindMap, setShouldMountMindMap] = useState(false)
  const [hostReadyTimedOut, setHostReadyTimedOut] = useState(false)

  const { meta, editorState: sessionEditorState, isLoading, error, pendingConflict, resolveConflict } = useMindMapDocumentSession({
    entityId: palaceId,
    adapter: {
      load: getPalaceEditorApi,
      save: savePalaceEditorApi,
      selectMeta: (response) => response.palace as PalaceMeta,
      selectEditorState: readMindMapEditorState,
    },
    onLocalSnapshot: rememberPalaceEditorDraft,
  })
  const preparedEditor = palaceId != null ? peekPalaceEditor(palaceId) : null
  const palace = (meta as PalaceMeta | null) ?? (preparedEditor?.palace as PalaceMeta | null) ?? null
  const editorState = sessionEditorState ?? (preparedEditor ? readMindMapEditorState(preparedEditor) : null)
  const [currentNodeUid, setCurrentNodeUid] = useState<string | null>(null)
  // 学习引擎：导图记忆着色 + 选中卡片看关系（白皮书 6.5 / D14）
  const [knowledgeColors, setKnowledgeColors] = useState(readKnowledgeColors)
  const [focusRequest, setFocusRequest] = useState<{ uid: string; nonce: number } | null>(null)
  const knowledge = usePalaceKnowledge(palaceId, true)
  const currentPoint = currentNodeUid ? knowledge.pointByNode.get(currentNodeUid) ?? null : null
  const { relatedNodeUids } = knowledge
  const relatedUids = useMemo(() => (currentPoint ? relatedNodeUids(currentPoint.id) : []), [currentPoint, relatedNodeUids])
  const toggleKnowledgeColors = () => {
    setKnowledgeColors((on) => {
      writeKnowledgeColors(!on)
      return !on
    })
  }
  const handlePracticeCurrentNodeUid = useCallback((uid: string | null) => { setCurrentNodeUid(uid) }, [])
  const practice = usePalacePracticeMode({
    palaceId,
    editorState,
    title: palace?.title || '宫殿学习',
    currentNodeUid,
    onCurrentNodeUid: handlePracticeCurrentNodeUid,
    studyRoute: fullPath,
    isActive,
  })
  const displayedEditorState = practice.editorMode === 'recall' ? practice.activeMindMapEditorState : editorState

  useEffect(() => {
    if (!palace || !editorState) {
      setShouldMountMindMap(false)
      return
    }
    let cancelled = false
    const scheduleMount = () => {
      if (!cancelled) { setShouldMountMindMap(true) }
    }
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      const frameId = window.requestAnimationFrame(() => { window.setTimeout(scheduleMount, 0) })
      return () => {
        cancelled = true
        window.cancelAnimationFrame(frameId)
      }
    }
    const timeoutId = window.setTimeout(scheduleMount, 0)
    return () => {
      cancelled = true
      window.clearTimeout(timeoutId)
    }
  }, [editorState, palace])

  // Node progress strip only: the read-only map shows each node's question share and 复习/第一次学 colour.
  const quizNodeBindings = usePalaceQuizNodeBindings({
    palaceId: palace?.id ?? null,
    editorDoc: editorState?.editor_doc ?? {},
    enabled: Boolean(palace?.id),
  })

  if (!palaceId || (!palace && (isLoading || isStudyTextLibraryPending()))) { return <LoadingState text="正在准备宫殿…" /> }

  if (!palace || !editorState) {
    return <div className="flex min-h-[60vh] items-center justify-center text-sm text-destructive">{error || '未找到该宫殿。'}</div>
  }

  const handleImmersiveToolbarToggle = async () => {
    if (mindMapNativeFullscreen) {
      await mindMapFrameRef.current?.exitFullscreen()
      setMindMapFullscreen(true)
      return
    }
    setMindMapFullscreen((current) => !current)
  }

  const handleNativeFullscreenToolbarToggle = async () => {
    if (mindMapNativeFullscreen) {
      await mindMapFrameRef.current?.exitFullscreen()
      return
    }
    if (mindMapFullscreen) { setMindMapFullscreen(false) }
    await mindMapFrameRef.current?.enterFullscreen()
  }

  const handleOpenQuizPage = () => { openQuizLauncher({ palaceId: palace.id, scene: 'practice' }) }

  // One toolbar over the canvas: 做题 up front, the rarely used view modes behind ⋯.
  const pageToolbar = (
    <MindMapPageToolbar
      embedded
      quizAction={{ label: '做题', onClick: handleOpenQuizPage }}
      moreActions={[
        ...(isPwaClient ? [] : [{ label: mindMapFullscreen ? '退出沉浸' : '沉浸查看', active: mindMapFullscreen, onClick: () => { void handleImmersiveToolbarToggle() } }]),
        { label: mindMapNativeFullscreen ? '退出全屏' : '全屏', active: mindMapNativeFullscreen, onClick: () => { void handleNativeFullscreenToolbarToggle() } },
        { label: mindMapUiCleared ? '显示工具' : '清屏', active: mindMapUiCleared, onClick: () => mindMapFrameRef.current?.toggleUiCleared() },
        ...(knowledge.graph?.points.length
          ? [
              { label: '记忆着色', active: knowledgeColors, onClick: toggleKnowledgeColors },
              { label: '知识点关系', active: !sidePanelCollapsed, onClick: () => setSidePanelCollapsed((v) => !v) },
            ]
          : []),
      ]}
    />
  )

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <MindMapDocumentConflictDialog pendingConflict={pendingConflict} resolveConflict={resolveConflict} />
      {!mindMapFullscreen ? (
        <PageHeader
          compact
          collapsible
          title={palace.title}
          actions={<PalaceModeSwitch palaceId={palace.id} mode="view" />}
        />
      ) : null}

      <MindMapSplitLayout
        side="end"
        resizable
        collapsed={sidePanelCollapsed}
        onCollapsedChange={setSidePanelCollapsed}
        hidden={mindMapFullscreen}
        collapseLabel="收起宫殿信息"
        expandLabel="展开宫殿信息"
        sidePanel={(
          <div className="flex flex-col">
            <div className="flex h-11 shrink-0 items-center gap-1 border-b border-border/70 px-2">
              <SplitPanelToggle />
              <span className="pl-1 text-xs font-medium tracking-wide text-muted-foreground">宫殿信息</span>
            </div>
            {knowledge.graph?.points.length ? (
              <section className="flex flex-col gap-2 border-b border-border/70 px-4 py-4">
                <h3 className="text-xs font-medium text-muted-foreground">知识点</h3>
                {currentPoint ? (
                  <PointRelationsPanel
                    graph={knowledge.graph}
                    point={currentPoint}
                    onChanged={() => void knowledge.reload()}
                    onFocusNode={(uid) => {
                      setCurrentNodeUid(uid)
                      setFocusRequest((prev) => ({ uid, nonce: (prev?.nonce ?? 0) + 1 }))
                    }}
                  />
                ) : (
                  <KnowledgeLegend />
                )}
              </section>
            ) : null}
            <section className="flex flex-col gap-2 border-b border-border/70 px-4 py-4">
              <h3 className="text-xs font-medium text-muted-foreground">概要</h3>
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground/90">
                {palace.description || <span className="text-muted-foreground">当前宫殿没有补充描述。</span>}
              </p>
            </section>

            <section className="flex flex-col gap-2 border-b border-border/70 px-4 py-4">
              <h3 className="text-xs font-medium text-muted-foreground">关联章节</h3>
              {palace.chapters.length > 0 ? (
                <ul className="flex flex-col gap-1 text-sm">
                  {palace.chapters.map((chapter) => (
                    <li key={chapter.id} className="rounded-md px-2 py-1.5 -mx-2">
                      <div className="font-medium">{chapter.name}</div>
                      <div className="text-xs text-muted-foreground">{chapter.subject?.name || '未分类学科'}</div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">该宫殿还没有关联章节。</p>
              )}
            </section>

            <section className="flex flex-col gap-2 px-4 py-4">
              <h3 className="text-xs font-medium text-muted-foreground">附件</h3>
              {palace.attachments.length > 0 ? (
                <ul className="flex flex-col gap-0.5 text-sm">
                  {palace.attachments.map((attachment) => (
                    <li key={attachment.id}>
                      <a
                        href={buildAttachmentUrl(attachment.id)}
                        target="_blank"
                        className="-mx-2 flex items-center gap-2 rounded-md px-2 py-1.5 text-foreground/90 transition-colors hover:bg-accent hover:text-foreground"
                      >
                        <FileText className="size-4 shrink-0 text-muted-foreground" />
                        <span className="truncate">{attachment.original_name}</span>
                      </a>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">没有附件。</p>
              )}
            </section>
          </div>
        )}
      >
        <Card
          className={cn(
            'flex min-h-0 flex-1 flex-col rounded-none border-0 bg-transparent shadow-none',
            mindMapFullscreen && 'fixed inset-0 z-[90] min-h-0 bg-card shadow-2xl',
          )}
        >
          <CardContent className={cn('flex min-h-0 flex-1 flex-col p-0', mindMapFullscreen && 'h-full')}>
            <div className="flex h-full min-h-0 flex-col gap-2">
              {hostReadyTimedOut ? (
                <div className="rounded-lg border border-warning/30 bg-warning/10 px-4 py-3 text-sm text-warning">
                  脑图宿主初始化偏慢，已继续等待。若长时间不显示，可先返回列表后重新打开该宫殿。
                </div>
              ) : null}
              {shouldMountMindMap ? (
                <MindMapEditorSurface
                  ref={mindMapFrameRef}
                  key={`readonly-${palace.id}`}
                  viewMemoryScope={`palace:${palace.id}`}
                  editorState={displayedEditorState || editorState}
                  nodeProgressByNodeUid={quizNodeBindings.nodeProgressByNodeUid}
                  masteryByNodeUid={knowledgeColors ? knowledge.masteryByNodeUid : undefined}
                  highlightedNodeUids={relatedUids.length ? relatedUids : undefined}
                  focusRequestNodeUid={focusRequest?.uid ?? null}
                  focusRequestNonce={focusRequest?.nonce}
                  readonly={Boolean(pendingConflict) || practice.editorMode !== 'recall'}
                  presentationStrategy={isPwaClient ? 'viewport-only' : 'native-preferred'}
                  mobileViewPolicy="map"
                  immersiveModeActive={mindMapFullscreen}
                  onEditorStateChange={() => {}}
                  onNodeClick={(nodes) => {
                    setCurrentNodeUid(nodes[0]?.uid ? String(nodes[0].uid) : null)
                    practice.handleInlinePracticeNodeClick(nodes)
                  }}
                  onNodeContextMenu={(nodes) => {
                    setCurrentNodeUid(nodes[0]?.uid ? String(nodes[0].uid) : null)
                    practice.handleInlinePracticeNodeContextMenu(nodes)
                  }}
                  onFullscreenToggle={setMindMapFullscreen}
                  onFullscreenChange={setMindMapNativeFullscreen}
                  onUiClearedChange={setMindMapUiCleared}
                  onReady={() => setHostReadyTimedOut(false)}
                  onReadyTimeout={() => setHostReadyTimedOut(true)}
                  toolbarContent={pageToolbar}
                  className="h-full min-h-0 w-full flex-1"
                />
              ) : (
                <LoadingState
                  text="正在准备脑图视图…"
                  className="h-full min-h-0 w-full flex-1 bg-[var(--memory-anki-mindmap-canvas)] px-4"
                />
              )}
            </div>
          </CardContent>
        </Card>
      </MindMapSplitLayout>
    </div>
  )
}

const KNOWLEDGE_COLORS_KEY = 'memory_anki.palace.knowledge_colors.v1'

function readKnowledgeColors(): boolean {
  try {
    return window.localStorage.getItem(KNOWLEDGE_COLORS_KEY) !== '0'
  } catch {
    return true
  }
}

function writeKnowledgeColors(on: boolean) {
  try {
    window.localStorage.setItem(KNOWLEDGE_COLORS_KEY, on ? '1' : '0')
  } catch {
    // 无痕模式：只在本次有效
  }
}
