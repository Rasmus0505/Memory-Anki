import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { AiAnswer } from './QuizAiMessageView'

const ANSWER = `::: 结论
本题选 **D**：1932 年整顿中学，把普通教育与职业教育分开。
:::

::: 选项
- A｜✗｜1922 年的做法，不是 1932 年
- D｜✓｜1932 年改为普通中学与职业学校分设
:::

::: 表格
| 学制 | 年份 | 特征 |
|---|---|---|
| 壬寅 | 1902 | 颁布未实行 |
| 癸卯 | 1904 | 首次实行 |
:::

::: 时间线
- 1902｜壬寅学制｜颁布未实行
- 1922｜壬戌学制｜六三三
:::

::: 要点
- 先看年份
- 再看结构
:::

::: 对比
- **壬寅**：未实行 ｜ **癸卯**：首次实行
:::

::: 口诀
壬寅“颁了没办”
:::`

describe('AiAnswer', () => {
  it('renders each block type with its own layout', () => {
    const { container } = render(<AiAnswer text={ANSWER} />)
    const kinds = Array.from(container.querySelectorAll('[data-block]')).map((el) => el.getAttribute('data-block'))
    expect(kinds).toEqual(['conclusion', 'options', 'table', 'timeline', 'points', 'compare', 'mnemonic'])
    expect(container.querySelectorAll('table tbody tr')).toHaveLength(2)
    expect(screen.getByLabelText('正确')).toBeTruthy()
    expect(screen.getByLabelText('错误')).toBeTruthy()
    expect(container.querySelectorAll('ol li').length).toBeGreaterThanOrEqual(4)
  })

  it('keeps showing a half-written table as readable text while streaming', () => {
    const { container } = render(<AiAnswer streaming text={'::: 表格\n| 学制 | 年份 |\n|---|'} />)
    expect(container.querySelector('[data-block="table"]')).toBeTruthy()
    expect(container.textContent).toContain('学制')
  })
})
