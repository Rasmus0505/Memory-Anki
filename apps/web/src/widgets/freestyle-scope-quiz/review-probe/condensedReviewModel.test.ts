import { describe, expect, it } from 'vitest'
import {
  packUnitsIntoCondensedBatches,
  parseCondensedReviewJson,
  toCondensedReviewDraft,
  type CondensedUnitMaterial,
} from './condensedReviewModel'

describe('condensedReviewModel', () => {
  it('auto-chunks units into packs bounded by maxPointsPerPack without splitting a unit', () => {
    const materials: CondensedUnitMaterial[] = [
      { unitId: 'u1', unitTitle: '孔子', palaceId: 1, palaceTitle: '先秦', outline: '- 有教无类', pointCount: 10, wrongTraps: ['区分有教无类与因材施教'] },
      { unitId: 'u2', unitTitle: '孟子', palaceId: 1, palaceTitle: '先秦', outline: '- 明人伦', pointCount: 10, wrongTraps: [] },
      { unitId: 'u3', unitTitle: '荀子', palaceId: 1, palaceTitle: '先秦', outline: '- 化性起伪', pointCount: 12, wrongTraps: [] },
    ]
    const batches = packUnitsIntoCondensedBatches(materials, {
      style: 'skeleton_trap',
      maxPointsPerPack: 24,
    })
    expect(batches).toHaveLength(2)
    expect(batches[0].units.map((u) => u.unitId)).toEqual(['u1', 'u2'])
    expect(batches[0].totalPoints).toBe(20)
    expect(batches[0].prompt).toContain('区分有教无类与因材施教')
    expect(batches[0].prompt).toContain('骨架体检')
    expect(batches[1].units.map((u) => u.unitId)).toEqual(['u3'])
    expect(batches[1].label).toBe('第 2 包')
  })

  it('parses compact JSON and builds review_condensed drafts bound to unit anchor', () => {
    const batchUnits: CondensedUnitMaterial[] = [
      { unitId: 'u1', unitTitle: '朱子读书法', palaceId: 7, palaceTitle: '宋元教育', outline: '- 循序渐进', pointCount: 8, wrongTraps: [] },
    ]
    const raw = JSON.stringify({
      q: [
        {
          p: 7,
          u: '朱子读书法',
          cov: ['循序渐进', '居敬持志'],
          tier: 'L2',
          type: 'matching',
          stem: '将朱子读书法条目与含义连线',
          pairs: [
            ['循序渐进', '量力而行'],
            ['居敬持志', '端正态度'],
          ],
          trap: '居敬持志是根本前提',
          exp: '对应朱子读书法核心条目。',
        },
      ],
    })
    const cards = [
      {
        id: 'card:u1',
        type: 'mindmap_branch' as const,
        content_type: 'mindmap_branch' as const,
        palace_id: 7,
        palace_title: '宋元教育',
        unit_id: 'u1',
        unit_revision: 1,
        anchor_uid: 'node-zhuzi',
        context_path: [],
        node_uids: ['node-zhuzi'],
        node_count: 1,
      },
    ]
    const parsed = parseCondensedReviewJson(raw, {
      batchUnits,
      cards,
      bindingData: null,
    })
    expect(parsed.items).toHaveLength(1)
    const draft = toCondensedReviewDraft(parsed.items[0], {
      style: 'skeleton_trap',
      packId: 'pack-1',
      unitTitleById: new Map([['u1', '朱子读书法']]),
      cards,
      bindingData: null,
    })
    expect(draft.source_meta.source_kind).toBe('review_condensed')
    expect(draft.source_meta.condensed_unit_id).toBe('u1')
    expect(draft.source_meta.condensed_style).toBe('skeleton_trap')
    expect(draft.node_uids).toEqual(['node-zhuzi'])
  })
})
