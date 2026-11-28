import { fireEvent, render as renderComponent, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import type { ReactElement } from 'react'

const render = (element: ReactElement) => renderComponent(element, { wrapper: MemoryRouter })
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { QuizCopyQuestionsMenu } from './QuizCopyQuestionsMenu'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import { toast } from '@/shared/feedback/toast'
import { WRONG_QUESTIONS_ATTACK_PROMPT, resolveAttackBindings } from './exportWrongQuestionsText'

const { getBindings, getQuestions } = vi.hoisted(() => ({ getBindings: vi.fn(), getQuestions: vi.fn() }))
vi.mock('@/modules/quiz/public', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/modules/quiz/public')>(),
  listQuestionNodeBindingsApi: getBindings,
  getPalaceQuizQuestionsApi: getQuestions,
}))
const getEditor = vi.fn()
vi.mock('@/modules/content/public', () => ({ getPalaceEditorApi: (...args: unknown[]) => getEditor(...args) }))
vi.mock('@/shared/feedback/toast', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }))

const question = (id: number, palaceId: number) => ({
  id, palace_id: palaceId, stem: `题目${id}`, question_type: 'multiple_choice',
  options: [{ id: 'A', text: '选项' }], answer_payload: { correct_option_id: 'A' }, analysis: '解析',
}) as PalaceQuizQuestion

const questions = [question(1, 1), question(2, 2)]

describe('题目复制菜单', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getEditor.mockImplementation(async (id: number) => ({
      palace: { title: `宫殿${id}` }, editor_doc: { root: { data: { uid: `root-${id}`, text: `导图${id}` }, children: [
        { data: { uid: `node-${id}`, text: `知识点${id}` } },
        { data: { memoryAnkiId: `empty-${id}`, text: '' }, children: [{ data: { uid: `sibling-${id}`, text: '兄弟节点', note: '完整备注' } }] },
      ] } },
    }))
    getBindings.mockImplementation(async (id: number) => ({ items: [{ question_id: id, palace_id: id, node_uid: `node-${id}` }] }))
    getQuestions.mockResolvedValue({ items: [question(999, 1)] })
  })

  it('固定 prompt 逐字保留段落和 JSON 示例', () => {
    expect(WRONG_QUESTIONS_ATTACK_PROMPT).toBe([
      '你是一位拥有 15 年命题经验的中国教育学考研（333 教育综合 / 311 教育学专业基础）核心命题专家。',
      '下方提供了我当前正在复习的一座「完整知识思维导图」以及我刚刚做错的「错题与错选记录」。',
      '',
      '请你针对我的每一道错题，生成 1~2 道高质量的【攻坚变式选择题】（以单选为主，必要时可出多选），帮我彻底打穿薄弱点。',
      '',
      '【严苛命题铁律】',
      '1. 严禁出低智送分题：禁止直接照抄导图原文抠字填空（如“XXX 的定义是什么”）。',
      '2. 锚定整图制造高混淆干扰项：必须通读下方完整思维导图，刻意抽取同一导图中的【兄弟节点、相近人物、易混流派或对立观点】作为错误干扰项，精准复现考研真题的挖坑方式。',
      '3. 强制考研真题题型变形：优先采用【教育教学情境案例应用题】、【古文/原著经典引文理解题】、【因果/历史背景反向推理题】或【双概念对比辨析题】。',
      '4. 精准狙击我的错因：重点看我“刚才选错的选项”，专门针对我混淆的两个知识点进行区分命题，并在解析里用一句话点破“为什么选错的那个不是正确答案”。',
      '5. 严格遵守输出格式：只输出一个合法的 JSON 数组（可用 ```json 包裹），不要输出任何额外寒暄文字。`target_node_id` 和 `derived_from_question_id` 必须原样抄自下方错题数据，绝不可篡改或编造。',
      '',
      '【目标 JSON 数组格式】',
      '[',
      '  {',
      '    "target_node_id": "原错题绑定的 node_id（原样抄写）",',
      '    "derived_from_question_id": "原错题的 original_question_id（原样抄写）",',
      '    "question_type": "single_choice",',
      '    "stem": "题干正文（清晰完整，不带冗余出处前缀）",',
      '    "options": [',
      '      { "key": "A", "text": "选项 A 内容" },',
      '      { "key": "B", "text": "选项 B 内容" },',
      '      { "key": "C", "text": "选项 C 内容" },',
      '      { "key": "D", "text": "选项 D 内容" }',
      '    ],',
      '    "answer": ["B"],',
      '    "explanation": "【考点定位】... 【错因拆解】... 【干扰项排除】..."',
      '  }',
      ']',
    ].join('\n'))
  })

  it('多绑定选择按宫殿和真实节点 ID 稳定排序，缺少宫殿时明确失败', () => {
    const bindings = [
      { question_id: 1, palace_id: 2, node_uid: 'a' },
      { question_id: 1, palace_id: 1, node_uid: 'z' },
      { question_id: 1, palace_id: 1, node_uid: 'a' },
    ]
    expect(resolveAttackBindings(questions[0], bindings)).toEqual([
      { palaceId: 1, nodeId: 'a' }, { palaceId: 1, nodeId: 'z' }, { palaceId: 2, nodeId: 'a' },
    ])
    expect(resolveAttackBindings(questions[0], [...bindings].reverse())).toEqual(resolveAttackBindings(questions[0], bindings))
    const noPalace = { ...questions[0], palace_id: null }
    expect(resolveAttackBindings(noPalace, [{ question_id: 1, node_uid: 'real-id' }], 3))
      .toEqual([{ palaceId: 3, nodeId: 'real-id' }])
    expect(() => resolveAttackBindings(noPalace, [{ question_id: 1, node_uid: 'real-id' }])).toThrow('无法确定绑定宫殿')
  })

  it('默认只复制本题，可附带各宫殿导图与答题信息', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.assign(navigator, { clipboard: { writeText } })
    render(<QuizCopyQuestionsMenu questions={questions} currentQuestion={questions[1]} wrongQuestions={[questions[0]]} questionStates={{ 1: { resolved: true, correct: false, selectedOptionId: 'A' } }} fallbackPalaceId={1} />)
    fireEvent.keyDown(screen.getByRole('button', { name: '复制题目' }), { key: ' ' })
    expect(screen.getByRole('menuitemcheckbox', { name: '附带导图' }).getAttribute('aria-checked')).toBe('false')
    fireEvent.click(screen.getByRole('menuitem', { name: '导出本题' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1))
    expect(writeText.mock.calls[0][0]).toContain('题目2')
    expect(writeText.mock.calls[0][0]).not.toContain('题目1')
    expect(getEditor).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.getByRole('button', { name: '复制题目' }).hasAttribute('disabled')).toBe(false))
    fireEvent.keyDown(screen.getByRole('button', { name: '复制题目' }), { key: ' ' })
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: '附带导图' }))
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: '答题信息' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '导出全部题' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(2))
    expect(writeText.mock.calls[1][0]).toContain('导图1')
    expect(writeText.mock.calls[1][0]).toContain('导图2')
    expect(writeText.mock.calls[1][0]).toContain('作答情况：答错\n   我的答案：A. 选项')
    expect(writeText.mock.calls[1][0]).toContain('作答情况：未作答')
  })

  it('第一项复制当前窗口错题的完整攻坚包，不加载整库或使用来源题号和历史错误', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.assign(navigator, { clipboard: { writeText } })
    const wrong = { ...question(1, 1), origin_question_id: 88, incorrect_count: 99,
      options: [{ id: 'A', text: '正确选项' }, { id: 'B', text: '当次错选' }, { id: 'C', text: '历史干扰' }],
    }
    getBindings.mockResolvedValue({ items: [
      { question_id: 1, target_palace_id: 2, node_uid: 'node-2' },
      { question_id: 1, palace_id: 1, node_uid: 'node-1' },
    ] })
    render(<QuizCopyQuestionsMenu questions={[wrong, questions[1]]} currentQuestion={questions[1]} wrongQuestions={[wrong]} questionStates={{ 1: { resolved: true, correct: false, selectedOptionId: 'B' } }} fallbackPalaceId={1} />)
    fireEvent.keyDown(screen.getByRole('button', { name: '复制题目' }), { key: ' ' })
    expect(screen.getAllByRole('menuitem')[0].textContent).toBe('复制错题攻坚包（给外部 AI）')
    fireEvent.click(screen.getByRole('menuitem', { name: '复制错题攻坚包（给外部 AI）' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1))
    const text = writeText.mock.calls[0][0] as string
    expect(text.startsWith(`${WRONG_QUESTIONS_ATTACK_PROMPT}\n\n【完整知识思维导图】`)).toBe(true)
    expect(text).toContain('original_question_id: 1\ntarget_node_id: node-1\ntarget_node_name: "知识点1"')
    expect(text).not.toContain('original_question_id: 88')
    expect(text).toContain('"palace_id":2,"node_id":"node-2","node_name":"知识点2"')
    expect(text).toContain('作答情况：答错\n   我的答案：B. 当次错选')
    expect(text).toContain('答案：A')
    expect(text).toContain('解析：解析')
    expect(text).toContain('C. 历史干扰')
    expect(text).toContain('  -  [node_id: empty-2]\n    - 兄弟节点 [node_id: sibling-2]')
    expect(text).toContain('完整备注')
    expect(text).not.toContain('题目2')
    expect(text).not.toContain('题目999')
    expect(getBindings).toHaveBeenCalledExactlyOnceWith(1)
    expect(getEditor.mock.calls).toEqual([[1], [2]])
    expect(getQuestions).not.toHaveBeenCalled()
  })

  it('导出全部窗口错题及当次多选，只读取一次共用宫殿', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.assign(navigator, { clipboard: { writeText } })
    const wrong = [question(1, 1), { ...question(2, 1), options: [{ id: 'A', text: '甲' }, { id: 'B', text: '乙' }] }]
    getBindings.mockImplementation(async (id: number) => ({ items: [{ question_id: id, palace_id: 1, node_uid: 'node-1' }] }))
    render(<QuizCopyQuestionsMenu questions={wrong} currentQuestion={wrong[0]} wrongQuestions={wrong} questionStates={{ 1: { resolved: true, correct: false, selectedOptionId: 'A' }, 2: { resolved: true, correct: false, selectedOptionIds: ['A', 'B'] } }} fallbackPalaceId={1} />)
    fireEvent.keyDown(screen.getByRole('button', { name: '复制题目' }), { key: ' ' })
    fireEvent.click(screen.getByRole('menuitem', { name: '复制错题攻坚包（给外部 AI）' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1))
    expect(writeText.mock.calls[0][0]).toContain('original_question_id: 1')
    expect(writeText.mock.calls[0][0]).toContain('original_question_id: 2')
    expect(writeText.mock.calls[0][0]).toContain('我的答案：A. 甲；B. 乙')
    expect(getEditor).toHaveBeenCalledExactlyOnceWith(1)
    expect(getBindings.mock.calls).toEqual([[1], [2]])
    expect(getQuestions).not.toHaveBeenCalled()
  })

  it('没有窗口错题则说明并复制本题，只使用传入的当次 state', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.assign(navigator, { clipboard: { writeText } })
    const current = { ...question(2, 2), incorrect_count: 100 }
    render(<QuizCopyQuestionsMenu questions={questions} currentQuestion={current} wrongQuestions={[]} questionStates={{}} fallbackPalaceId={1} />)
    fireEvent.keyDown(screen.getByRole('button', { name: '复制题目' }), { key: ' ' })
    fireEvent.click(screen.getByRole('menuitem', { name: '复制错题攻坚包（给外部 AI）' }))
    expect(toast.info).toHaveBeenCalledWith('当前窗口没有错题，将复制本题的攻坚包。')
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1))
    expect(writeText.mock.calls[0][0]).toContain('original_question_id: 2')
    expect(writeText.mock.calls[0][0]).toContain('作答情况：未作答')
    expect(writeText.mock.calls[0][0]).not.toContain('作答情况：答错')
    expect(getBindings).toHaveBeenCalledExactlyOnceWith(2)
  })

  it.each(['宫殿失败', '绑定失败', '无绑定', '绑定无ID', '节点不存在', '导图无ID', '无导图'])('攻坚包遇到%s时失败且不写入剪贴板', async (failure) => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.assign(navigator, { clipboard: { writeText } })
    if (failure === '宫殿失败') getEditor.mockRejectedValue(new Error('读取失败'))
    if (failure === '绑定失败') getBindings.mockRejectedValue(new Error('绑定失败'))
    if (failure === '无绑定') getBindings.mockResolvedValue({ items: [] })
    if (failure === '绑定无ID') getBindings.mockResolvedValue({ items: [{ question_id: 1, palace_id: 1, node_uid: '' }] })
    if (failure === '节点不存在') getBindings.mockResolvedValue({ items: [{ question_id: 1, palace_id: 1, node_uid: 'missing' }] })
    if (failure === '导图无ID') getEditor.mockResolvedValue({ editor_doc: { root: { data: { uid: 'node-1' }, children: [{ data: {} }] } } })
    if (failure === '无导图') getEditor.mockResolvedValue({ editor_doc: null })
    render(<QuizCopyQuestionsMenu questions={questions} currentQuestion={questions[0]} wrongQuestions={[questions[0]]} questionStates={{ 1: { resolved: true, correct: false, selectedOptionId: 'A' } }} fallbackPalaceId={1} />)
    fireEvent.keyDown(screen.getByRole('button', { name: '复制题目' }), { key: ' ' })
    fireEvent.click(screen.getByRole('menuitem', { name: '复制错题攻坚包（给外部 AI）' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalled())
    expect(writeText).not.toHaveBeenCalled()
    expect(toast.success).not.toHaveBeenCalled()
    expect(getQuestions).not.toHaveBeenCalled()
  })

  it('普通完整宫殿菜单仍复制整库并在部分宫殿失败时警告', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.assign(navigator, { clipboard: { writeText } })
    getEditor.mockImplementation(async (id: number) => {
      if (id === 2) throw new Error('失败')
      return { palace: { title: '宫殿1' }, editor_doc: { root: { data: { text: '普通导图' } } } }
    })
    render(<QuizCopyQuestionsMenu questions={questions} currentQuestion={questions[0]} wrongQuestions={questions} questionStates={{}} fallbackPalaceId={1} />)
    fireEvent.keyDown(screen.getByRole('button', { name: '复制题目' }), { key: ' ' })
    fireEvent.click(screen.getByRole('menuitem', { name: '错题 + 完整宫殿' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1))
    expect(writeText.mock.calls[0][0]).toContain('题目999')
    expect(writeText.mock.calls[0][0]).toContain('普通导图')
    expect(toast.warning).toHaveBeenCalledWith('已复制 2 道错题；有 1 个宫殿的资料没取到。')
    expect(getBindings).not.toHaveBeenCalled()
  })

  it('导图读取失败时不写入不完整内容', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.assign(navigator, { clipboard: { writeText } })
    getEditor.mockRejectedValue(new Error('读取失败'))
    const { toast } = await import('@/shared/feedback/toast')
    render(<QuizCopyQuestionsMenu questions={questions} currentQuestion={questions[0]} wrongQuestions={[]} questionStates={{ 1: { resolved: true, correct: false, selectedOptionId: 'A' } }} fallbackPalaceId={1} />)
    fireEvent.keyDown(screen.getByRole('button', { name: '复制题目' }), { key: ' ' })
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: '附带导图' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '导出本题' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('读取失败'))
    expect(writeText).not.toHaveBeenCalled()
  })
})
