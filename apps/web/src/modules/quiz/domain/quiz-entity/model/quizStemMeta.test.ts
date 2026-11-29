import { describe, expect, it } from 'vitest'
import { splitQuizStemMeta } from './quizStemMeta'

describe('splitQuizStemMeta', () => {
  it('extracts a single leading bracketed metadata tag', () => {
    expect(splitQuizStemMeta('【丹丹老师｜自命题】以下关于西周时期的辟雍建制，说法正确的有（）')).toEqual({
      metaTags: ['【丹丹老师｜自命题】'],
      body: '以下关于西周时期的辟雍建制，说法正确的有（）',
    })
  })

  it('extracts multiple consecutive leading tags and trims leading space before body', () => {
    expect(
      splitQuizStemMeta('【冬青老师｜333选择题｜2027版】【丹丹老师｜自命题】 某题干内容'),
    ).toEqual({
      metaTags: ['【冬青老师｜333选择题｜2027版】', '【丹丹老师｜自命题】'],
      body: '某题干内容',
    })
  })

  it('keeps stems without leading bracketed tags unchanged', () => {
    expect(splitQuizStemMeta('以下说法中【错误】的是（）')).toEqual({
      metaTags: [],
      body: '以下说法中【错误】的是（）',
    })
  })

  it('does not hide the entire stem when there is no remaining body text', () => {
    expect(splitQuizStemMeta('【丹丹老师｜自命题】')).toEqual({
      metaTags: [],
      body: '【丹丹老师｜自命题】',
    })
  })
})
