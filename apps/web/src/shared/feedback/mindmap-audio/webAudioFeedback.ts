import {
  getReviewFeedbackEffectiveVolume,
  readReviewFeedbackSettings,
} from '@/shared/feedback/reviewFeedbackSettings'
import type { MindMapFeedbackEvent, MindMapFeedbackOrigin } from '@/shared/feedback/feedbackEvents'
import {
  SOUND_LAYERS,
  __resetSoundEngineForTests,
  clampFeedbackVolume,
  getSharedAudioContext,
  playLayeredSound,
  runWithSharedAudioContext,
  sharedAudioOutput,
  sharedAudioStartTime,
} from '@/shared/feedback/soundEngine'

export {
  getSharedAudioContext,
  runWithSharedAudioContext,
  sharedAudioOutput,
  sharedAudioStartTime,
}

export type PopRole =
  | 'reveal'
  | 'deal'
  | 'fold'
  | 'remove'
  | 'lift'
  | 'select'
  | 'unlink'
  | 'deny'
  | 'land'
  | 'close'
  | 'grade'

export interface LayeredPopOptions {
  role: PopRole
  count?: number
  grade?: 1 | 2 | 3 | 4
  step?: number
}

const MAX_POPS = 20

const ACTION_EVENTS = new Set<MindMapFeedbackEvent>([
  'pointer_down',
  'pointer_click',
  'hover_pulse',
  'key_press',
  'quiz_nav_open_practice',
  'quiz_nav_question_prev',
  'quiz_nav_question_next',
  'quiz_nav_scope_change',
  'quiz_nav_view_switch',
  'quiz_nav_tab_switch',
  'quiz_answer_select',
  'quiz_answer_submit',
  'quiz_answer_reset',
  'quiz_manage_create_start',
  'quiz_manage_edit_start',
  'quiz_generate_start',
  'quiz_generate_attach_source',
  'quiz_generate_cancel',
  'shortcut_trigger',
  'navigation',
  'field_focus',
  'field_commit',
  'toggle_on',
  'toggle_off',
  'text_commit',
  'node_select',
  'node_edit_start',
  'node_move',
  'drag_start',
  'context_menu',
  'toolbar_action',
  'mode_switch',
  'segment_action',
])

const RESULT_EVENTS = new Set<MindMapFeedbackEvent>([
  'quiz_result_correct',
  'quiz_result_ai_feedback_ready',
  'quiz_manage_save',
  'quiz_generate_preview_ready',
  'quiz_generate_save',
  'quiz_generate_classify_complete',
  'save_success',
  'import_apply',
])

const DENY_EVENTS = new Set<MindMapFeedbackEvent>([
  'quiz_result_incorrect',
  'quiz_error_missing_input',
  'quiz_error_ai_failed',
  'quiz_error_persist_failed',
  'quiz_error_stat_failed',
  'save_error',
  'session_reset',
])

export function playWebAudioFeedbackEvent(args: {
  event: MindMapFeedbackEvent
  surprise?: boolean
  origin?: MindMapFeedbackOrigin
  audioScope?: 'local' | 'global'
  volume?: number
}) {
  const { event, surprise = false, volume = 1 } = args
  const feedbackVolume = clampFeedbackVolume(volume)
  if (feedbackVolume <= 0) return

  if (event === 'toggle_on') {
    playLayeredSound(SOUND_LAYERS.touch('tick'), 'micro', feedbackVolume, (p) => {
      p.n(0, 0, 0.5, 0.06)
      p.n(3, 55, 0.6, 0.09)
    })
    return
  }

  if (event === 'toggle_off') {
    playLayeredSound(SOUND_LAYERS.touch('tick'), 'micro', feedbackVolume, (p) => {
      p.n(3, 0, 0.5, 0.06)
      p.n(0, 55, 0.5, 0.09)
    })
    return
  }

  if (ACTION_EVENTS.has(event)) {
    playLayeredSound(SOUND_LAYERS.touch('tick'), 'micro', feedbackVolume, (p) => {
      p.n(2, 0, 0.5, 0.12)
    })
    return
  }

  if (RESULT_EVENTS.has(event)) {
    playLayeredSound(SOUND_LAYERS.result, 'result', feedbackVolume, (p) => {
      p.n(0, 0, 0.6, 0.35)
      p.n(2, 70, 0.6, 0.35)
      p.n(3, 140, 0.7, 0.6)
    })
    return
  }

  if (DENY_EVENTS.has(event)) {
    playLayeredSound(SOUND_LAYERS.act('marimba'), 'action', feedbackVolume, (p) => {
      p.n(-2, 0, 0.6, 0.22)
      p.n(-4, 90, 0.5, 0.3)
    })
    return
  }

  switch (event) {
    case 'card_reveal':
    case 'quiz_result_reveal':
      playLayeredSound(
        surprise ? SOUND_LAYERS.result : SOUND_LAYERS.act('kalimba'),
        surprise ? 'result' : 'action',
        feedbackVolume,
        (p) => {
          p.n(0, 0, 0.6, 0.2)
          if (surprise) {
            p.n(2, 55, 0.6, 0.25)
            p.n(4, 110, 0.65, 0.35)
          }
        },
      )
      break
    case 'node_create':
    case 'category_expand':
    case 'next_level_expand':
      playLayeredSound(SOUND_LAYERS.act('kalimba'), 'action', feedbackVolume, (p) => {
        p.n(1, 0, 0.5, 0.1)
        p.n(3, 50, 0.6, 0.18)
      })
      break
    case 'node_delete':
    case 'quiz_manage_delete':
    case 'quiz_manage_batch_delete':
      playLayeredSound(SOUND_LAYERS.act('marimba'), 'action', feedbackVolume, (p) => {
        p.fx.whoosh(0, 120, 'down', 0.35)
        p.n(0, 20, 0.5, 0.1)
        p.n(-3, 80, 0.45, 0.16)
      })
      break
    case 'drag_drop':
      playLayeredSound(SOUND_LAYERS.act('marimba'), 'action', feedbackVolume, (p) => {
        p.fx.thump(0, 180, 0.4)
        p.n(0, 8, 0.5, 0.16)
      })
      break
    case 'grade_forget':
      playWebAudioLayeredPops({ role: 'grade', grade: 1, volume: feedbackVolume })
      break
    case 'grade_hard':
      playWebAudioLayeredPops({ role: 'grade', grade: 2, volume: feedbackVolume })
      break
    case 'grade_good':
      playWebAudioLayeredPops({ role: 'grade', grade: 3, volume: feedbackVolume })
      break
    case 'grade_easy':
      playWebAudioLayeredPops({ role: 'grade', grade: 4, volume: feedbackVolume })
      break
    case 'branch_clear':
      playLayeredSound(SOUND_LAYERS.result, 'result', feedbackVolume, (p) => {
        ;[0, 2, 3, 5].forEach((d, i) => p.n(d, i * 65, 0.6, 0.4))
        p.fx.shimmer(260, 0.3)
      })
      break
    case 'all_clear_ready':
      playLayeredSound(SOUND_LAYERS.celebrate, 'celebrate', feedbackVolume, (p) => {
        ;[0, 2, 3, 5, 7].forEach((d, i) => p.n(d, i * 60, 0.55, 0.3))
        ;[-5, 0, 2, 3].forEach((d) => p.n(d, 330, 0.5, 0.9))
      })
      break
    case 'session_complete':
      playLayeredSound(SOUND_LAYERS.celebrate, 'celebrate', feedbackVolume, (p) => {
        ;[-5, -3, -2, 0].forEach((d, i) => p.n(d, i * 110, 0.5, 0.25))
        ;[-5, -2, 0, 2, 5].forEach((d, i) => p.n(d, 480 + i * 12, 0.5, 1.2))
        p.fx.shimmer(560, 0.3)
      })
      break
  }
}

export function playWebAudioComboMilestone(args: {
  milestoneStep: number
  volume?: number
}) {
  const { milestoneStep, volume = 1 } = args
  const feedbackVolume = clampFeedbackVolume(volume)
  if (feedbackVolume <= 0) return
  const step = Math.max(0, Math.min(3, Math.round(milestoneStep)))
  const baseDeg = [0, 2, 3, 5][step] ?? 0
  playLayeredSound(SOUND_LAYERS.result, 'result', feedbackVolume, (p) => {
    for (let k = 0; k <= step + 1; k += 1) {
      p.n(baseDeg + k, k * 55, 0.55, 0.3)
    }
  })
}

export function playWebAudioFireworkAccent(args: {
  kind: 'milestone' | 'branch_clear' | 'all_clear_ready' | 'session_complete'
  milestoneStep?: number | null
  volume?: number
}) {
  const { kind, milestoneStep = 0, volume = 1 } = args
  const feedbackVolume = clampFeedbackVolume(volume)
  if (feedbackVolume <= 0) return

  if (kind === 'milestone') {
    playWebAudioComboMilestone({ milestoneStep: milestoneStep ?? 0, volume: feedbackVolume })
    return
  }
  if (kind === 'branch_clear') {
    playWebAudioFeedbackEvent({ event: 'branch_clear', volume: feedbackVolume })
    return
  }
  if (kind === 'all_clear_ready') {
    playWebAudioFeedbackEvent({ event: 'all_clear_ready', volume: feedbackVolume })
    return
  }
  playWebAudioFeedbackEvent({ event: 'session_complete', volume: feedbackVolume })
}

export function playWebAudioPageTurn(args: { volume?: number; direction?: 'forward' | 'backward' }) {
  const feedbackVolume = clampFeedbackVolume(args.volume ?? 1)
  if (feedbackVolume <= 0) return
  playLayeredSound(SOUND_LAYERS.touch('tick'), 'action', feedbackVolume, (p) => {
    p.fx.paper(0, args.direction === 'backward' ? 'back' : 'fwd', 0.6)
    p.n(args.direction === 'backward' ? 2 : 4, 70, 0.2, 0.05)
  })
}

export function playWebAudioLandingChime(args: { combo: number; volume?: number }) {
  const feedbackVolume = clampFeedbackVolume(args.volume ?? 1)
  if (feedbackVolume <= 0) return
  const deg = Math.max(0, Math.min(10, Math.round(args.combo)))
  playLayeredSound(SOUND_LAYERS.touch('kalimba'), 'micro', feedbackVolume, (p) => {
    p.n(deg, 0, 0.45, 0.12)
  })
}

export function playWebAudioLayeredPops(args: LayeredPopOptions & { volume?: number }) {
  const { role, count = 1, grade = 4, step = 0, volume = 1 } = args
  const feedbackVolume = clampFeedbackVolume(volume)
  if (feedbackVolume <= 0) return

  if (role === 'deny') {
    playLayeredSound(SOUND_LAYERS.act('marimba'), 'action', feedbackVolume, (p) => {
      p.n(-2, 0, 0.6, 0.22)
      p.n(-4, 90, 0.5, 0.3)
    })
    return
  }

  if (role === 'close') {
    playLayeredSound(SOUND_LAYERS.act('marimba'), 'action', feedbackVolume, (p) => {
      p.n(3, 0, 0.45, 0.08)
      p.n(-2, 45, 0.4, 0.14)
    })
    return
  }

  if (role === 'grade') {
    const idx = Math.max(0, Math.min(3, grade - 1))
    const deg = [-2, 0, 2, 4][idx] ?? 2
    playLayeredSound(SOUND_LAYERS.act('kalimba'), 'action', feedbackVolume, (p) => {
      p.n(deg, 0, 0.6, 0.25)
      if (idx === 3) p.n(deg + 5, 60, 0.35, 0.3)
    })
    return
  }

  if (role === 'land') {
    const shift = Number.isFinite(step) ? Math.max(0, Math.min(6, Math.round(step) - 1)) : 0
    playLayeredSound(SOUND_LAYERS.act('marimba'), 'action', feedbackVolume, (p) => {
      p.fx.thump(0, 180, 0.4)
      p.n(shift, 8, 0.5, 0.16)
    })
    return
  }

  if (!Number.isFinite(count) || count <= 0) return
  const total = Math.min(MAX_POPS, Math.max(1, Math.round(count)))
  const shift = Number.isFinite(step) ? Math.max(0, Math.min(5, Math.round(step) - 1)) : 0

  if (role === 'fold') {
    playLayeredSound(SOUND_LAYERS.act('marimba'), 'action', feedbackVolume, (p) => {
      const n = Math.min(6, Math.max(1, total))
      for (let i = 0; i < n; i += 1) {
        p.n(3 - i * 2, i * 50, Math.max(0.28, 0.5 - i * 0.05), 0.12 + i * 0.015)
      }
    })
    return
  }

  if (role === 'remove' || role === 'unlink') {
    playLayeredSound(SOUND_LAYERS.act('marimba'), 'action', feedbackVolume, (p) => {
      p.fx.whoosh(0, 120, 'down', 0.35)
      p.n(0, 20, 0.5, 0.1)
      p.n(-3, 80, 0.45, 0.16)
    })
    return
  }

  if (role === 'select' || role === 'lift') {
    playLayeredSound(SOUND_LAYERS.touch('tick'), 'micro', feedbackVolume, (p) => {
      p.n(2 + shift, 0, 0.5, 0.1)
    })
    return
  }

  if (role === 'deal') {
    playLayeredSound(SOUND_LAYERS.act('kalimba'), 'action', feedbackVolume, (p) => {
      if (total === 1) {
        p.n(1 + shift, 0, 0.5, 0.1)
        p.n(3 + shift, 50, 0.6, 0.18)
        return
      }
      for (let i = 0; i < total; i += 1) {
        const ms = i < 5 ? i * 65 : 5 * 65 + (i - 5) * 35
        p.n(1 + shift + (i % 5), ms, Math.max(0.25, 0.58 - i * 0.04), 0.18)
      }
    })
    return
  }

  // 'reveal': ascending kalimba cascade
  playLayeredSound(SOUND_LAYERS.act('kalimba'), 'action', feedbackVolume, (p) => {
    for (let i = 0; i < total; i += 1) {
      const ms = i < 5 ? i * 75 : 5 * 75 + (i - 5) * 36
      const vel = i < 5 ? 0.6 - i * 0.05 : Math.max(0.22, 0.36 - (i - 5) * 0.025)
      p.n(shift + (i % 5), ms, vel, i < 5 ? 0.2 : 0.14)
    }
  })
}

export function playEditLayeredPops(args: LayeredPopOptions) {
  const settings = readReviewFeedbackSettings()
  if (!settings.soundEnabled) return
  playWebAudioLayeredPops({ ...args, volume: getReviewFeedbackEffectiveVolume(settings) })
}

export function __resetWebAudioContextForTests() {
  __resetSoundEngineForTests()
}
