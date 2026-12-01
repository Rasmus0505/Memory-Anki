import { describe, expect, it } from 'vitest'
import {
  buildMindMapArticleMarkdown,
  buildMindMapArticleModel,
} from './mindMapArticleModel'

const SAMPLE_DOC = {
  schemaVersion: 1,
  root: {
    data: {
      uid: 'root',
      text: '中国教育史 · 先秦教育',
      note: '考研核心高频章节，重点把握儒墨道法四家思想对比。',
    },
    children: [
      {
        data: { uid: 'sec-1', text: '孔子的教育思想', markColor: '#fef3c7' },
        children: [
          {
            data: { uid: 'sub-1', text: '教育对象：有教无类' },
            children: [
              {
                data: {
                  uid: 'leaf-1',
                  text: '<div>打破了<span data-emphasis="highlight">学在官府</span>的垄断局面，扩大了教育对象，促进了文化下移。</div>',
                  note: '简答题必背要点\n注意与私学兴起联系',
                },
                children: [],
              },
              {
                data: { uid: 'leaf-2', text: '培养目标：仕而优则学，学而优则仕' },
                children: [],
              },
            ],
          },
          {
            data: {
              uid: 'leaf-direct',
              text: '教学方法强调因材施教、启发诱导与学思行并重，是中国古代教学论的源头。',
            },
            children: [],
          },
        ],
      },
      {
        data: { uid: 'sec-2', text: '二、孟子与荀子的比较' },
        children: [
          {
            data: { uid: 'sub-2', text: '人性论基础' },
            children: [
              { data: { uid: 'leaf-3', text: '孟子主张性善论' }, children: [] },
              { data: { uid: 'leaf-4', text: '荀子主张性恶论' }, children: [] },
            ],
          },
        ],
      },
    ],
  },
}

describe('buildMindMapArticleModel', () => {
  it('classifies hierarchy cleanly and avoids double-numbering existing prefixes', () => {
    const model = buildMindMapArticleModel(SAMPLE_DOC, {
      highlightedNodeUids: ['leaf-1'],
    })

    expect(model.root.presentation).toBe('title')
    expect(model.root.noteLines).toEqual(['考研核心高频章节，重点把握儒墨道法四家思想对比。'])
    expect(model.sectionCount).toBe(2)

    const [sec1, sec2] = model.root.children
    expect(sec1?.presentation).toBe('section')
    expect(sec1?.displayNumber).toBe('01')
    expect(sec1?.markColor).toBe('#fef3c7')

    // Existing "二、" prefix must not get a redundant "02" prefix.
    expect(sec2?.presentation).toBe('section')
    expect(sec2?.displayNumber).toBeNull()

    // Depth-2 with children → subsection; depth-2 long leaf → paragraph.
    expect(sec1?.children[0]?.presentation).toBe('subsection')
    expect(sec1?.children[1]?.presentation).toBe('paragraph')

    // Depth-3 leaf with yellow highlight & multiline notes.
    const leaf1 = sec1?.children[0]?.children[0]
    expect(leaf1?.presentation).toBe('paragraph')
    expect(leaf1?.hasYellowHighlight).toBe(true)
    expect(leaf1?.highlighted).toBe(true)
    expect(leaf1?.noteLines).toEqual(['简答题必背要点', '注意与私学兴起联系'])

    // TOC contains depth-1 sections and depth-2 subsections, propagating highlight flag.
    expect(model.tocItems.map((item) => [item.uid, item.depth, item.hasHighlightInSubtree])).toEqual([
      ['sec-1', 1, true],
      ['sub-1', 2, true],
      ['sec-2', 1, false],
      ['sub-2', 2, false],
    ])
    expect(model.ancestorMap['leaf-1']).toEqual(['root', 'sec-1', 'sub-1'])
  })

  it('respects practice revealMap by omitting hidden nodes and flagging placeholders', () => {
    const model = buildMindMapArticleModel(SAMPLE_DOC, {
      revealMap: {
        root: 'revealed',
        'sec-1': 'revealed',
        'sub-1': 'placeholder',
        'leaf-1': 'hidden',
        'leaf-2': 'hidden',
        'leaf-direct': 'hidden',
        'sec-2': 'hidden',
      },
    })

    expect(model.root.children).toHaveLength(1)
    expect(model.root.children[0]?.children).toHaveLength(1)
    expect(model.root.children[0]?.children[0]?.revealState).toBe('placeholder')
    expect(model.nodeByUid['leaf-1']).toBeUndefined()
    expect(model.nodeByUid['sec-2']).toBeUndefined()
  })

  it('exports a clean readable Markdown handout', () => {
    const model = buildMindMapArticleModel(SAMPLE_DOC)
    const md = buildMindMapArticleMarkdown(model)

    expect(md).toContain('# 中国教育史 · 先秦教育')
    expect(md).toContain('> 备注：考研核心高频章节，重点把握儒墨道法四家思想对比。')
    expect(md).toContain('## 01 孔子的教育思想')
    expect(md).toContain('### 教育对象：有教无类')
    expect(md).toContain('打破了学在官府的垄断局面')
    expect(md).toContain('## 二、孟子与荀子的比较')
    expect(md).not.toContain('## 02 二、')
  })
})
