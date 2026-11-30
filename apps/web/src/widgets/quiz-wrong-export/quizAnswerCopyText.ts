import type { QuizRuntimeState } from '@/modules/quiz/public'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'

export function formatQuizSelectedAnswer(
  question: PalaceQuizQuestion,
  state?: QuizRuntimeState,
): string {
  if (!state) return ''
  const payload = question.answer_payload ?? {}
  if (state.shortAnswerText?.trim()) {
    return state.shortAnswerText.trim()
  }
  if (state.selectedOptionIds?.length || state.selectedOptionId) {
    const ids = state.selectedOptionIds?.length ? state.selectedOptionIds : [state.selectedOptionId!]
    return ids.map((id) => {
      const option = question.options?.find((item) => item.id === id)
      return option ? `${id}. ${option.text}` : id
    }).join('；')
  }
  if (typeof state.trueFalseAnswer === 'boolean') {
    return state.trueFalseAnswer ? '对' : '错'
  }
  if (state.blankInputs && Object.keys(state.blankInputs).length) {
    return Object.entries(state.blankInputs).map(([id, value]) => `${id}：${value}`).join('；')
  }
  if (state.matchingPairs && Object.keys(state.matchingPairs).length) {
    const pairs = payload.pairs ?? []
    return Object.entries(state.matchingPairs).map(([left, right]) => (
      `${pairs.find((pair) => pair.left_id === left)?.left ?? left} → ${pairs.find((pair) => pair.right_id === right)?.right ?? right}`
    )).join('；')
  }
  if (state.orderingIds?.length) {
    return state.orderingIds
      .map((id) => payload.items?.find((item) => item.id === id)?.text ?? id)
      .join(' → ')
  }
  if (state.categorizationAssignments && Object.keys(state.categorizationAssignments).length) {
    return Object.entries(state.categorizationAssignments).map(([id, category]) => (
      `${payload.items?.find((item) => item.id === id)?.text ?? id} → ${payload.categories?.find((item) => item.id === category)?.name ?? category}`
    )).join('；')
  }
  if (state.statementAnswers && Object.keys(state.statementAnswers).length) {
    const statements = payload.statements ?? []
    return Object.entries(state.statementAnswers).map(([id, ans], idx) => {
      const stmt = statements.find((entry) => entry.id === id)
      const label = stmt
        ? `句${idx + 1}(${stmt.text.length > 18 ? `${stmt.text.slice(0, 18)}…` : stmt.text})`
        : id
      const wrongMark = stmt && stmt.is_true !== ans ? '✗' : ''
      return `${label}：判${ans ? '对' : '错'}${wrongMark}`
    }).join('；')
  }
  if (state.clozeChoices && Object.keys(state.clozeChoices).length) {
    const blanks = payload.blanks ?? []
    return Object.entries(state.clozeChoices).map(([id, word]) => {
      const blank = blanks.find((entry) => entry.id === id)
      const wrongMark = blank && blank.answer !== word ? '✗' : ''
      return `空${id}：${word}${wrongMark}`
    }).join('；')
  }
  return ''
}

export function formatQuizCorrectAnswer(question: PalaceQuizQuestion): string {
  const payload = question.answer_payload ?? {}
  if (question.question_type === 'true_false' && typeof payload.correct_answer === 'boolean') {
    return payload.correct_answer ? '对' : '错'
  }
  if (payload.correct_option_ids?.length) {
    return payload.correct_option_ids.join(',')
  }
  if (payload.correct_option_id) {
    return payload.correct_option_id
  }
  if (payload.pairs?.length) {
    return payload.pairs.map((p) => `${p.left} → ${p.right}`).join('；')
  }
  if (payload.categories?.length && payload.items?.length) {
    const catName = new Map(payload.categories.map((c) => [c.id, c.name]))
    return payload.items.map((it) => `${it.text} → ${catName.get(it.category_id ?? '') ?? it.category_id ?? ''}`).join('；')
  }
  if (payload.correct_order_ids?.length && payload.items?.length) {
    const textById = new Map(payload.items.map((it) => [it.id, it.text]))
    return payload.correct_order_ids.map((id) => textById.get(id) ?? id).join(' → ')
  }
  if (payload.statements?.length) {
    return payload.statements.map((s, idx) => `句${idx + 1}:${s.is_true ? '对' : '错'}`).join('；')
  }
  if (payload.blanks?.length) {
    return payload.blanks.map((b) => `空${b.id}:${b.answer}`).join('；')
  }
  if (payload.reference_answer) {
    return payload.reference_answer
  }
  return ''
}

export function formatQuizAnswerInfo(question: PalaceQuizQuestion, state?: QuizRuntimeState) {
  if (!state) return '   作答情况：未作答'
  const answer = formatQuizSelectedAnswer(question, state)
  const status = state.skipped ? '已跳过' : state.resolved
    ? typeof state.correct === 'boolean' ? (state.correct ? '答对' : '答错') : '已作答'
    : answer ? '未提交' : '未作答'
  return [`   作答情况：${status}`, ...(answer ? [`   我的答案：${answer}`] : [])].join('\n')
}
