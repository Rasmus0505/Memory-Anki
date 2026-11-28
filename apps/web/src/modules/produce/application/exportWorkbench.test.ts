import { describe, expect, it } from 'vitest'
import { applyExportPreset, buildExportTree, defaultExportRequest, toggleExportSelection } from './exportWorkbench'

const catalog = {
  subjects: [{ id: 1, name: '教育史' }],
  chapters: [{ id: 1, subject_id: 1, name: '先秦', parent_id: null }, { id: 2, subject_id: 1, name: '儒家', parent_id: 1 }],
  palaces: [
    { id: 1, title: '孔子', subject_ids: [1], chapter_ids: [2], primary_chapter_id: null, due: true, wrong: true },
    { id: 2, title: '孟子', subject_ids: [], chapter_ids: [], primary_chapter_id: null, due: false, wrong: false },
  ],
}

describe('export workbench selection and presets', () => {
  it('collects descendants and retains unclassified palaces without duplicates', () => {
    const roots = buildExportTree(catalog)
    expect(roots[0].palaceIds).toEqual([1])
    expect(roots[0].children[0].palaceIds).toEqual([1])
    expect(roots[1].palaceIds).toEqual([2])
    expect(toggleExportSelection([1, 2], [1, 1], true)).toEqual([1, 2])
    expect(toggleExportSelection([1, 2], [1], false)).toEqual([2])
  })
  it('presets reset stale conditions but retain scope, prompt and format', () => {
    const request = defaultExportRequest()
    request.scope!.palace_ids = [1]
    request.prompt = '请讲解'
    request.format = 'json'
    request.filters!.source = 'ai'
    const wrong = applyExportPreset(request, 'wrong')
    expect(wrong.scope!.palace_ids).toEqual([1])
    expect(wrong.prompt).toBe('请讲解')
    expect(wrong.format).toBe('json')
    expect(wrong.filters!.source).toBe('all')
    expect(wrong.content!.mindmap!.include_node_ids).toBe(true)
    const review = applyExportPreset(wrong, 'review')
    expect(review.filters!.review_states).toEqual(['due', 'weak'])
    expect(review.content!.questions!.enabled).toBe(false)
    expect(review.content!.mindmap!.mode).toBe('matched_units')
    expect(applyExportPreset(review, 'full').filters!.review_states).toEqual([])
  })
})
