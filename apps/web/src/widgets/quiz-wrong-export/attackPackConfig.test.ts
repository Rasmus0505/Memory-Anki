import { createElement } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import {
  DEFAULT_ATTACK_PACK_CONFIG,
  readAttackPackConfig,
  saveAttackPackConfig,
  sanitizeAttackPackConfig,
} from './attackPackConfig'
import { AttackPackConfigDialog } from './AttackPackConfigDialog'
import { buildTieredRemediationPackText } from './exportWrongQuestionsText'
import { buildRemediationPromptHeader } from './remediationPrompts'

function mkQuestion(id: number, stem: string): PalaceQuizQuestion {
  return {
    id,
    palace_id: 7,
    sort_order: id,
    correct_count: 0,
    incorrect_count: 1,
    attempt_count: 1,
    question_type: 'multiple_choice',
    stem,
    options: [
      { id: 'A', text: '选项A' },
      { id: 'B', text: '选项B' },
    ],
    answer_payload: { correct_option_id: 'A' },
    analysis: '解析内容',
    source_meta: {
      source_kind: 'manual',
      page_numbers: null,
      image_names: null,
      extra_prompt: '',
      ai_call_log_id: null,
      generated_at: '2026-11-29T00:00:00Z',
      generation_mode: 'manual',
    },
    created_at: null,
    updated_at: null,
  }
}

describe('attackPackConfig & parameterized remediation prompt', () => {
  beforeEach(() => {
    window.localStorage.clear()
  })

  afterEach(cleanup)

  it('loads legacy config as all source questions without changing AI count mode', () => {
    window.localStorage.setItem('memory_anki.attack_pack_config.v1', JSON.stringify({
      countMode: 'fixed_total', fixedTotalCount: 8,
    }))
    expect(readAttackPackConfig()).toMatchObject({
      sourceCountMode: 'all', sourceCount: 10, sourcePercent: 20,
      countMode: 'fixed_total', fixedTotalCount: 8,
    })
  })

  it('sanitizes source count and percent independently and persists selection', () => {
    expect(sanitizeAttackPackConfig({ sourceCountMode: 'count', sourceCount: 2.6, sourcePercent: 140 }))
      .toMatchObject({ sourceCountMode: 'count', sourceCount: 3, sourcePercent: 100 })
    expect(sanitizeAttackPackConfig({ sourceCount: 0, sourcePercent: -20 }))
      .toMatchObject({ sourceCount: 1, sourcePercent: 1 })
    expect(sanitizeAttackPackConfig({ sourceCount: Infinity, sourcePercent: NaN }))
      .toMatchObject({ sourceCount: 10, sourcePercent: 20 })
    expect(sanitizeAttackPackConfig(JSON.parse('{"sourceCountMode":"invalid","sourceCount":"12","sourcePercent":"25"}')))
      .toMatchObject({ sourceCountMode: 'all', sourceCount: 12, sourcePercent: 25 })
    saveAttackPackConfig({ ...DEFAULT_ATTACK_PACK_CONFIG, sourceCountMode: 'percent', sourcePercent: 35 })
    expect(readAttackPackConfig()).toMatchObject({ sourceCountMode: 'percent', sourcePercent: 35 })
  })

  it('lets users choose source percent separately from AI count and keeps open on false', async () => {
    const onOpenChange = vi.fn()
    const onConfirmCopy = vi.fn().mockResolvedValue(false)
    render(createElement(AttackPackConfigDialog, {
      open: true, questionCount: 12, originalTotalCount: 25, remainingCount: 12,
      onOpenChange, onConfirmCopy,
    }))
    expect(screen.getByText('共 25 题 · 未导出 12 题')).toBeTruthy()
    expect(screen.getByText('AI 生成题量')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '按百分比' }))
    fireEvent.change(screen.getByRole('spinbutton', { name: '原题百分比' }), { target: { value: '33' } })
    expect(screen.getByText(/每批按首次原题总数/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '复制攻坚包' }))
    await waitFor(() => expect(onConfirmCopy).toHaveBeenCalledWith(expect.objectContaining({
      sourceCountMode: 'percent', sourcePercent: 33, countMode: 'auto',
    })))
    expect(onOpenChange).not.toHaveBeenCalled()
  })

  it('locks only the source range and allows copying the unfinished batch', async () => {
    saveAttackPackConfig({ ...DEFAULT_ATTACK_PACK_CONFIG, sourceCountMode: 'count', sourceCount: 7 })
    const onOpenChange = vi.fn()
    const onConfirmCopy = vi.fn().mockResolvedValue(undefined)
    render(createElement(AttackPackConfigDialog, {
      open: true, questionCount: 7, batchLocked: true, onOpenChange, onConfirmCopy,
    }))
    expect((screen.getByRole('button', { name: '按题数' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('spinbutton', { name: '原题题数' }) as HTMLInputElement).disabled).toBe(true)
    expect(screen.getByRole('status').textContent).toContain('本批尚未完成')
    fireEvent.click(screen.getByRole('button', { name: '恢复默认' }))
    expect((screen.getByRole('spinbutton', { name: '原题题数' }) as HTMLInputElement).value).toBe('7')
    const confirm = screen.getByRole('button', { name: '复制攻坚包' }) as HTMLButtonElement
    expect(confirm.disabled).toBe(false)
    fireEvent.click(confirm)
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
    expect(onConfirmCopy).toHaveBeenCalledWith(expect.objectContaining({ sourceCountMode: 'count', sourceCount: 7 }))
  })

  it('persists config with clamped fixedTotalCount', () => {
    saveAttackPackConfig({
      ...DEFAULT_ATTACK_PACK_CONFIG,
      materialScope: 'wrong_only',
      includeAnswerInfo: false,
      countMode: 'fixed_total',
      fixedTotalCount: 99,
      typeMode: 'custom',
      selectedTypes: ['matching', 'cloze_choice'],
      extraInstruction: '聚焦人物对比',
    })
    const loaded = readAttackPackConfig()
    expect(loaded.materialScope).toBe('wrong_only')
    expect(loaded.includeAnswerInfo).toBe(false)
    expect(loaded.fixedTotalCount).toBe(30)
    expect(loaded.selectedTypes).toEqual(['matching', 'cloze_choice'])
    expect(loaded.extraInstruction).toBe('聚焦人物对比')
  })

  it('renders parameterized prompt with pruned JSON protocol for custom types and custom templates', () => {
    const prompt = buildRemediationPromptHeader({
      strategy: 'sibling_trap',
      roundNumber: 2,
      packConfig: {
        countMode: 'fixed_total',
        fixedTotalCount: 5,
        typeMode: 'custom',
        selectedTypes: ['statement_set'],
        extraInstruction: '加大干扰项迷惑度',
      },
    })
    expect(prompt).toContain('恰好 5 道新题')
    expect(prompt).toContain('`statement_set`')
    expect(prompt).not.toContain('`cloze_choice`（词卡填空）')
    expect(prompt).toContain('加大干扰项迷惑度')

    const custom = buildRemediationPromptHeader({
      strategy: 'adaptive_tiered',
      roundNumber: 3,
      packConfig: {
        customTemplate: '轮次={{轮次}}\n{{题量要求}}\n{{附加要求}}',
        countMode: 'per_question_1',
        extraInstruction: '只考核心概念',
      },
    })
    expect(custom).toContain('轮次=3')
    expect(custom).toContain('各生成 1 道针对性新题')
    expect(custom).toContain('只考核心概念')

    const rawOnly = buildRemediationPromptHeader({
      strategy: 'raw_only',
      roundNumber: 1,
    })
    expect(rawOnly).toBe('')
  })

  it('supports wrong_only, wrong_with_full_palace, and omitting answer info in pack text', () => {
    const q1 = mkQuestion(11, '错题干11')
    const q2 = mkQuestion(12, '题库已有12')

    const wrongOnlyText = buildTieredRemediationPackText({
      strategy: 'adaptive_tiered',
      roundNumber: 1,
      questions: [q1],
      palaces: [],
      bindings: [],
      questionStates: { 11: { resolved: true, correct: false, selectedOptionId: 'B' } },
      packConfig: {
        materialScope: 'wrong_only',
        includeAnswerInfo: false,
      },
    })
    expect(wrongOnlyText).not.toContain('【完整知识思维导图】')
    expect(wrongOnlyText).not.toContain('作答情况：')
    expect(wrongOnlyText).toContain('错题干11')

    const fullBankText = buildTieredRemediationPackText({
      strategy: 'adaptive_tiered',
      roundNumber: 1,
      questions: [q1],
      palaces: [
        {
          palaceId: 7,
          title: '教育史',
          editorDoc: { root: { data: { uid: 'n1', text: '根节点' }, children: [] } },
          questions: [q1, q2],
        },
      ],
      bindings: [{ question_id: 11, palace_id: 7, node_uid: 'n1' }],
      questionStates: { 11: { resolved: true, correct: false, selectedOptionId: 'B' } },
      fallbackPalaceId: 7,
      packConfig: {
        materialScope: 'wrong_with_full_palace',
        includeAnswerInfo: true,
      },
    })
    expect(fullBankText).toContain('【完整知识思维导图】')
    expect(fullBankText).toContain('【涉及宫殿已有题库（请勿重复原题）】')
    expect(fullBankText).toContain('题库已有12')
  })
})

describe('reselect copied batch controls', () => {
  afterEach(cleanup)
  it('offers an explicit safe reselection button and reports unexported rather than unfinished count', () => {
    const onReselectBatch = vi.fn()
    render(createElement(AttackPackConfigDialog, { open: true, questionCount: 49, originalTotalCount: 49, remainingCount: 0, batchLocked: true, onReselectBatch, onOpenChange: vi.fn(), onConfirmCopy: vi.fn() }))
    expect(screen.getByText('共 49 题 · 未导出 0 题')).toBeTruthy()
    expect((screen.getByRole('button', { name: '按题数' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: '重新选择本批范围' }))
    expect(onReselectBatch).toHaveBeenCalledOnce()
  })
  it('does not offer reselection when imported learning data locks the batch', () => {
    render(createElement(AttackPackConfigDialog, { open: true, questionCount: 49, batchLocked: true, onOpenChange: vi.fn(), onConfirmCopy: vi.fn() }))
    expect(screen.queryByRole('button', { name: '重新选择本批范围' })).toBeNull()
  })
})
