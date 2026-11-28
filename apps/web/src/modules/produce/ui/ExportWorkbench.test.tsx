import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ExportWorkbench } from './ExportWorkbench'

const { catalog, bundle, toast } = vi.hoisted(() => ({ catalog: vi.fn(), bundle: vi.fn(), toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock('../api/exportApi', () => ({ getExportCatalog: catalog, getExportBundle: bundle }))
vi.mock('@/shared/feedback/toast', () => ({ toast }))
vi.mock('@/shared/persistence/mutationQueue', () => ({ getMutationQueueSummary: async () => ({ total: 0 }) }))

const result = { content: '预览内容', stats: { chapter_count: 1, palace_count: 1, unit_count: 2, question_count: 3, char_count: 9, estimated_tokens: 9 }, suggested_filename: '导出.md', truncated: false, notices: [] }
const renderPage = (path = '/export') => render(<MemoryRouter initialEntries={[path]}><ExportWorkbench /></MemoryRouter>)

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  catalog.mockResolvedValue({ subjects: [{ id: 1, name: '教育史' }], chapters: [{ id: 1, name: '先秦', subject_id: 1, parent_id: null }], palaces: [{ id: 1, title: '孔子', chapter_ids: [1], subject_ids: [1], primary_chapter_id: 1, due: true, wrong: true }] })
  bundle.mockResolvedValue(result)
})

describe('复制导出工作台', () => {
  it('starts empty, cascades chapter selection and copies full rather than truncated preview', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.assign(navigator, { clipboard: { writeText } })
    bundle.mockImplementation(async request => request.response_mode === 'full' ? { ...result, content: '完整内容' } : { ...result, truncated: true })
    renderPage()
    expect(screen.getByText('先选择学科、章节或宫殿')).toBeTruthy()
    fireEvent.click(await screen.findByRole('checkbox', { name: '选择先秦' }))
    await screen.findByText('预览内容')
    expect(screen.getByText('预览已截断，复制与下载为完整内容。')).toBeTruthy()
    expect(screen.getByRole('checkbox', { name: '选择教育史' }).getAttribute('aria-checked')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: '一键复制到剪贴板' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('完整内容'))
    expect(bundle.mock.calls.at(-1)?.[0].response_mode).toBe('full')
    expect(toast.success).toHaveBeenCalledWith('已复制 9 字 · 3 道题')
  })
  it('accepts palace scope, persists prompt, applies review preset and retries errors', async () => {
    bundle.mockRejectedValueOnce(new Error('暂时无法获取'))
    renderPage('/export?palace_ids=1')
    await screen.findByText('暂时无法获取')
    fireEvent.click(screen.getByRole('button', { name: '原地重试' }))
    await screen.findByText('预览内容')
    fireEvent.change(screen.getByRole('textbox', { name: '附加提示词', hidden: true }), { target: { value: '请讲解' } })
    expect(localStorage.getItem('memory-anki.export-prompt')).toBe('请讲解')
    fireEvent.click(screen.getByRole('button', { name: '仅待复习 / 薄弱导图速览' }))
    await waitFor(() => expect(bundle.mock.calls.at(-1)?.[0].filters.review_states).toEqual(['due', 'weak']))
    expect(bundle.mock.calls.at(-1)?.[0].content.questions.enabled).toBe(false)
  })
  it('does not issue export requests with both content switches disabled', async () => {
    renderPage()
    await screen.findByRole('checkbox', { name: '选择先秦' })
    fireEvent.click(screen.getByRole('checkbox', { name: '导出思维导图' }))
    fireEvent.click(screen.getByRole('checkbox', { name: '导出配套题目' }))
    fireEvent.click(screen.getByRole('checkbox', { name: '选择先秦' }))
    expect(screen.getByText('请至少开启思维导图或配套题目。')).toBeTruthy()
    expect(bundle).not.toHaveBeenCalled()
  })
})
