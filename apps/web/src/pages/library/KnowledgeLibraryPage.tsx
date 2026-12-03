import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { FolderTree, Plus, Save, Trash2 } from 'lucide-react'
import { toast } from '@/shared/feedback/toast'
import type { MindMapEditorState } from '@/shared/api/contracts'
import type { ImportApplyContext } from '@/shared/api/contracts/imports'
import { PageHeader } from '@/shared/components/layout/PageHeader'
import { MindMapSplitLayout, SplitPanelToggle } from '@/shared/components/layout/MindMapSplitLayout'
import { EmptyState } from '@/shared/components/state-placeholders'
import {
  MindMapEditorSurface,
  MindMapPageToolbar,
  type MindMapEditorSurfaceHandle,
  type MindMapSelection,
} from '@/modules/content/public'
import { Badge } from '@/shared/components/ui/badge'
import { Button } from '@/shared/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/components/ui/card'
import { Input } from '@/shared/components/ui/input'
import { Label } from '@/shared/components/ui/label'
import { useMindMapDocumentSession } from '@/shared/hooks/useMindMapDocumentSession'
import { MindMapDocumentConflictDialog } from '@/shared/components/mindmap-document-conflict'
import { useProgrammaticEditorStateGuard } from '@/shared/hooks/useProgrammaticEditorStateGuard'
import { useMindMapExperience } from '@/modules/content/public'
import { applyProgrammaticEditorState } from '@/shared/lib/applyProgrammaticEditorState'
import { cn } from '@/shared/lib/utils'
import { useMindMapImport } from '@/modules/produce/public'
import {
  createSubjectApi,
  deleteChapterApi,
  DeleteChapterImpactError,
  deleteSubjectApi,
  DeleteSubjectImpactError,
  getChapterApi,
  getSubjectEditorApi,
  getSubjectsApi,
  saveSubjectEditorApi,
  type ChapterDetailResponse,
  type SubjectSummary,
  updateSubjectApi,
} from '@/modules/content/public'
import { readMindMapEditorState, usePalaceMenuActions } from '@/modules/content/public'
import { APP_EVENT_NAMES, onAppEvent } from '@/shared/events/appEvents'
import { detectClientSource } from '@/shared/lib/clientSource'
import { RowContextMenu } from '@/shared/ui/row-context-menu/RowContextMenu'
import { InlineRenameInput } from '@/shared/ui/inline-rename/InlineRenameInput'

type ChapterDetail = ChapterDetailResponse

function formatReviewDate(value: string | null) {
  if (!value) return '日期复习'
  const [, month, day] = value.split('-').map(Number)
  return month && day ? `${month}月${day}日复习` : '日期复习'
}

export default function Knowledge() {
  const isPwaClient = detectClientSource() === 'pwa'
  const [searchParams, setSearchParams] = useSearchParams()
  const mindMapFrameRef = useRef<MindMapEditorSurfaceHandle | null>(null)
  const [subjects, setSubjects] = useState<SubjectSummary[]>([])
  const [selectedSubjectId, setSelectedSubjectId] = useState<number | null>(() => {
    const raw = searchParams.get('subjectId')
    if (!raw) return null
    const parsed = Number(raw)
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null
  })
  const [subjectName, setSubjectName] = useState('')
  const [subjectColor, setSubjectColor] = useState('#2f6b63')
  const [newSubjectName, setNewSubjectName] = useState('')
  /** Right-click 「重命名」 turns the sidebar row into an input (Obsidian style). */
  const [renamingSubjectId, setRenamingSubjectId] = useState<number | null>(null)
  const [selectedNodes, setSelectedNodes] = useState<MindMapSelection[]>([])
  const [chapterDetail, setChapterDetail] = useState<ChapterDetail | null>(null)
  const [mindMapFullscreen, setMindMapFullscreen] = useState(false)
  const [mindMapNativeFullscreen, setMindMapNativeFullscreen] = useState(false)
  const [mindMapUiCleared, setMindMapUiCleared] = useState(false)
  // Phones open on the canvas: the subject drawer covers most of a phone screen,
  // and the rail toggle is one tap away when the learner wants to switch books.
  const [sidePanelCollapsed, setSidePanelCollapsed] = useState(() => (
    typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches
  ))

  const selectedNodeUid =
    selectedNodes?.[0]?.uid ||
    (selectedNodes?.[0]?.rawData?.uid as string | undefined) ||
    (selectedNodes?.[0]?.rawData?.data as Record<string, unknown> | undefined)?.uid as string | undefined

  const selectedNode = selectedNodes[0] ?? null
  const selectedChapterId = selectedNode?.memoryAnkiNodeType === 'chapter' ? selectedNode.memoryAnkiId : null

  const {
    meta,
    setMeta,
    editorState,
    setEditorState,
    replaceEditorState,
    adoptExternalState,
    isLoading,
    isSaving,
    error,
    reload,
    flushSave,
    pendingConflict,
    resolveConflict,
  } = useMindMapDocumentSession({
    entityId: selectedSubjectId,
    adapter: {
      load: getSubjectEditorApi,
      save: saveSubjectEditorApi,
      selectMeta: (response) => response.subject,
      selectEditorState: readMindMapEditorState,
    },
  })
  const programmaticGuard = useProgrammaticEditorStateGuard()
  const importEntityKey = useMemo(
    () => (selectedSubjectId ? `subject_${selectedSubjectId}` : null),
    [selectedSubjectId],
  )
  const selectedSubjectMeta =
    (meta as SubjectSummary | null)?.id === selectedSubjectId ? (meta as SubjectSummary | null) : null
  const activeSubject = selectedSubjectMeta ?? subjects.find((item) => item.id === selectedSubjectId) ?? null
  const isSubjectEditorReady = Boolean(
    selectedSubjectId &&
      selectedSubjectMeta?.id === selectedSubjectId &&
      editorState &&
      !isLoading,
  )
  const applyImportedSubjectEditorState = useCallback(
    async (nextState: MindMapEditorState, context?: ImportApplyContext) => {
      if (pendingConflict) throw new Error('请先解决文档版本冲突，再导入内容。')
      if (!selectedSubjectId) {
        throw new Error('当前还没有选中学科，暂时无法应用导入结果。')
      }
      await applyProgrammaticEditorState({
        previousState: editorState,
        nextState,
        context,
        flushPendingSaves: flushSave,
        beginProtectedWrite: (protectedState) => {
          programmaticGuard.beginGuard(protectedState, 2500)
        },
        releaseProtectedWrite: programmaticGuard.releaseGuard,
        optimisticApply: replaceEditorState,
        rollback: replaceEditorState,
        adoptSavedState: (savedState) => {
          adoptExternalState(savedState, { protectFromStaleLoads: true, releaseAfterMs: 4000 })
        },
        save: () => saveSubjectEditorApi(selectedSubjectId, nextState),
        selectSavedEditorState: (response) => ({
          editor_doc: response.editor_doc,
          editor_config: response.editor_config,
          editor_local_config: response.editor_local_config,
          lang: response.lang,
          editor_fingerprint: response.editor_fingerprint,
        }),
        afterSave: (response) => {
          setMeta(response.subject)
        },
        reload,
      })
    },
    [adoptExternalState, editorState, flushSave, pendingConflict, programmaticGuard, reload, replaceEditorState, selectedSubjectId, setMeta],
  )
  const mindMapImport = useMindMapImport({
    entityKey: importEntityKey,
    editorState,
    setEditorState,
    applyEditorState: applyImportedSubjectEditorState,
    selectedNodeUid,
  })
  const mindMapExperience = useMindMapExperience({
    entityType: 'subject',
    entityId: selectedSubjectId,
    editorState,
    defaultTask: 'build',
  })

  const subjectIdFromQuery = useMemo(() => {
    const raw = searchParams.get('subjectId')
    if (!raw) return null
    const parsed = Number(raw)
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null
  }, [searchParams])

  useEffect(() => {
    void getSubjectsApi().then((items) => {
      setSubjects(items)
      setSelectedSubjectId((current) => {
        if (subjectIdFromQuery != null && items.some((item) => item.id === subjectIdFromQuery)) {
          return subjectIdFromQuery
        }
        if (current != null && items.some((item) => item.id === current)) return current
        return items[0]?.id ?? null
      })
    })
    // Only hydrate the subject list once on mount; selection follows subjectIdFromQuery separately.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional one-shot load
  }, [])

  useEffect(() => {
    if (subjectIdFromQuery == null) return
    setSelectedSubjectId((current) => (current === subjectIdFromQuery ? current : subjectIdFromQuery))
  }, [subjectIdFromQuery])

  useEffect(() => {
    if (selectedSubjectId == null) return
    if (searchParams.get('subjectId') === String(selectedSubjectId)) return
    const next = new URLSearchParams(searchParams)
    next.set('subjectId', String(selectedSubjectId))
    setSearchParams(next, { replace: true })
  }, [searchParams, selectedSubjectId, setSearchParams])

  useEffect(() => {
    if (!activeSubject) return
    setSubjectName(activeSubject.name)
    setSubjectColor(activeSubject.color || '#2f6b63')
  }, [activeSubject])

  useEffect(() => {
    if (!selectedChapterId) {
      setChapterDetail(null)
      return
    }
    void getChapterApi(selectedChapterId).then(setChapterDetail)
  }, [selectedChapterId])

  useEffect(() => {
    if (!selectedChapterId) return
    return onAppEvent(APP_EVENT_NAMES.reviewStateChanged, () => {
      void getChapterApi(selectedChapterId).then(setChapterDetail)
    })
  }, [selectedChapterId])

  const selectedPalaces = useMemo(() => chapterDetail?.palaces ?? [], [chapterDetail])

  const refreshSubjects = async (nextSelectedId?: number | null) => {
    const items = await getSubjectsApi()
    setSubjects(items)
    if (typeof nextSelectedId === 'number' || nextSelectedId === null) {
      setSelectedSubjectId(nextSelectedId)
      return
    }
    if (selectedSubjectId && items.some((item) => item.id === selectedSubjectId)) return
    setSelectedSubjectId(items[0]?.id ?? null)
  }

  const rowMenus = usePalaceMenuActions({
    onChanged: () => refreshSubjects(),
  })

  const handleCreateSubject = async () => {
    const name = newSubjectName.trim()
    if (!name) return
    const subject = await createSubjectApi({ name, color: '#2f6b63' })
    setNewSubjectName('')
    await refreshSubjects(subject.id)
  }

  const handleSaveSubject = async () => {
    if (!activeSubject) return
    const nextName = subjectName.trim()
    if (!nextName) return
    await updateSubjectApi(activeSubject.id, { name: nextName, color: subjectColor })
    await refreshSubjects(activeSubject.id)
    await reload()
  }

  const handleDeleteSubject = async () => {
    if (!activeSubject) return
    try {
      await deleteSubjectApi(activeSubject.id)
      setSelectedNodes([])
      setChapterDetail(null)
      await refreshSubjects(null)
    } catch (error) {
      if (error instanceof DeleteSubjectImpactError) {
        toast.warning(`该学科仍包含 ${error.impact.chapter_count} 个章节并归属 ${error.impact.palace_count} 个宫殿，请先调整宫殿归属并清理章节。`)
        return
      }
      throw error
    }
  }

  const handleDeleteChapter = async () => {
    if (!selectedChapterId || !chapterDetail) return
    try {
      await deleteChapterApi(selectedChapterId)
      toast.success('章节已删除')
      setSelectedNodes([])
      setChapterDetail(null)
      await reload()
    } catch (error) {
      if (error instanceof DeleteChapterImpactError) {
        const impact = error.impact
        const confirmed = window.confirm(
          `该章节及其子章节共 ${impact.chapter_count} 个，关联了 ${impact.linked_palace_count} 个宫殿、${impact.question_count} 道题目。删除后题目将一并删除且不可恢复，确定删除吗？`,
        )
        if (!confirmed) return
        try {
          await deleteChapterApi(selectedChapterId, { force: true })
          toast.success('章节已删除')
          setSelectedNodes([])
          setChapterDetail(null)
          await reload()
        } catch (forceError) {
          toast.error(forceError instanceof Error ? forceError.message : '删除章节失败')
        }
        return
      }
      toast.error(error instanceof Error ? error.message : '删除章节失败')
    }
  }

  const renderStatus = () => {
    if (error) return <Badge variant="destructive">保存异常</Badge>
    if (selectedSubjectId && !isSubjectEditorReady) return <Badge variant="secondary">加载中</Badge>
    if (!editorState) return <Badge variant="secondary">加载中</Badge>
    if (isSaving) return <Badge variant="secondary">自动保存中</Badge>
    // "已接入 mind-map 宿主模式" was implementation jargon, not a status a
    // learner can act on. The editor has nothing to report = everything saved.
    return <Badge variant="secondary">已保存</Badge>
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
    if (mindMapFullscreen) {
      setMindMapFullscreen(false)
    }
    await mindMapFrameRef.current?.enterFullscreen()
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <MindMapDocumentConflictDialog pendingConflict={pendingConflict} resolveConflict={resolveConflict} />
      {!mindMapFullscreen ? (
        <PageHeader
          compact
          collapsible
          title="知识树编辑器"
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Button asChild size="sm" variant="outline">
                <Link to="/palaces">返回学科书架</Link>
              </Button>
              {renderStatus()}
            </div>
          }
        />
      ) : null}

      <MindMapSplitLayout
        resizable
        collapsed={sidePanelCollapsed}
        onCollapsedChange={setSidePanelCollapsed}
        hidden={mindMapFullscreen}
        collapseLabel="收起学科栏"
        expandLabel="展开学科栏"
        sidePanel={(
        <div className="flex min-h-0 flex-col">
          <div className="flex h-11 shrink-0 items-center gap-1 border-b border-border/70 px-3">
            <FolderTree className="size-4 text-muted-foreground" />
            <span className="mr-auto pl-1 text-xs font-medium tracking-wide text-muted-foreground">学科</span>
            <SplitPanelToggle />
          </div>
          <div className="flex flex-col">
            <div className="ma-stagger flex flex-col gap-0.5 p-2">
              {subjects.map((subject) => {
                const selected = selectedSubjectId === subject.id
                const select = () => {
                  setSelectedSubjectId(subject.id)
                  setSelectedNodes([])
                  setChapterDetail(null)
                }
                if (renamingSubjectId === subject.id) {
                  return (
                    <div
                      key={subject.id}
                      className="flex w-full items-center gap-2.5 rounded-md bg-accent px-2.5 py-1.5 text-sm"
                    >
                      <span className="size-2.5 shrink-0 rounded-[2px]" style={{ backgroundColor: subject.color || '#2f6b63' }} />
                      <InlineRenameInput
                        defaultValue={subject.name}
                        ariaLabel={`重命名 ${subject.name}`}
                        onCommit={(next) => {
                          setRenamingSubjectId(null)
                          void rowMenus.renameSubjectTo(subject.id, next)
                        }}
                        onCancel={() => setRenamingSubjectId(null)}
                      />
                    </div>
                  )
                }
                return (
                  <RowContextMenu
                    key={subject.id}
                    items={rowMenus.subjectMenu(
                      { id: subject.id, name: subject.name },
                      { rename: { onSelect: () => setRenamingSubjectId(subject.id) } },
                    )}
                  >
                    <button
                      type="button"
                      onClick={select}
                      aria-current={selected ? 'true' : undefined}
                      className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-sm transition-colors data-[state=open]:bg-accent ${
                        selected
                          ? 'bg-primary-soft font-medium text-primary-strong'
                          : 'text-muted-foreground hover:bg-accent hover:text-foreground'
                      }`}
                    >
                      <span className="size-2.5 shrink-0 rounded-[2px]" style={{ backgroundColor: subject.color || '#2f6b63' }} />
                      <span className="truncate">{subject.name}</span>
                    </button>
                  </RowContextMenu>
                )
              })}
            </div>

            <div className="flex flex-col gap-2 border-t border-border/70 px-4 py-4">
              <Label htmlFor="new-subject">新增学科</Label>
              <Input
                id="new-subject"
                value={newSubjectName}
                onChange={(event) => setNewSubjectName(event.target.value)}
                placeholder="例如：英语语法"
              />
              <Button type="button" className="w-full" onClick={handleCreateSubject}>
                <Plus className="mr-2 size-4" />
                创建学科
              </Button>
            </div>

            <div className="flex flex-col gap-3 border-t border-border/70 px-4 py-4">
              <div className="text-xs font-medium text-muted-foreground">当前学科</div>
              <div className="space-y-2">
                <Label htmlFor="subject-name">名称</Label>
                <Input
                  id="subject-name"
                  value={subjectName}
                  onChange={(event) => setSubjectName(event.target.value)}
                  disabled={!activeSubject}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="subject-color">颜色</Label>
                <Input
                  id="subject-color"
                  type="color"
                  value={subjectColor}
                  onChange={(event) => setSubjectColor(event.target.value)}
                  disabled={!activeSubject}
                />
              </div>
              <div className="flex gap-2">
                <Button type="button" className="flex-1" onClick={handleSaveSubject} disabled={!activeSubject}>
                  <Save className="mr-2 size-4" />
                  保存学科信息
                </Button>
                <Button type="button" variant="outline" onClick={handleDeleteSubject} disabled={!activeSubject}>
                  <Trash2 className="mr-2 size-4" />
                  删除
                </Button>
              </div>
            </div>

            <div className="flex flex-col gap-4 border-t border-border/70 px-4 py-4">
              <div className="text-xs font-medium text-muted-foreground">当前章节</div>
              {chapterDetail ? (
                <>
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold">{chapterDetail.chapter.name}</div>
                        {chapterDetail.chapter.breadcrumbs.length > 0 ? (
                          <div className="mt-1 text-xs text-muted-foreground">
                            {chapterDetail.chapter.breadcrumbs.map((item) => item.name).join(' / ')}
                          </div>
                        ) : null}
                      </div>
                      <Button type="button" size="sm" variant="outline" onClick={handleDeleteChapter}>
                        <Trash2 className="mr-2 size-4" />
                        删除章节
                      </Button>
                    </div>
                  </div>
                  <div className="whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">
                    {chapterDetail.chapter.notes || '该章节暂时没有备注。'}
                  </div>
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-3">
                      <div className="text-sm font-semibold">关联宫殿</div>
                      <div className="flex items-center gap-2">
                        {selectedChapterId ? (
                          <Link to="/freestyle">
                            <Button size="sm" variant="outline">开始思维导图复习</Button>
                          </Link>
                        ) : null}
                      </div>
                    </div>
                    {selectedPalaces.length > 0 ? (
                      <div className="ma-stagger space-y-2">
                        {selectedPalaces.map((palace) => (
                          <RowContextMenu
                            key={palace.id}
                            items={rowMenus.palaceMenu(palace, { isFavorite: palace.is_favorite })}
                          >
                          <Link
                            to={`/palaces/${palace.id}`}
                            className="-mx-2 flex items-center justify-between gap-2 rounded-md px-2 py-2 text-sm transition-colors hover:bg-accent data-[state=open]:bg-accent [content-visibility:auto] [contain-intrinsic-size:auto_40px]"
                          >
                            <span>{palace.title}</span>
                            <span className="flex flex-wrap items-center justify-end gap-2">
                              <Badge
                                variant={palace.review_status === 'due' ? 'default' : 'outline'}
                              >
                                {palace.review_status === 'marking_required'
                                  ? '开始标记'
                                  : palace.review_status === 'due'
                                    ? '立即复习'
                                    : formatReviewDate(palace.next_review_date)}
                              </Badge>
                              {palace.review_unit_count > 0 ? (
                                <span className="text-xs text-muted-foreground">
                                  {palace.due_review_unit_count}/{palace.review_unit_count} 单元到期
                                </span>
                              ) : null}
                              <span className="text-xs text-muted-foreground">查看宫殿</span>
                            </span>
                          </Link>
                          </RowContextMenu>
                        ))}
                      </div>
                    ) : (
                      <EmptyState
                        variant="link"
                        title="当前章节还没有关联任何宫殿"
                      />
                    )}
                  </div>
                </>
              ) : (
                <p className="text-sm text-muted-foreground">选中一个章节节点后，这里会显示章节信息。</p>
              )}
            </div>
          </div>
        </div>
        )}
      >
        {/* The canvas is the page: no card frame around it, just a title strip. */}
        <Card
          className={cn(
            'flex min-h-0 flex-1 flex-col rounded-none border-0 bg-transparent shadow-none',
            mindMapFullscreen && 'fixed inset-0 z-[90] min-h-0 bg-card shadow-2xl',
          )}
        >
          <CardHeader className="flex h-11 shrink-0 flex-row items-center justify-between gap-3 space-y-0 px-4 py-0">
            <CardTitle className="truncate text-sm">{activeSubject?.name ?? '选择一个学科'}</CardTitle>
            {selectedChapterId ? <Badge variant="secondary">章节 #{selectedChapterId}</Badge> : null}
          </CardHeader>
          <CardContent className={cn('flex min-h-0 flex-1 flex-col p-0', mindMapFullscreen && 'h-full')}>
            {isSubjectEditorReady && editorState ? (
              <div className="flex h-full min-h-0 flex-col gap-2">
                <MindMapPageToolbar
                  taskControl={{ value: mindMapExperience.task, onChange: mindMapExperience.setTask }}
                  searchControl={{
                    value: mindMapExperience.searchQuery,
                    onChange: mindMapExperience.setSearchQuery,
                    resultCount: mindMapExperience.searchResults.length,
                  }}
                  focusAction={mindMapExperience.selectedResult ? {
                    label: '定位结果',
                    onClick: () => mindMapFrameRef.current?.focusNode(mindMapExperience.selectedResult?.nodeUid ?? null),
                  } : null}
                  fitAction={{ label: '适应视图', onClick: () => mindMapFrameRef.current?.fitView() }}
                  moreActions={[
                    { label: `结构检查（${mindMapExperience.structureIssues.length}）`, onClick: () => {
                      const issue = mindMapExperience.structureIssues[0]
                      if (!issue) return toast.success('未发现结构问题')
                      mindMapFrameRef.current?.focusNode(issue.nodeUid)
                      toast.warning(issue.message)
                    } },
                    ...(!isPwaClient ? [{ label: mindMapFullscreen ? '退出沉浸模式' : '沉浸模式', onClick: () => { void handleImmersiveToolbarToggle() }, separatorBefore: true }] : []),
                    { label: isPwaClient ? mindMapNativeFullscreen ? '退出全屏' : '全屏' : mindMapNativeFullscreen ? '退出原生全屏' : '原生全屏', onClick: () => { void handleNativeFullscreenToolbarToggle() }, separatorBefore: isPwaClient },
                    { label: mindMapUiCleared ? '恢复界面' : '清屏', onClick: () => mindMapFrameRef.current?.toggleUiCleared() },
                  ]}
                />
                {mindMapExperience.searchQuery && mindMapExperience.searchResults.length ? (
                  <div className="flex gap-2 overflow-x-auto rounded-xl border bg-muted/20 p-2">
                    {mindMapExperience.searchResults.slice(0, 12).map((result) => (
                      <button key={result.nodeUid} type="button" className="shrink-0 rounded-lg border bg-background px-3 py-2 text-left text-xs hover:border-primary" onClick={() => {
                        mindMapExperience.selectSearchResult(result.nodeUid)
                        mindMapFrameRef.current?.focusNode(result.nodeUid)
                      }}>
                        <div className="font-medium">{result.text || '未命名知识点'}</div>
                        <div className="mt-1 max-w-64 truncate text-muted-foreground">{result.path.join(' › ')}</div>
                      </button>
                    ))}
                  </div>
                ) : null}
                <MindMapEditorSurface
                  ref={mindMapFrameRef}
                  key={`subject-frame:${selectedSubjectId}:${mindMapImport.importAppliedSyncVersion}`}
                  editorState={editorState}
                  sceneChrome={mindMapExperience.task === 'learn' ? 'default' : 'edit'}
                  presentationStrategy={isPwaClient ? 'viewport-only' : 'native-preferred'}
                  mobileViewPolicy="map"
                  readonly={Boolean(pendingConflict) || mindMapExperience.task === 'learn'}
                  highlightedNodeUids={mindMapExperience.highlightedNodeUids}
                  immersiveModeActive={mindMapFullscreen}
                  viewMemoryScope={
                    selectedSubjectId ? `knowledge-subject:${selectedSubjectId}` : null
                  }
                  syncOnPropChange
                  syncIntent="soft"
                  externalSyncKey={mindMapImport.importExternalSyncKey}
                  forceSyncKey={`subject:${selectedSubjectId}:${mindMapImport.importAppliedSyncVersion}`}
                  forceSyncIntent="replace"
                  initialViewPolicy="reset"
                  onEditorStateChange={(nextState: MindMapEditorState) => {
                    if (programmaticGuard.shouldBlockIncomingState(nextState)) return
                    setEditorState(nextState)
                  }}
                  onNodeActive={setSelectedNodes}
                  onFullscreenToggle={setMindMapFullscreen}
                  onFullscreenChange={setMindMapNativeFullscreen}
                  onUiClearedChange={setMindMapUiCleared}
                  className="h-full min-h-0 w-full flex-1"
                />
              </div>
            ) : (
              <div className="flex min-h-0 flex-1 items-center justify-center rounded-lg border border-dashed border-border/80 bg-background/60 text-sm text-muted-foreground">
                {selectedSubjectId ? '正在加载当前学科的脑图…' : '先创建或选择一个学科，宿主编辑器才会加载。'}
              </div>
            )}
          </CardContent>
        </Card>
      </MindMapSplitLayout>
      {rowMenus.moveDialog}
    </div>
  )
}
