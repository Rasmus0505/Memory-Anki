import { expect, test } from './fixtures'

const catalog = {
  subjects: [{ id: 1, name: '教育史' }],
  chapters: [{ id: 1, name: '先秦', subject_id: 1, parent_id: null }],
  palaces: [1, 2].map(id => ({ id, title: id === 1 ? '孔子' : '孟子', subject_ids: [1], chapter_ids: [1], primary_chapter_id: 1, due: id === 1, wrong: id === 2 })),
}

test('export workbench: chapter, presets, full copy, file and mobile navigation', async ({ page }, testInfo) => {
  const requests: Record<string, any>[] = []
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => { (window as unknown as { exportCopy: string }).exportCopy = text } } })
  })
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname
    let json: unknown = { items: [] }
    if (path.endsWith('/produce/export-catalog')) json = catalog
    if (path.endsWith('/produce/export-bundle')) {
      const request = route.request().postDataJSON()
      requests.push(request)
      const full = request.response_mode === 'full'
      json = { content: full ? '完整导图和题目' : '截断预览', stats: { chapter_count: 1, palace_count: request.scope.palace_ids.length, unit_count: 3, question_count: request.content.questions.enabled ? 4 : 0, char_count: 42000, estimated_tokens: 16000 }, truncated: !full, notices: [], suggested_filename: `教育史-先秦-20261128.${request.format === 'json' ? 'json' : 'md'}` }
    }
    await route.fulfill({ json })
  })
  await page.goto('/export')
  await expect(page.getByRole('heading', { name: '复制导出', exact: true })).toBeVisible()
  await page.getByRole('checkbox', { name: '选择先秦', exact: true }).click()
  await expect(page.getByText('截断预览', { exact: true })).toBeVisible()
  await expect(page.getByText('1 章 · 2 座宫殿 · 3 个复习单元 · 4 道题目')).toBeVisible()
  await expect(page.getByRole('checkbox', { name: '选择教育史', exact: true })).toBeChecked()
  await page.getByRole('button', { name: '一键复制到剪贴板' }).click()
  await expect.poll(() => page.evaluate(() => (window as unknown as { exportCopy?: string }).exportCopy)).toBe('完整导图和题目')
  expect(requests.at(-1)?.response_mode).toBe('full')
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: '下载为文件', exact: true }).click()
  expect((await downloadPromise).suggestedFilename()).toBe('教育史-先秦-20261128.md')
  await page.getByRole('button', { name: '仅待复习 / 薄弱导图速览' }).click()
  await expect.poll(() => requests.at(-1)?.filters.review_states).toEqual(['due', 'weak'])
  expect(requests.at(-1)?.content.questions.enabled).toBe(false)
  await page.getByRole('button', { name: '清空', exact: true }).click()
  await expect(page.getByText('先选择学科、章节或宫殿')).toBeVisible()
  if (testInfo.project.name.startsWith('mobile')) {
    await page.getByTestId('mobile-nav-more').click()
    await expect(page.getByRole('navigation', { name: '更多入口列表' }).getByRole('link', { name: '复制导出', exact: true })).toBeVisible()
    await page.keyboard.press('Escape')
  } else {
    await page.keyboard.press('Control+k')
    await expect(page.getByRole('option', { name: /复制导出/ })).toHaveCount(1)
    await page.keyboard.press('Escape')
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  expect(errors).toEqual([])
  await page.screenshot({ path: testInfo.outputPath('export-workbench.png'), fullPage: true })
})
