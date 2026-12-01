import { describe, expect, it } from 'vitest'
import { gradeShortAnswerKeypoints, keypointHit, splitShortAnswerKeypoints, suggestSelfRating } from './shortAnswerKeypoints'

describe('shortAnswerKeypoints', () => {
  it('按编号拆要点', () => {
    expect(splitShortAnswerKeypoints('（1）循序渐进；（2）熟读精思\n3. 居敬持志')).toEqual(['循序渐进', '熟读精思', '居敬持志'])
  })

  it('一整句长答案按逗号切', () => {
    const points = splitShortAnswerKeypoints('马克思主义哲学提供理论基础，政治经济学是主体内容，科学社会主义指明目的和归宿。')
    expect(points).toHaveLength(3)
  })

  it('改写也能命中，完全没写到的不命中', () => {
    expect(keypointHit('熟读精思', '要熟读并且精思')).toBe(true)
    expect(keypointHit('政治经济学是主体内容', '主体内容是政治经济学')).toBe(true)
    expect(keypointHit('居敬持志', '循序渐进')).toBe(false)
  })

  it('按命中比例建议自评', () => {
    const points = gradeShortAnswerKeypoints('甲乙丙丁；戊己庚辛；子丑寅卯', '甲乙丙丁，戊己庚辛，子丑寅卯')
    expect(points.every((point) => point.hit)).toBe(true)
    expect(suggestSelfRating(points)).toBe('remembered')
    expect(suggestSelfRating(gradeShortAnswerKeypoints('甲乙丙丁；戊己庚辛；子丑寅卯', '不知道'))).toBe('forgot')
  })
})
