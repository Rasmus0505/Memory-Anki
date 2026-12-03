import { describe, expect, it } from 'vitest'
import { aiBlocksToPlainText, hasAiBlocks, parseAiBlocks } from './aiBlocks'

describe('parseAiBlocks', () => {
  it('splits an answer into labelled blocks', () => {
    const segments = parseAiBlocks('::: 结论\n选 **B**。\n:::\n\n::: 要点\n- 一\n- 二\n:::')
    expect(segments).toHaveLength(2)
    expect(segments[0]).toMatchObject({ type: 'block', name: '结论', body: '选 **B**。', open: false })
    expect(segments[1]).toMatchObject({ type: 'block', meta: { kind: 'points' }, body: '- 一\n- 二' })
  })

  it('keeps an unfinished block open while streaming', () => {
    const segments = parseAiBlocks('::: 结论\n先说一半')
    expect(segments).toMatchObject([{ type: 'block', body: '先说一半', open: true }])
  })

  it('treats unknown names as generic blocks and loose text as text', () => {
    const segments = parseAiBlocks('前言\n::: 补充\n内容\n:::\n结尾')
    expect(segments.map((s) => s.type)).toEqual(['text', 'block', 'text'])
    expect(segments[1]).toMatchObject({ meta: { kind: 'other', label: '补充' } })
  })

  it('falls back to plain markdown when the model ignored the format', () => {
    const text = '## 标题\n正文'
    expect(hasAiBlocks(parseAiBlocks(text))).toBe(false)
    expect(aiBlocksToPlainText(text)).toBe(text)
  })

  it('turns blocks back into readable plain text', () => {
    expect(aiBlocksToPlainText('::: 结论\n选 B\n:::\n::: 口诀\n记住它\n:::')).toBe('【结论】\n选 B\n\n【记忆抓手】\n记住它')
  })
})

import { parseCompareRows, parseOptionRows, parseTable, parseTimelineRows } from './aiBlocks'

describe('structured block bodies', () => {
  it('parses per-option verdicts', () => {
    expect(parseOptionRows('- A｜✗｜只是分段\n- D｜✓｜1932 年分立\n- C｜错误｜不是重点')).toEqual([
      { label: 'A', verdict: 'bad', reason: '只是分段' },
      { label: 'D', verdict: 'ok', reason: '1932 年分立' },
      { label: 'C', verdict: 'bad', reason: '不是重点' },
    ])
    expect(parseOptionRows('随便一段话')).toBeNull()
  })

  it('parses timeline rows and a pipe table', () => {
    expect(parseTimelineRows('- 1902｜壬寅学制｜颁布未实行\n- 1904｜癸卯学制｜首次实行')).toEqual([
      { when: '1902', title: '壬寅学制', note: '颁布未实行' },
      { when: '1904', title: '癸卯学制', note: '首次实行' },
    ])
    expect(parseTable('| 学制 | 年份 |\n|---|---|\n| 壬寅 | 1902 |\n| 癸卯 | 1904 |')).toEqual({
      head: ['学制', '年份'],
      rows: [['壬寅', '1902'], ['癸卯', '1904']],
    })
    expect(parseTable('不是表格')).toBeNull()
  })

  it('splits compare rows into side-by-side cells', () => {
    expect(parseCompareRows('- **壬寅**：未实行 ｜ **癸卯**：首次实行')).toEqual([['**壬寅**：未实行', '**癸卯**：首次实行']])
  })
})
