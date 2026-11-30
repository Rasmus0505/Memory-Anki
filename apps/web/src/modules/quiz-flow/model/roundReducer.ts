import type { QuizFlowEvent, QuizFlowProgress } from './types'

/**
 * 与后端 study_engine/quiz_round.py 相同的事件规则，用于"先在本地生效、后台再送达"。
 * 服务器的进度是唯一真相；这里只把还没送达的事件叠加上去，送达后以服务器为准。
 */
export function applyQuizFlowEvent(progress: QuizFlowProgress, event: QuizFlowEvent): QuizFlowProgress {
  const qid = event.question_id ?? 0
  switch (event.kind) {
    case 'answered': {
      if (!progress.question_ids.includes(qid)) return progress
      const completed = progress.completed_ids.includes(qid)
        ? progress.completed_ids
        : [...progress.completed_ids, qid]
      return { ...progress, completed_ids: completed, states: { ...progress.states, [qid]: { ...event.state } } }
    }
    case 'answer_undone': {
      const states = { ...progress.states }
      delete states[qid]
      return { ...progress, completed_ids: progress.completed_ids.filter((id) => id !== qid), states }
    }
    case 'moved': {
      if (!progress.question_ids.length) return { ...progress, current_index: 0 }
      const index = Math.max(0, Math.min(event.index ?? 0, progress.question_ids.length - 1))
      return { ...progress, current_index: index }
    }
    case 'excluded': {
      if (qid <= 0 || progress.excluded_ids.includes(qid)) return progress
      const position = progress.question_ids.indexOf(qid)
      const ids = progress.question_ids.filter((id) => id !== qid)
      const states = { ...progress.states }
      delete states[qid]
      let index = position >= 0 && position < progress.current_index ? progress.current_index - 1 : progress.current_index
      index = ids.length ? Math.max(0, Math.min(index, ids.length - 1)) : 0
      return {
        ...progress,
        question_ids: ids,
        completed_ids: progress.completed_ids.filter((id) => id !== qid),
        states,
        excluded_ids: [...progress.excluded_ids, qid],
        current_index: index,
      }
    }
    case 'restored': {
      // 放回原位由服务器决定；本地先放回当前题之前，送达后以服务器为准。
      if (!progress.excluded_ids.includes(qid)) return progress
      const at = Math.min(progress.current_index, progress.question_ids.length)
      const ids = [...progress.question_ids.slice(0, at), qid, ...progress.question_ids.slice(at)]
      return {
        ...progress,
        question_ids: ids,
        excluded_ids: progress.excluded_ids.filter((id) => id !== qid),
        current_index: at,
      }
    }
    case 'palaces_skipped': {
      const next = [...progress.skipped_palace_ids]
      for (const id of event.palace_ids ?? []) if (!next.includes(id)) next.push(id)
      return { ...progress, skipped_palace_ids: next }
    }
    case 'palaces_unskipped': {
      const drop = new Set(event.palace_ids ?? [])
      return { ...progress, skipped_palace_ids: progress.skipped_palace_ids.filter((id) => !drop.has(id)) }
    }
    case 'cleared':
      return { ...progress, completed_ids: [], states: {}, current_index: 0 }
    default:
      return progress
  }
}

export function applyQuizFlowEvents(progress: QuizFlowProgress, events: readonly QuizFlowEvent[]) {
  return events.reduce(applyQuizFlowEvent, progress)
}
