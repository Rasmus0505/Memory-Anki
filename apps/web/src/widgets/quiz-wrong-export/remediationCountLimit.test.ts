import { describe, expect, it } from 'vitest'
import {
  DEFAULT_ATTACK_PACK_CONFIG,
  sanitizeAttackPackConfig,
} from './attackPackConfig'
import { buildBlueprintPrompt, parseBlueprint } from './blueprintModel'
import {
  allocateTotalCapAcrossJobs,
  enforceRemediationCountLimit,
  formatCountLimitSummary,
  patchPerQuestionCount,
  resolveRemediationCountBudget,
} from './remediationCountLimit'
import { buildRemediationPromptHeader } from './remediationPrompts'

describe('remediationCountLimit', () => {
  it('resolves single-question and batch budgets with per-question + total cap', () => {
    const config = sanitizeAttackPackConfig({
      ...DEFAULT_ATTACK_PACK_CONFIG,
      ...patchPerQuestionCount(3),
      maxTotalCount: 5,
    })
    expect(config.countMode).toBe('per_question')
    expect(config.perQuestionCount).toBe(3)
    expect(config.maxTotalCount).toBe(5)

    // 平时答错 1 题即出：按每题 3 道，不触顶
    const single = resolveRemediationCountBudget(config, { sourceCount: 1 })
    expect(single).toMatchObject({
      perSourceMax: 3,
      totalMax: 3,
      cappedByTotal: false,
      fewerThanSources: false,
    })

    // 攒 4 道错题一起出：4×3=12 触顶，被单次上限 5 截住
    const batch = resolveRemediationCountBudget(config, { sourceCount: 4 })
    expect(batch).toMatchObject({
      perSourceMax: 3,
      totalMax: 5,
      cappedByTotal: true,
      fewerThanSources: false,
    })

    // 8 道错题且上限仅 5：上限少于错题数
    const overflow = resolveRemediationCountBudget(config, { sourceCount: 8 })
    expect(overflow).toMatchObject({
      perSourceMax: 3,
      totalMax: 5,
      cappedByTotal: true,
      fewerThanSources: true,
    })
  })

  it('allocates total cap proportionally across multi-palace jobs without exceeding cap', () => {
    expect(allocateTotalCapAcrossJobs([4, 2, 2], 6)).toEqual([3, 2, 1])
    expect(allocateTotalCapAcrossJobs([1, 1, 1], 5, 1)).toEqual([1, 1, 1])
    // 上限少于任务数时，优先分给错题最多的宫殿，其余得 0
    expect(allocateTotalCapAcrossJobs([1, 4, 2], 2)).toEqual([0, 1, 1])
    expect(allocateTotalCapAcrossJobs([3, 3], 3, 2)).toEqual([2, 1])
    expect(allocateTotalCapAcrossJobs([100, 1, 1], 4)).toEqual([2, 1, 1])
  })

  it('enforces per-source limit and fair round-robin total cap while keeping relative order', () => {
    const items = [
      { id: 1, src: 101 },
      { id: 2, src: 101 },
      { id: 3, src: 101 },
      { id: 4, src: 102 },
      { id: 5, src: 102 },
      { id: 6, src: 103 },
      { id: 7, src: 103 },
    ]
    // 每题最多 2 道，总上限 4 道：每道错题先分 1 道（1, 4, 6），再给 101 分第 2 道（2）
    const res = enforceRemediationCountLimit(
      items,
      (item) => item.src,
      { per_source: 2, total: 4 },
      [101, 102, 103],
    )
    expect(res.kept.map((item) => item.id)).toEqual([1, 2, 4, 6])
    expect(res.trimmed).toBe(3)
  })

  it('removes the "every wrong >= 1" contradiction in prompts when cap < wrong count', () => {
    const prompt = buildRemediationPromptHeader({
      strategy: 'adaptive_tiered',
      roundNumber: 1,
      sourceCount: 8,
      packConfig: {
        ...patchPerQuestionCount(2),
        maxTotalCount: 5,
      },
    })
    expect(prompt).toContain('严格不超过 5 道')
    expect(prompt).not.toContain('每道错题至少有 1 道新题')

    const customPerPrompt = buildRemediationPromptHeader({
      strategy: 'adaptive_tiered',
      roundNumber: 1,
      sourceCount: 2,
      packConfig: {
        ...patchPerQuestionCount(3),
        maxTotalCount: null,
      },
    })
    expect(customPerPrompt).toContain('各生成 3 道递进式新题')
    expect(customPerPrompt).toContain('每道错题至少有 1 道新题')
  })

  it('applies exact/max point limits to blueprint prompt and parser', () => {
    const prompt = buildBlueprintPrompt({
      subject: '教育学',
      chapter: '近代学制',
      palaceTitle: '癸卯学制',
      outline: '癸卯学制',
      wrongStem: '题干',
      options: [{ id: 'A', text: '甲' }],
      selectedText: '甲',
      correctText: '乙',
      exactPoints: 1,
      maxPoints: 1,
    })
    expect(prompt).toContain('恰好 1 个真正不同的考点')

    const parsed = parseBlueprint(
      JSON.stringify({
        points: [
          { point: '点1', ask: '问1', traps: ['扰1'] },
          { point: '点2', ask: '问2', traps: ['扰2'] },
          { point: '点3', ask: '问3', traps: ['扰3'] },
        ],
      }),
      { maxPoints: 1 },
    )
    expect(parsed.blueprint.points).toHaveLength(1)
    expect(parsed.blueprint.points[0]!.point).toBe('点1')
  })

  it('formats concise count limit summaries', () => {
    expect(formatCountLimitSummary(DEFAULT_ATTACK_PACK_CONFIG)).toBe('AI 自定')
    expect(formatCountLimitSummary({ ...DEFAULT_ATTACK_PACK_CONFIG, maxTotalCount: 6 })).toBe('AI 自定 · 最多 6 道')
    expect(formatCountLimitSummary({ ...DEFAULT_ATTACK_PACK_CONFIG, ...patchPerQuestionCount(3), maxTotalCount: 8 })).toBe('每题 3 道 · 最多 8 道')
  })
})
