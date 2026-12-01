import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { MindMapEditorState } from '@/shared/api/contracts'
import { MindMapEditorSurface } from '../MindMapEditorSurface'

function buildEditorState(): MindMapEditorState {
  return {
    lang: 'zh',
    editor_config: {},
    editor_local_config: {},
    editor_doc: {
      schemaVersion: 1,
      root: {
        data: { uid: 'root', text: '教育学原理 · 课程论' },
        children: [
          {
            data: { uid: 'sec-1', text: '课程的主要类型' },
            children: [
              {
                data: { uid: 'sub-1', text: '按组织方式划分' },
                children: [
                  { data: { uid: 'leaf-1', text: '分科课程强调学科逻辑体系' }, children: [] },
                  { data: { uid: 'leaf-2', text: '综合课程打破学科界限' }, children: [] },
                ],
              },
            ],
          },
          {
            data: { uid: 'sec-2', text: '课程目标的取向' },
            children: [
              { data: { uid: 'leaf-3', text: '普遍性目标与行为性目标' }, children: [] },
            ],
          },
        ],
      },
    },
  }
}

describe('MindMapEditorSurface map ↔ article view', () => {
  beforeEach(() => {
    window.localStorage.clear()
  })

  it('switches between mindmap and formatted article view via toolbar pill and Alt+R', async () => {
    const onViewModeChange = vi.fn()
    render(
      <MindMapEditorSurface
        editorState={buildEditorState()}
        onEditorStateChange={vi.fn()}
        onViewModeChange={onViewModeChange}
      />,
    )

    expect(screen.getByTestId('mindmap-frame-native').getAttribute('data-view-mode')).toBe('map')

    // Click 文章 button on the shared toolbar (MindMapCanvas is lazy-loaded)
    fireEvent.click(await screen.findByTitle('文章讲义视图 (Alt+R)'))
    expect(screen.getByTestId('mindmap-frame-native').getAttribute('data-view-mode')).toBe('article')
    expect(screen.getByTestId('mindmap-article-frame')).toBeTruthy()
    expect(screen.getByRole('heading', { level: 1, name: /教育学原理 · 课程论/ })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 2, name: /课程的主要类型/ })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 3, name: /按组织方式划分/ })).toBeTruthy()
    expect(onViewModeChange).toHaveBeenLastCalledWith('article')

    // Toggle back to map with Alt+R shortcut
    fireEvent.keyDown(window, { key: 'r', altKey: true })
    expect(screen.getByTestId('mindmap-frame-native').getAttribute('data-view-mode')).toBe('map')
    expect(onViewModeChange).toHaveBeenLastCalledWith('map')
  })

  it('supports inline editing, font-scale switching, section collapse, and locate-to-map sync', () => {
    const onEditorStateChange = vi.fn()
    const onNodeActive = vi.fn()
    render(
      <MindMapEditorSurface
        editorState={buildEditorState()}
        defaultViewMode="article"
        onEditorStateChange={onEditorStateChange}
        onNodeActive={onNodeActive}
      />,
    )

    // Switch font size to large and verify persistence
    fireEvent.click(screen.getByTitle('大号阅读'))
    expect(window.localStorage.getItem('memory-anki:mindmap-article:font-scale:v1')).toBe('large')

    // Collapse first section and verify collapsed indicator appears
    fireEvent.click(screen.getByLabelText('收起「课程的主要类型」'))
    expect(screen.getByText(/已收起 3 条知识点/)).toBeTruthy()
    fireEvent.click(screen.getByText(/已收起 3 条知识点/))
    expect(screen.getByText('分科课程强调学科逻辑体系')).toBeTruthy()

    // Inline edit leaf-1 via double click + Enter
    fireEvent.doubleClick(screen.getByText('分科课程强调学科逻辑体系'))
    const textbox = screen.getByTestId('article-editor-leaf-1')
    textbox.textContent = '分科课程强调学科知识内在逻辑'
    fireEvent.input(textbox)
    fireEvent.keyDown(textbox, { key: 'Enter' })

    expect(onEditorStateChange).toHaveBeenCalled()
    const lastDoc = onEditorStateChange.mock.calls.at(-1)?.[0]?.editor_doc
    const updatedLeafText = lastDoc?.root?.children?.[0]?.children?.[0]?.children?.[0]?.data?.text
    expect(updatedLeafText).toBe('分科课程强调学科知识内在逻辑')

    // Click locate-in-map on section 2 to return to map centered & selected on sec-2
    fireEvent.click(screen.getByLabelText('在脑图中定位「课程目标的取向」'))
    expect(screen.getByTestId('mindmap-frame-native').getAttribute('data-view-mode')).toBe('map')
    expect(onNodeActive).toHaveBeenCalledWith(
      expect.arrayContaining([expect.objectContaining({ uid: 'sec-2' })]),
    )
  })

  it('keeps readonly surfaces non-editable while still allowing article reading and map locate', () => {
    render(
      <MindMapEditorSurface
        editorState={buildEditorState()}
        readonly
        defaultViewMode="article"
        onEditorStateChange={vi.fn()}
      />,
    )

    expect(screen.queryByTitle('编辑文字')).toBeNull()
    expect(screen.getByLabelText('在脑图中定位「课程的主要类型」')).toBeTruthy()
  })
})
