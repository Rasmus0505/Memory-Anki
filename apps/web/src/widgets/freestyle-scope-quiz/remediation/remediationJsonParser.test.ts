import { describe, expect, it } from 'vitest'
import { parseExternalAiRemediationJson, stripOptionLetter } from './remediationJsonParser'

const parse = (q: unknown[]) => parseExternalAiRemediationJson(JSON.stringify({ d: [], q }), {
  roundNumber: 1,
  promptStrategy: 'adaptive_tiered',
  cards: [],
  bindingData: null,
  mainQuestions: [],
  fallbackPalaceId: 7,
})

describe('AI 补漏回复解析', () => {
  it('去掉选项文字里自带的字母（界面会再编一次号）', () => {
    expect(stripOptionLetter('A 以评价差异说明', 'A')).toBe('以评价差异说明')
    expect(stripOptionLetter('B. 考察主体需要', 'B')).toBe('考察主体需要')
    expect(stripOptionLetter('（C）主客体关系', 'C')).toBe('主客体关系')
    expect(stripOptionLetter('D、依据实际状况', 'D')).toBe('依据实际状况')
    // 字母是正文的一部分时不动
    expect(stripOptionLetter('A型血的人', 'A')).toBe('A型血的人')
    expect(stripOptionLetter('B 族维生素', 'A')).toBe('B 族维生素')
  })

  it('给了多个答案就按多选处理，不再只留第一个', () => {
    const { items } = parse([
      { src: 1, type: 'single_choice', stem: '题一', options: ['A 甲', 'B 乙', 'C 丙', 'D 丁'], answer: ['B', 'D'], exp: '解析' },
      { src: 1, type: 'multiple_choice', stem: '题二（多选）', options: ['甲', '乙', '丙', '丁'], answer: 'AC', exp: '解析' },
    ])
    expect(items[0].options.map((o) => o.text)).toEqual(['甲', '乙', '丙', '丁'])
    expect(items[0].answer_payload.correct_option_ids).toEqual(['B', 'D'])
    expect(items[1].answer_payload.correct_option_ids).toEqual(['A', 'C'])
  })
})
