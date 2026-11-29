import {
  captureShortcutFromKeyboardEvent as captureKeyboardShortcut,
  cloneShortcutBinding,
  getShortcutLabel,
  getShortcutSignature,
  isShortcutBindingAllowed,
  isShortcutPressed,
  normalizeShortcutBindingValue,
  type ShortcutAllowOptions,
  type ShortcutBinding,
} from '@/shared/keyboard/shortcutBindings'

export type { ShortcutBinding }
export { getShortcutLabel, getShortcutSignature, isShortcutPressed }

export type QuizShortcutActionId =
  | 'previous_question'
  | 'next_question'
  | 'delete_question'
  | 'reset_answer'
  | 'previous_option'
  | 'next_option'
  | 'submit_choice'
  | 'toggle_mark'
  | 'select_option_1'
  | 'select_option_2'
  | 'select_option_3'
  | 'select_option_4'
  | 'select_option_a'
  | 'select_option_b'
  | 'select_option_c'
  | 'select_option_d'

export type QuizShortcutGroupId = 'navigate' | 'question' | 'option' | 'mark'

export interface QuizShortcutActionDefinition {
  id: QuizShortcutActionId
  group: QuizShortcutGroupId
  label: string
  description: string
  defaultBinding: ShortcutBinding | null
  /** Direct option select. Absent for navigation, submit, and mark. */
  optionIndex?: number
}

export type QuizShortcutMap = Record<QuizShortcutActionId, ShortcutBinding | null>

export const QUIZ_SHORTCUT_GROUPS: Array<{ id: QuizShortcutGroupId; label: string }> = [
  { id: 'navigate', label: '切题' },
  { id: 'question', label: '题目' },
  { id: 'option', label: '选项' },
  { id: 'mark', label: '标记' },
]

const QUIZ_SHORTCUT_ALLOW: ShortcutAllowOptions = {
  allowBareLetters: true,
  allowBareDigits: true,
  allowBareDeleteKeys: true,
}

function bare(code: string, key: string): ShortcutBinding {
  return { code, key, shift: false, ctrl: false, alt: false, meta: false }
}

/**
 * Space is the fixed 下一题 key in the answering window. Modifier chords stay
 * with the browser and with typing (Shift+Space is still a space character).
 */
export function isQuizSpaceKey(event: KeyboardEvent) {
  if (event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return false
  return event.code === 'Space' || event.key === ' ' || event.key === 'Spacebar'
}

export const QUIZ_SHORTCUT_ACTIONS: QuizShortcutActionDefinition[] = [
  {
    id: 'previous_question',
    group: 'navigate',
    label: '上一题',
    description: '切到当前列表的上一题。',
    defaultBinding: bare('ArrowLeft', 'arrowleft'),
  },
  {
    id: 'next_question',
    group: 'navigate',
    label: '下一题',
    description: '切到当前列表的下一题。空格是固定翻页键。',
    defaultBinding: bare('ArrowRight', 'arrowright'),
  },
  {
    id: 'delete_question',
    group: 'question',
    label: '删除本题',
    description: '打开删除确认，不会直接删除。输入框里仍然是退格。',
    defaultBinding: bare('Backspace', 'backspace'),
  },
  {
    id: 'reset_answer',
    group: 'question',
    label: '重新作答',
    description: '清空当前题的作答和草稿，不影响累计统计；输入框内保留文字撤销。',
    defaultBinding: { code: 'KeyZ', key: 'z', shift: false, ctrl: true, alt: false, meta: false },
  },
  {
    id: 'toggle_mark',
    group: 'mark',
    label: '标记 / 取消标记',
    description: '方向上键按一次切换标记，再按一次取消。按住不连切。',
    defaultBinding: bare('ArrowUp', 'arrowup'),
  },
  {
    id: 'previous_option',
    group: 'option',
    label: '上一选项',
    description: '默认未设置。方向上键用来切换标记，需要时再录一个键。',
    defaultBinding: null,
  },
  {
    id: 'next_option',
    group: 'option',
    label: '下一选项',
    description: '高亮下一个选项，到末尾后回到第一项。',
    defaultBinding: bare('ArrowDown', 'arrowdown'),
  },
  {
    id: 'submit_choice',
    group: 'option',
    label: '提交当前选项',
    description: '提交当前高亮的选项。答案出来后，同一按键切到下一题。未作答时，焦点在其他按钮上不触发。',
    defaultBinding: bare('Enter', 'enter'),
  },
  {
    id: 'select_option_1',
    group: 'option',
    label: '选第 1 项（A / 对）',
    description: '选择题选 A，判断题选「对」。',
    defaultBinding: bare('Digit1', '1'),
    optionIndex: 0,
  },
  {
    id: 'select_option_2',
    group: 'option',
    label: '选第 2 项（B / 错）',
    description: '选择题选 B，判断题选「错」。',
    defaultBinding: bare('Digit2', '2'),
    optionIndex: 1,
  },
  {
    id: 'select_option_3',
    group: 'option',
    label: '选第 3 项（C）',
    description: '选择题选 C。',
    defaultBinding: bare('Digit3', '3'),
    optionIndex: 2,
  },
  {
    id: 'select_option_4',
    group: 'option',
    label: '选第 4 项（D）',
    description: '选择题选 D。',
    defaultBinding: bare('Digit4', '4'),
    optionIndex: 3,
  },
  {
    id: 'select_option_a',
    group: 'option',
    label: '选 A',
    description: '直接提交第 1 个选项。',
    defaultBinding: bare('KeyA', 'a'),
    optionIndex: 0,
  },
  {
    id: 'select_option_b',
    group: 'option',
    label: '选 B',
    description: '直接提交第 2 个选项。',
    defaultBinding: bare('KeyB', 'b'),
    optionIndex: 1,
  },
  {
    id: 'select_option_c',
    group: 'option',
    label: '选 C',
    description: '直接提交第 3 个选项。',
    defaultBinding: bare('KeyC', 'c'),
    optionIndex: 2,
  },
  {
    id: 'select_option_d',
    group: 'option',
    label: '选 D',
    description: '直接提交第 4 个选项。',
    defaultBinding: bare('KeyD', 'd'),
    optionIndex: 3,
  },
]

export const DEFAULT_QUIZ_SHORTCUTS: QuizShortcutMap = QUIZ_SHORTCUT_ACTIONS.reduce(
  (acc, action) => {
    acc[action.id] = action.defaultBinding ? cloneShortcutBinding(action.defaultBinding) : null
    return acc
  },
  {} as QuizShortcutMap,
)

const FRIENDLY_LABELS: Record<string, string> = {
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
}

export function formatQuizShortcutLabel(bindingValue: unknown) {
  const label = getShortcutLabel(bindingValue)
  if (label === '未设置') return label
  return FRIENDLY_LABELS[label] ?? label
}

export function captureQuizShortcutFromKeyboardEvent(event: KeyboardEvent) {
  return captureKeyboardShortcut(
    event,
    {
      escapeReserved: 'Esc 需要保留给关闭弹窗。',
      tabReserved: 'Tab 需要保留给焦点切换。',
      reservedKey: () => '该按键会影响输入或删除操作，不建议设置为做题快捷键。',
      barePrintable: (key) => `「${key.toUpperCase()}」容易和输入冲突，请改用方向键、数字、字母或组合键。`,
    },
    QUIZ_SHORTCUT_ALLOW,
  )
}

export function sanitizeQuizShortcutMap(rawShortcutMap: unknown): QuizShortcutMap {
  const raw =
    rawShortcutMap && typeof rawShortcutMap === 'object'
      ? (rawShortcutMap as Partial<Record<QuizShortcutActionId, unknown>>)
      : {}
  const occupied = new Set<string>()
  const next = {} as QuizShortcutMap

  for (const action of QUIZ_SHORTCUT_ACTIONS) {
    const hasOwn = Object.prototype.hasOwnProperty.call(raw, action.id)
    if (hasOwn && raw[action.id] == null) {
      next[action.id] = null
      continue
    }
    const requested = normalizeShortcutBindingValue(
      hasOwn ? raw[action.id] : DEFAULT_QUIZ_SHORTCUTS[action.id],
    )
    if (!requested || !isShortcutBindingAllowed(requested, QUIZ_SHORTCUT_ALLOW)) {
      next[action.id] = null
      continue
    }
    const signature = getShortcutSignature(requested)
    if (!signature || occupied.has(signature)) {
      next[action.id] = null
      continue
    }
    occupied.add(signature)
    next[action.id] = cloneShortcutBinding(requested)
  }

  return next
}

export function isQuizShortcutMap(value: unknown): value is QuizShortcutMap {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

let recordingDepth = 0

export function beginQuizShortcutRecording() {
  recordingDepth += 1
  return () => {
    recordingDepth = Math.max(0, recordingDepth - 1)
  }
}

export function isQuizShortcutRecording() {
  return recordingDepth > 0
}

export interface QuizShortcutContext {
  questionCount: number
  optionCount: number
  choiceShortcutsActive: boolean
  attemptClosed: boolean
  /** Reference answer or choice result is already on screen. */
  answerRevealed: boolean
  /** False on the last question, so Enter can still activate 完成. */
  hasNextQuestion: boolean
  repeat: boolean
  editable: boolean
  recording: boolean
  enterOnUnrelatedControl: boolean
  /**
   * Space is aimed at a non-option control (关闭, 设置, 媒体按钮…). That control
   * owns Space as its activation key, so the fixed 下一题 alias must not run.
   */
  spaceOnUnrelatedControl?: boolean
  /**
   * Space is aimed at an option button. Before the answer is visible it selects
   * the option (native activation); afterwards it pages to the next question.
   */
  spaceOnOption?: boolean
}

export interface QuizShortcutMatch {
  id: QuizShortcutActionId
  /** False when a held mark key must be swallowed without toggling again. */
  run: boolean
  optionIndex?: number
}

export function resolveQuizShortcutAction(
  event: KeyboardEvent,
  shortcuts: QuizShortcutMap,
  context: QuizShortcutContext,
): QuizShortcutMatch | null {
  if (context.editable || context.recording || event.isComposing || event.key === 'Process') return null
  const matched = QUIZ_SHORTCUT_ACTIONS.find((action) => isShortcutPressed(event, shortcuts[action.id]))
  if (!matched) {
    // Space pages to the next question even before the answer is revealed.
    // A configured Space binding wins above; a focused control keeps Space
    // (except an option button after the answer, the usual click-then-space path).
    if (!isQuizSpaceKey(event)) return null
    if (context.spaceOnUnrelatedControl) return null
    if (!context.answerRevealed && context.spaceOnOption) return null
    if (context.questionCount <= 1 || !context.hasNextQuestion) return null
    return { id: 'next_question', run: !context.repeat }
  }

  if (matched.id === 'toggle_mark' || matched.id === 'delete_question' || matched.id === 'reset_answer') {
    return { id: matched.id, run: !context.repeat }
  }

  if (matched.id === 'previous_question' || matched.id === 'next_question') {
    if (context.questionCount <= 1) return null
    return { id: matched.id, run: true }
  }

  // After the answer is visible, the submit key turns the page instead of
  // submitting again. On the last question it stays free so 完成 can take Enter.
  if (matched.id === 'submit_choice' && context.answerRevealed) {
    if (!context.hasNextQuestion) return null
    return { id: 'next_question', run: !context.repeat }
  }

  if (!context.choiceShortcutsActive || context.attemptClosed || context.optionCount <= 0) return null
  if (matched.id === 'submit_choice' && context.enterOnUnrelatedControl) return null
  if (matched.optionIndex != null && matched.optionIndex >= context.optionCount) return null
  return {
    id: matched.id,
    run: matched.id === 'previous_option' || matched.id === 'next_option' || !context.repeat,
    optionIndex: matched.optionIndex,
  }
}
