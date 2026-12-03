import { describe, expect, it } from 'vitest'
import {
  BUILTIN_ATTACK_PACK_PRESETS,
  DEFAULT_ATTACK_PACK_CONFIG,
  applyAttackPackPreset,
  matchAttackPackPreset,
  pickPresetModules,
  sanitizeAttackPackConfig,
} from './attackPackConfig'
import { buildRemediationPromptHeader } from './remediationPrompts'

const base = { strategy: 'adaptive_tiered' as const, roundNumber: 1 }

describe('prompt follows the learner location and modules', () => {
  it('uses the palace subject instead of a hard-coded course', () => {
    const header = buildRemediationPromptHeader({
      ...base,
      learnerLocation: { subject: '教育心理学', chapter: '学习理论', palace: '建构主义' },
      packConfig: { examTarget: '333 教育综合' },
    })
    expect(header).toContain('教育心理学考研（333 教育综合）命题专家')
    expect(header).toContain('学科：教育心理学 ｜ 章节：学习理论 ｜ 宫殿：建构主义')
    expect(header).not.toContain('333/311')
  })

  it('renders difficulty and explanation depth, and survives old custom templates', () => {
    const header = buildRemediationPromptHeader({
      ...base,
      packConfig: { difficulty: 'challenge', explanationDepth: 'deep', customTemplate: '请出题。\n{{题型要求}}\n{{JSON协议}}' },
    })
    expect(header).toContain('拔高')
    expect(header).toContain('80~150 字')
  })
})

describe('plan presets', () => {
  it('applying a preset changes only its modules and is recognised afterwards', () => {
    const config = sanitizeAttackPackConfig({ ...DEFAULT_ATTACK_PACK_CONFIG, examTarget: '333', previewCountMode: 'dense' })
    const quick = BUILTIN_ATTACK_PACK_PRESETS.find((p) => p.id === 'builtin:quick')!
    const next = applyAttackPackPreset(config, quick)
    expect(next.explanationDepth).toBe('brief')
    expect(next.examTarget).toBe('333')
    expect(next.previewCountMode).toBe('dense')
    expect(matchAttackPackPreset(next)?.id).toBe('builtin:quick')
    expect(matchAttackPackPreset({ ...next, difficulty: 'foundation' })).toBeNull()
  })

  it('saves a user preset from the current modules and sanitises stored ones', () => {
    const config = sanitizeAttackPackConfig({ ...DEFAULT_ATTACK_PACK_CONFIG, difficulty: 'foundation', typeMode: 'custom', selectedTypes: ['matching'] })
    const picked = pickPresetModules(config)
    expect(picked).toMatchObject({ difficulty: 'foundation', selectedTypes: ['matching'] })
    const stored = sanitizeAttackPackConfig({ presets: [{ id: 'user:1', name: '我的', config: picked }, { nope: 1 } as never] })
    expect(stored.presets).toHaveLength(1)
    const applied = applyAttackPackPreset({ ...DEFAULT_ATTACK_PACK_CONFIG, presets: stored.presets }, stored.presets[0])
    expect(matchAttackPackPreset(applied)?.id).toBe('user:1')
  })
})
