import { expect, test } from './fixtures'
import { DEFAULT_FREESTYLE_FEED_CONFIG } from '../src/modules/practice/domain/feedConfig'

const questions = [1, 2, 3, 4, 5, 6, 7].map((id) => ({
  id, palace_id: 1, question_type: 'multiple_choice', stem: `测试题 ${id}`,
  options: [{ id: 'A', text: '正确选项' }, { id: 'B', text: '干扰选项' }],
  answer_payload: { correct_option_id: 'A' }, analysis: '测试解析',
  correct_count: 0, incorrect_count: 0, attempt_count: 0,
}))
const cards = ['a', 'b'].map((id) => ({
  id: `review_unit:${id}:r1`, type: 'mindmap_branch', content_type: 'mindmap_branch',
  palace_id: 1, palace_title: '测试宫殿', unit_id: id, unit_revision: 1,
  anchor_uid: id, node_uids: [id], node_count: 1,
  context_path: [{ uid: 'root', text: '测试宫殿' }, { uid: id, text: `单元 ${id}` }],
}))
const editorDoc = { root: { data: { uid: 'root', text: '测试宫殿' }, children: ['a', 'b'].map((id) => ({ data: { uid: id, text: `单元 ${id}` }, children: [] })) } }
const bindings = questions.map((question) => ({ question_id: question.id, palace_id: 1, node_uid: question.id <= 3 ? 'a' : 'b', node_text: question.id <= 3 ? '单元 a' : '单元 b' }))

for (const stateKind of ['answered', 'empty'] as const) {
  test(`quiz page ${stateKind}: shared round, rating preview and attack export`, async ({ page }, testInfo) => {
    const states = stateKind === 'answered' ? Object.fromEntries([1, 2, 3, 4, 5].map((id) => [String(id), { resolved: true, correct: id !== 1, selectedOptionId: id === 1 ? 'B' : 'A', selectedOptionIds: [id === 1 ? 'B' : 'A'] }])) : {}
    const config = { ...DEFAULT_FREESTYLE_FEED_CONFIG, overlay_quiz_setup_done: true }
    const round = {
      round_id: 'quiz-test', workspace: 'primary', scope_key: 'test', status: 'active',
      version: 1, plan_version: 1, config, current_card_id: cards[0].id,
      plan: {
        original_cards: cards.map((card) => ({ ...card, card_id: card.id, kind: 'mindmap_branch', label: card.context_path[1].text })),
        presented_ids: cards.map((card) => card.id), current_card_id: cards[0].id, current_index: 0,
        completed_ids: [] as string[], excluded_ids: [], compressed_ids: [], occurrences: [], encounters: {}, wrong_unit_ids: [],
        overlay_quiz: { question_ids: questions.map((question) => question.id), current_index: 0, completed_ids: Object.keys(states).map(Number), states, quiz_scope: 'cross_palace_random', seed: 1, scope_signature: 'test', limit_reached: false, candidate_count: 7, kind_counts: { objective: 7, subjective: 0 }, question_palace_ids: Object.fromEntries(questions.map((question) => [String(question.id), 1])) },
      },
    }
    const ratings: Record<string, unknown>[] = []
    const mutations: string[] = []
    await page.addInitScript(({ config }) => {
      localStorage.setItem('memory-anki.freestyle.feed-config.v2', JSON.stringify(config))
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => { (window as unknown as { copied: string }).copied = text } } })
    }, { config })
    await page.route('**/api/**', async (route) => {
      const path = new URL(route.request().url()).pathname
      const body = route.request().method() === 'GET' ? {} : route.request().postDataJSON() ?? {}
      let json: unknown = { items: [] }
      if (path.endsWith('/profile/client-preferences')) json = { items: {} }
      else if (path.endsWith('/freestyle/overview')) json = { round: null, today: {}, yesterday: {}, next_reviews: [] }
      else if (path.endsWith('/editor')) json = { palace: { id: 1, title: '测试宫殿' }, editor_doc: editorDoc }
      else if (path.endsWith('/quiz-node-bindings') || path.endsWith('/node-bindings')) json = { items: bindings }
      else if (path.endsWith('/unit-pass-states')) json = { items: cards.map((card) => ({ unit_id: card.unit_id, node_uids: card.node_uids, anchor_uid: card.anchor_uid, unit_kind: 'marked', passed: false })) }
      else if (path.endsWith('/palace-quiz-questions/by-ids')) json = { items: questions, item_count: questions.length }
      else if (path.endsWith('/freestyle/queue/build')) json = { cards, config, round_id: round.round_id, round_meta: {}, phase_stats: {}, counts: {} }
      else if (path.includes('/review/units/') && path.endsWith('/sessions')) {
        const unitId = path.split('/').at(-2)!
        json = { item: { id: `session-${unitId}`, palace_id: 1, status: 'active', palace: { id: 1, title: '测试宫殿', editor_doc: editorDoc }, units: [{ id: unitId, revision: 1, anchor_uid: unitId, node_uids: [unitId], encounter: { id: body.encounter_id || `enc-${unitId}`, round_id: round.round_id, status: 'open' } }] } }
      } else if (path.endsWith('/ratings/batch')) {
        const items = (body.items ?? []) as Record<string, unknown>[]
        const results = items.map((entry) => {
          ratings.push(entry)
          mutations.push(String(entry.operation_id ?? ''))
          round.version += 1
          round.plan_version = round.version
          round.plan.completed_ids.push(String(entry.card_id))
          return { operation_id: entry.operation_id, study_session_id: entry.study_session_id, encounter_id: entry.encounter_id, unit: { id: entry.unit_id, revision: 1 }, rating: entry.rating, passed: Number(entry.rating) >= 2, retry_after_cards: 0, encounter: { id: entry.encounter_id, round_id: round.round_id, status: 'open', selected_rating: entry.rating, effective_operation_id: entry.operation_id, passed: Number(entry.rating) >= 2 } }
        })
        json = { round, items: results }
      } else if (path.endsWith('/ratings')) {
        ratings.push(body)
        mutations.push(route.request().headers()['x-memory-anki-mutation-id'])
        const cardId = body.card_id
        round.version += 1
        round.plan_version = round.version
        round.plan.completed_ids.push(cardId)
        json = { round, item: { operation_id: body.operation_id, study_session_id: body.study_session_id, encounter_id: body.encounter_id, unit: { id: body.unit_id, revision: 1 }, rating: body.rating, passed: body.rating >= 2, retry_after_cards: 0, encounter: { id: body.encounter_id, round_id: round.round_id, status: 'open', selected_rating: body.rating, effective_operation_id: body.operation_id, passed: body.rating >= 2 } } }
      } else if (path.includes('/freestyle/rounds/')) {
        if (path.endsWith('/overlay-quiz/progress')) Object.assign(round.plan.overlay_quiz, body)
        json = round
      }
      await route.fulfill({ json })
    })
    await page.goto('/freestyle/quiz')
    await expect(page.getByRole('heading', { name: '刷题流', exact: true })).toBeVisible()
    await expect(page.getByTestId('freestyle-start-overview')).toHaveCount(0)
    await expect(page.getByTestId('freestyle-scope-quiz-dialog')).toHaveCount(0)
    await expect(page.getByRole('button', { name: '复制题目', exact: true })).toBeEnabled()
    await page.screenshot({ path: testInfo.outputPath('quiz-page.png'), fullPage: true })
    const sync = page.getByRole('button', { name: /写入排期/ })
    if (stateKind === 'empty') {
      await expect(sync).toHaveCount(0)
      return
    }
    await expect(sync).toBeEnabled()
    await sync.click()
    const preview = page.getByRole('dialog', { name: /同步评分|写入排期/ })
    await expect(preview.getByLabel('同步 单元 a')).toBeChecked()
    await expect(preview.getByLabel('同步 单元 b')).not.toBeChecked()
    await expect(preview.getByLabel('单元 a 建议评分')).toHaveValue('2')
    await expect(preview.getByText('2/4 未答完 (2/4)')).toBeVisible()
    await preview.getByRole('checkbox', { name: '三档模式（默认）' }).check()
    await expect(preview.getByLabel('单元 a 建议评分')).toHaveValue('1')
    await preview.getByRole('button', { name: '确认同步 1 个单元' }).click()
    await expect(page.getByText('已同步 1 个复习单元评分（0 记得 · 0 困难 · 1 忘记）')).toBeVisible()
    expect(ratings).toHaveLength(1)
    expect(ratings[0].unit_id).toBe('a')
    expect(ratings[0].rating).toBe(1)
    expect(mutations[0]).toBe(ratings[0].operation_id)
    await page.getByRole('button', { name: '复制题目', exact: true }).click()
    await page.getByRole('menuitem', { name: '复制错题攻坚包…', exact: true }).click()
    await page.getByRole('button', { name: /复制攻坚包/ }).click()
    await expect.poll(() => page.evaluate(() => (window as unknown as { copied?: string }).copied ?? '')).toContain('original_question_id: 1')
    const copied = await page.evaluate(() => (window as unknown as { copied: string }).copied)
    expect(copied).toContain('target_node_id: a')
    expect(copied).toContain('我的答案：B. 干扰选项')
    await page.reload()
    await expect(page.getByRole('heading', { name: '刷题流', exact: true })).toBeVisible()
    await expect(page.getByText(/已答 5/).first()).toBeVisible()
  })
}

test('quiz page auto rating toggle syncs eligible units automatically', async ({ page }) => {
  const states = Object.fromEntries([1, 2, 3].map((id) => [
    String(id),
    { resolved: true, correct: id !== 1, selectedOptionId: id === 1 ? 'B' : 'A', selectedOptionIds: [id === 1 ? 'B' : 'A'] },
  ]))
  const config = { ...DEFAULT_FREESTYLE_FEED_CONFIG, overlay_quiz_setup_done: true }
  const round = {
    round_id: 'quiz-auto-test', workspace: 'primary', scope_key: 'test', status: 'active',
    version: 1, plan_version: 1, config, current_card_id: cards[0].id,
    plan: {
      original_cards: cards.map((card) => ({ ...card, card_id: card.id, kind: 'mindmap_branch', label: card.context_path[1].text })),
      presented_ids: cards.map((card) => card.id), current_card_id: cards[0].id, current_index: 0,
      completed_ids: [] as string[], excluded_ids: [], compressed_ids: [], occurrences: [], encounters: {}, wrong_unit_ids: [],
      overlay_quiz: { question_ids: questions.map((question) => question.id), current_index: 0, completed_ids: [1, 2, 3], states, quiz_scope: 'cross_palace_random', seed: 1, scope_signature: 'test', limit_reached: false, candidate_count: 7, kind_counts: { objective: 7, subjective: 0 }, question_palace_ids: Object.fromEntries(questions.map((question) => [String(question.id), 1])) },
    },
  }
  const ratings: Record<string, unknown>[] = []
  let savedPrefs: Record<string, unknown> = {}
  await page.addInitScript(({ config }) => {
    localStorage.setItem('memory-anki.freestyle.feed-config.v2', JSON.stringify(config))
  }, { config })
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    const method = route.request().method()
    const body = method === 'GET' ? {} : route.request().postDataJSON() ?? {}
    let json: unknown = { items: [] }
    if (path.endsWith('/profile/client-preferences')) {
      if (method === 'PUT') savedPrefs = { ...savedPrefs, ...body }
      json = { items: savedPrefs }
    } else if (path.endsWith('/freestyle/overview')) json = { round: null, today: {}, yesterday: {}, next_reviews: [] }
    else if (path.endsWith('/editor')) json = { palace: { id: 1, title: '测试宫殿' }, editor_doc: editorDoc }
    else if (path.endsWith('/quiz-node-bindings') || path.endsWith('/node-bindings')) json = { items: bindings }
    else if (path.endsWith('/unit-pass-states')) json = { items: cards.map((card) => ({ unit_id: card.unit_id, node_uids: card.node_uids, anchor_uid: card.anchor_uid, unit_kind: 'marked', passed: false })) }
    else if (path.endsWith('/palace-quiz-questions/by-ids')) json = { items: questions, item_count: questions.length }
    else if (path.endsWith('/freestyle/queue/build')) json = { cards, config, round_id: round.round_id, round_meta: {}, phase_stats: {}, counts: {} }
    else if (path.endsWith('/ratings/batch')) {
      const items = (body.items ?? []) as Record<string, unknown>[]
      const results = items.map((entry) => {
        ratings.push(entry)
        round.version += 1
        round.plan_version = round.version
        round.plan.completed_ids.push(String(entry.card_id))
        return { operation_id: entry.operation_id, study_session_id: 'session-auto', encounter_id: entry.encounter_id, unit: { id: entry.unit_id, revision: 1 }, rating: entry.rating, passed: Number(entry.rating) >= 2, retry_after_cards: 0, encounter: { id: entry.encounter_id, round_id: round.round_id, status: 'open', selected_rating: entry.rating, effective_operation_id: entry.operation_id, passed: Number(entry.rating) >= 2 } }
      })
      json = { round, items: results }
    } else if (path.endsWith('/ratings')) {
      ratings.push(body)
      round.version += 1
      round.plan_version = round.version
      round.plan.completed_ids.push(body.card_id)
      json = { round, item: { operation_id: body.operation_id, study_session_id: 'session-auto', encounter_id: body.encounter_id, unit: { id: body.unit_id, revision: 1 }, rating: body.rating, passed: body.rating >= 2, retry_after_cards: 0, encounter: { id: body.encounter_id, round_id: round.round_id, status: 'open', selected_rating: body.rating, effective_operation_id: body.operation_id, passed: body.rating >= 2 } } }
    } else if (path.includes('/freestyle/rounds/')) {
      if (path.endsWith('/overlay-quiz/progress')) Object.assign(round.plan.overlay_quiz, body)
      json = round
    }
    await route.fulfill({ json })
  })
  await page.goto('/freestyle/quiz')
  const autoToggle = page.getByRole('button', { name: '自动入排期', exact: true })
  await expect(autoToggle).toHaveAttribute('aria-pressed', 'false')
  await autoToggle.click()
  await expect(autoToggle).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => ratings.length).toBe(1)
  expect(ratings[0].unit_id).toBe('a')
  expect(ratings[0].rating).toBe(2)
  expect(savedPrefs.freestyle_quiz_rating_settings).toEqual({ auto_sync: true, strict: false })
})
