import { expect, test } from './fixtures'

test('loads the app shell and primary navigation', async ({ page }) => {
  await page.goto('/palaces')

  const mobile = (page.viewportSize()?.width ?? 1280) < 768
  await expect(page.getByRole('link', { name: '刷题流', exact: true }).first()).toHaveAttribute(
    'href',
    '/freestyle/quiz',
  )
  await expect(page.getByRole('link', { name: '思维导图', exact: true }).first()).toHaveAttribute(
    'href',
    '/freestyle',
  )
  await expect(page.getByRole('link', { name: '知识', exact: true }).first()).toHaveAttribute(
    'href',
    '/palaces',
  )
  await expect(page.getByRole('link', { name: '进度', exact: true })).toHaveCount(0)
  await expect(page.getByRole('link', { name: '随心 2', exact: true })).toHaveCount(0)
  if (mobile) {
    await expect(page.getByRole('link', { name: '英语', exact: true }).first()).toHaveAttribute(
      'href',
      '/english/listening',
    )
    await expect(page.getByRole('button', { name: '更多', exact: true })).toBeVisible()
    return
  }
  await expect(page.getByRole('link', { name: '创建', exact: true }).first()).toHaveAttribute(
    'href',
    '/palaces/new',
  )
})

test('redirects retired progress and dashboard bookmarks cleanly', async ({ page }) => {
  await page.goto('/dashboard')
  await expect(page).toHaveURL(/\/freestyle\/quiz/)

  await page.goto('/today')
  await expect(page).toHaveURL(/\/freestyle\/quiz/)

  await page.goto('/exam')
  await expect(page).toHaveURL(/\/profile/)
})

test('redirects the retired /freestyle-2 bookmark to card flow', async ({ page }) => {
  await page.goto('/freestyle-2')
  await expect(page).toHaveURL(/\/freestyle(\?|$)/)
  await expect(page.getByRole('link', { name: '随心 2', exact: true })).toHaveCount(0)
})

test('command palette opens card flow even when APIs are offline', async ({ page }) => {
  await page.goto('/palaces')
  await expect(page.getByRole('link', { name: '知识', exact: true }).first()).toBeVisible()
  await page.evaluate(() => {
    const active = document.activeElement
    if (active instanceof HTMLElement) active.blur()
  })
  await page.keyboard.press('Control+k')
  const palette = page.getByRole('dialog', { name: '命令面板' })
  await expect(palette).toBeVisible()
  await palette.getByText('开始思维导图复习', { exact: true }).click()
  await expect(page).toHaveURL(/\/freestyle(\?|$)/)
  await expect(palette).toBeHidden()
})
