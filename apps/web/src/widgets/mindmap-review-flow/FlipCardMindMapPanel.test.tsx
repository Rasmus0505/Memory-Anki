import * as React from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { FlipCardMindMapPanel } from './FlipCardMindMapPanel'
import type { MindMapEditorState } from '@/shared/api/contracts'

const mindMapFrameMock = vi.fn()

vi.mock('@/modules/content/ui/mindmap-editor', () => ({
  MindMapEditorSurface: React.forwardRef((props: Record<string, unknown>, ref) => {
    React.useImperativeHandle(ref, () => ({
      setUiCleared: vi.fn((next: boolean) => {
        (props.onUiClearedChange as ((active: boolean) => void) | undefined)?.(next)
      }),
      toggleUiCleared: vi.fn(() => {
        (props.onUiClearedChange as ((active: boolean) => void) | undefined)?.(true)
      }),
      focusNode: vi.fn(),
      fitView: vi.fn(),
      enterFullscreen: vi.fn(async () => {
        (props.onFullscreenChange as ((active: boolean) => void) | undefined)?.(true)
      }),
      exitFullscreen: vi.fn(async () => {
        (props.onFullscreenChange as ((active: boolean) => void) | undefined)?.(false)
      }),
      enterNativeFullscreen: vi.fn(async () => {
        (props.onFullscreenChange as ((active: boolean) => void) | undefined)?.(true)
      }),
      exitNativeFullscreen: vi.fn(async () => {
        (props.onFullscreenChange as ((active: boolean) => void) | undefined)?.(false)
      }),
    }))
    mindMapFrameMock(props)
    const fullscreen = Boolean(props.immersiveModeActive)
    return (
      <div data-testid="mind-map-frame" className="relative">
        <div>{`frame-${props.readonly ? 'readonly' : 'editable'}-${fullscreen ? 'immersive' : 'plain'}`}</div>
        {props.toolbarContent as React.ReactNode}
        {props.frameOverlay as React.ReactNode}
        <button type="button" onClick={() => (props.onFullscreenToggle as ((active?: boolean) => void) | undefined)?.()}>
          宿主半屏切换
        </button>
        <button type="button" onClick={() => (props.onFullscreenChange as ((active: boolean) => void) | undefined)?.(false)}>
          退出原生全屏
        </button>
      </div>
    )
  }),
  MindMapPageToolbar: ({
    ratingAction, modeToggle, textAction, quizAction, miniPalaceAction,
    immersiveAction, nativeFullscreenAction, clearUiAction, moreActions = [],
  }: Record<string, any>) => (
    <div data-testid="mind-map-toolbar">
      {[ratingAction, modeToggle, textAction, quizAction, miniPalaceAction, ...moreActions, immersiveAction, nativeFullscreenAction, clearUiAction]
        .filter(Boolean)
        .map((action: { label: string; onClick: () => void; active?: boolean }) => (
          <button key={action.label} type="button" aria-pressed={action.active != null ? Boolean(action.active) : undefined} onClick={action.onClick}>
            {action.label}
          </button>
        ))}
    </div>
  ),
}))

const editorState: MindMapEditorState = {
  editor_doc: {
    root: {
      data: { text: 'Root', uid: 'root' },
      children: [{ data: { text: 'Child', uid: 'child' }, children: [{ data: { text: 'Grandchild', uid: 'grandchild' }, children: [] }] }],
    },
  },
  editor_config: {},
  editor_local_config: {},
  lang: 'zh',
}

const getLatestMindMapEditorSurfaceProps = () => mindMapFrameMock.mock.calls.at(-1)?.[0] as Record<string, any> | undefined

function renderInRouter(node: React.ReactNode) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={queryClient}><MemoryRouter>{node}</MemoryRouter></QueryClientProvider>)
}

function setupMindMapReviewFlowTest() {
  mindMapFrameMock.mockClear()
  window.localStorage.clear()
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation(() => ({
      matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(),
    })),
  })
}

const baseProps = {
  fullscreen: false,
  visibleEditorState: editorState,
  onToggleFullscreen: vi.fn(),
  onNodeClick: vi.fn(),
  onNodeContextMenu: vi.fn(),
}

describe('FlipCardMindMapPanel', () => {
  beforeEach(() => {
    setupMindMapReviewFlowTest()
  })

  it('owns the flip-card viewport without node-rating chrome', () => {
    renderInRouter(
      <FlipCardMindMapPanel
        {...baseProps}
        viewMemoryScope="palace-edit:101"
        visibleEditorSyncKey="practice-visible-state"
      />,
    )

    expect(getLatestMindMapEditorSurfaceProps()).toMatchObject({
      readonly: true,
      practiceModeActive: true,
      sceneChrome: 'practice',
      sceneTransitionKey: 'practice:review:practice',
      viewMemoryScope: 'palace-edit:101',
      syncIntent: 'soft',
      preserveViewOnSync: true,
      syncReason: 'review_flip',
      externalSyncKey: 'practice-visible-state',
      forceSyncIntent: 'soft',
      initialViewPolicy: 'preserve',
      mobileViewPolicy: 'auto',
      nodeClickViewportPolicy: 'preserve',
    })
    expect(screen.queryByRole('button', { name: '评分' })).toBeNull()
    expect(screen.queryByRole('button', { name: '宫殿进度校准' })).toBeNull()
  })

  it('forwards an explicit guided policy when a host opts into one-finger yield', () => {
    renderInRouter(
      <FlipCardMindMapPanel
        {...baseProps}
        mobileViewPolicy="guided"
      />,
    )

    expect(getLatestMindMapEditorSurfaceProps()).toMatchObject({
      mobileViewPolicy: 'guided',
    })
  })

  it('forwards host-owned manual zoom without assigning persistence semantics', () => {
    const onUserZoomChange = vi.fn()
    renderInRouter(
      <FlipCardMindMapPanel
        {...baseProps}
        preferredZoom={0.72}
        onUserZoomChange={onUserZoomChange}
      />,
    )

    const surfaceProps = getLatestMindMapEditorSurfaceProps()
    expect(surfaceProps).toMatchObject({
      preferredZoom: 0.72,
      onUserZoomChange,
    })
    surfaceProps?.onUserZoomChange?.(0.84)
    expect(onUserZoomChange).toHaveBeenCalledWith(0.84)
  })

  it('hides the mobile guided rail in compact freestyle (tap nodes to reveal)', () => {
    renderInRouter(
      <FlipCardMindMapPanel
        {...baseProps}
        chromeDensity="compact"
        sessionKind="review"
      />,
    )

    expect(screen.queryByRole('button', { name: '揭示' })).toBeNull()
    expect(screen.queryByRole('button', { name: '更多导图操作' })).toBeNull()
    expect(screen.queryByRole('button', { name: '上级' })).toBeNull()
    expect(screen.queryByRole('button', { name: '下一个' })).toBeNull()
    expect(screen.queryByRole('button', { name: '全局' })).toBeNull()
  })

  it('shows full guided rail in default (non-compact) freestyle', () => {
    renderInRouter(
      <FlipCardMindMapPanel
        {...baseProps}
        chromeDensity="default"
        sessionKind="review"
      />,
    )

    expect(screen.getByRole('button', { name: '揭示' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '上级' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '下一个' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '全局' })).toBeTruthy()
  })

  it('keeps view preservation when switching into edit mode', () => {
    renderInRouter(
      <FlipCardMindMapPanel
        {...baseProps}
        displayMode="edit"
        editableEditorState={editorState}
      />,
    )

    expect(getLatestMindMapEditorSurfaceProps()).toMatchObject({
      readonly: false,
      practiceModeActive: false,
      sceneChrome: 'edit',
      sceneTransitionKey: 'edit:edit:practice',
      preserveViewOnSync: true,
      initialViewPolicy: 'preserve',
      forceSyncIntent: 'soft',
    })
  })

  it('locks the editor while the host resolves a persistence conflict without changing the view', () => {
    renderInRouter(<FlipCardMindMapPanel {...baseProps} displayMode="edit" editorReadonly editableEditorState={editorState} />)
    expect(getLatestMindMapEditorSurfaceProps()).toMatchObject({ readonly: true, sceneChrome: 'edit', preserveViewOnSync: true })
  })

  it('forwards scoped branch edit without collapsing the unit tree', () => {
    renderInRouter(
      <FlipCardMindMapPanel
        {...baseProps}
        displayMode="edit"
        editableEditorState={editorState}
        scopeBranchUid="unit-card"
        forceExpanded
        initialViewPolicy="preserve"
        sceneTransitionFallbackNodeId="unit-card"
      />,
    )

    expect(getLatestMindMapEditorSurfaceProps()).toMatchObject({
      readonly: false,
      practiceModeActive: false,
      forceExpanded: true,
      scopeBranchUid: 'unit-card',
      initialViewPolicy: 'preserve',
      sceneTransitionFallbackNodeId: 'unit-card',
    })
  })

  it('forwards pane mode gestures and suppresses them in text mode', () => {
    const onPaneDoubleClick = vi.fn()
    const onPaneLongPress = vi.fn()
    renderInRouter(
      <FlipCardMindMapPanel
        {...baseProps}
        onPaneDoubleClick={onPaneDoubleClick}
        onPaneLongPress={onPaneLongPress}
      />,
    )

    expect(getLatestMindMapEditorSurfaceProps()).toMatchObject({
      onPaneDoubleClick,
      onPaneLongPress,
    })

    fireEvent.click(screen.getByRole('button', { name: '文字模式' }))
    expect(getLatestMindMapEditorSurfaceProps()?.onPaneDoubleClick).toBeUndefined()
    expect(getLatestMindMapEditorSurfaceProps()?.onPaneLongPress).toBeUndefined()
  })

  it('maps formal unit display onto review scene chrome', () => {
    renderInRouter(<FlipCardMindMapPanel {...baseProps} sessionKind="review" />)

    expect(getLatestMindMapEditorSurfaceProps()?.sceneChrome).toBe('review')
  })

  it('dims nodes outside the current permanent-mark unit while preserving its ancestor path', () => {
    const state = {
      ...editorState,
      editor_doc: {
        root: {
          data: { text: 'Root', uid: 'root' },
          children: [
            {
              data: { text: 'Unit parent', uid: 'parent' },
              children: [{ data: { text: 'Unit card', uid: 'unit-card' }, children: [] }],
            },
            { data: { text: 'Other branch', uid: 'other' }, children: [] },
          ],
        },
      },
    } as MindMapEditorState

    renderInRouter(
      <FlipCardMindMapPanel
        {...baseProps}
        visibleEditorState={state}
        activeUnitNodeUids={['unit-card']}
      />,
    )

    expect(getLatestMindMapEditorSurfaceProps()?.mutedNodeUids).toEqual(['other'])
    expect(getLatestMindMapEditorSurfaceProps()?.outlinedNodeUids).toEqual([
      'root',
      'parent',
      'unit-card',
    ])
  })

  it('ignores empty and stale unit membership without muting or outlining the map', () => {
    const state = {
      ...editorState,
      editor_doc: {
        root: {
          data: { text: 'Root', uid: 'root' },
          children: [
            { data: { text: 'Parent', uid: 'parent' }, children: [] },
            { data: { text: 'Other', uid: 'other' }, children: [] },
          ],
        },
      },
    } as MindMapEditorState

    renderInRouter(
      <FlipCardMindMapPanel
        {...baseProps}
        visibleEditorState={state}
        activeUnitNodeUids={['stale-unit']}
      />,
    )

    expect(getLatestMindMapEditorSurfaceProps()?.mutedNodeUids).toEqual([])
    expect(getLatestMindMapEditorSurfaceProps()?.outlinedNodeUids).toEqual([])
  })

  it('keeps a hidden active card ancestor outlined before the card is revealed', () => {
    const fullState = {
      ...editorState,
      editor_doc: {
        root: {
          data: { text: 'Root', uid: 'root' },
          children: [
            {
              data: { text: 'Unit parent', uid: 'parent' },
              children: [{ data: { text: 'Unit card', uid: 'unit-card' }, children: [] }],
            },
            { data: { text: 'Other branch', uid: 'other' }, children: [] },
          ],
        },
      },
    } as MindMapEditorState
    const visibleState = {
      ...fullState,
      editor_doc: {
        root: {
          data: { text: 'Root', uid: 'root' },
          children: [
            { data: { text: 'Unit parent', uid: 'parent' }, children: [] },
            { data: { text: 'Other branch', uid: 'other' }, children: [] },
          ],
        },
      },
    } as MindMapEditorState

    renderInRouter(
      <FlipCardMindMapPanel
        {...baseProps}
        visibleEditorState={visibleState}
        unitScopeEditorState={fullState}
        activeUnitNodeUids={['unit-card']}
      />,
    )

    expect(getLatestMindMapEditorSurfaceProps()?.mutedNodeUids).toEqual(['other'])
    expect(getLatestMindMapEditorSurfaceProps()?.outlinedNodeUids).toEqual([
      'root',
      'parent',
    ])
  })

  it('switches the visible cards to text selection mode without flipping cards', () => {
    const visibleState = {
      ...editorState,
      editor_doc: {
        root: {
          data: { text: 'Visible root', uid: 'visible-root' },
          children: [{ data: { text: 'Visible card', uid: 'visible-card' }, children: [] }],
        },
      },
    } as MindMapEditorState

    renderInRouter(
      <FlipCardMindMapPanel
        {...baseProps}
        visibleEditorState={visibleState}
        unitScopeEditorState={editorState}
      />,
    )

    expect(getLatestMindMapEditorSurfaceProps()?.textSelectionModeActive).toBe(false)
    expect(getLatestMindMapEditorSurfaceProps()?.editorState).toBe(visibleState)
    fireEvent.click(screen.getByRole('button', { name: '文字模式' }))

    expect(getLatestMindMapEditorSurfaceProps()?.textSelectionModeActive).toBe(true)
    expect(getLatestMindMapEditorSurfaceProps()?.editorState).toBe(visibleState)

    fireEvent.click(screen.getByRole('button', { name: '文字模式' }))
    expect(getLatestMindMapEditorSurfaceProps()?.textSelectionModeActive).toBe(false)
  })
})
