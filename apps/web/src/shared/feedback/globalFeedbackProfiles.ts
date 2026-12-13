import type { MindMapFeedbackEvent } from '@/shared/feedback/feedbackEvents'
import type { FeedbackDescriptor } from './feedbackTypes'

type MindMapFeedbackProfile = Omit<FeedbackDescriptor, 'audioEvent'>

const review = { origin: 'review', level: 'action' } as const
const reviewAction = { ...review, audioScope: 'local' } as const
const reviewFocus = { ...reviewAction, level: 'micro', visualKind: 'focus' } as const
const reviewNavigation = { ...reviewAction, visualKind: 'navigation', size: 72 } as const
const expand = { ...review, visualKind: 'create', hue: 42, label: 'OPEN' } as const
const reward = { ...review, visualKind: 'reward', level: 'milestone' } as const
const completion = { ...reward, hue: 42, screenPulse: 'celebration' } as const

const system = { origin: 'system', level: 'action' } as const
const globalAction = { ...system, audioScope: 'global' } as const
const localAction = { ...system, audioScope: 'local' } as const
const globalMilestone = { ...globalAction, level: 'milestone' } as const
const globalError = { ...globalAction, visualKind: 'danger', hue: 0 } as const
const navigation = { ...system, visualKind: 'navigation', hue: 214, label: 'GO', screenPulse: 'navigation' } as const
const toolbarAction = { origin: 'toolbar', level: 'action', audioScope: 'local' } as const
const modeSwitch = { origin: 'toolbar', level: 'action', visualKind: 'mode', screenPulse: 'soft' } as const
const viewSwitch = { ...modeSwitch, audioScope: 'global' } as const

const pointer = { origin: 'pointer', level: 'micro' } as const
const tap = { ...pointer, visualKind: 'tap', hue: 210 } as const
const toggle = { ...pointer, level: 'action', visualKind: 'toggle', size: 72 } as const
const keyboard = { origin: 'keyboard', level: 'micro' } as const
const commit = { ...keyboard, level: 'action', visualKind: 'confirm', hue: 156, label: 'SAVE' } as const
const nodeAction = { origin: 'node', level: 'action' } as const

const MIND_MAP_FEEDBACK_PROFILES: Record<MindMapFeedbackEvent, MindMapFeedbackProfile> = {
  quiz_nav_open_practice: { ...navigation, audioScope: 'global', size: 94 },
  quiz_nav_question_prev: { ...reviewNavigation, hue: 210, label: 'PREV' },
  quiz_nav_question_next: { ...reviewNavigation, hue: 222, label: 'NEXT' },
  quiz_nav_scope_change: { ...review, audioScope: 'global', visualKind: 'segment', hue: 26, size: 84, label: 'SCOPE' },
  quiz_nav_view_switch: { ...viewSwitch, hue: 36, size: 84, label: 'VIEW' },
  quiz_nav_tab_switch: { ...viewSwitch, hue: 34, size: 88, label: 'TAB' },

  quiz_answer_select: { ...reviewFocus, hue: 188, size: 60, label: 'PICK' },
  quiz_answer_submit: { ...reviewAction, visualKind: 'confirm', hue: 156, size: 82, label: 'SUBMIT' },
  quiz_answer_reset: { ...reviewAction, visualKind: 'mode', hue: 214, size: 78, label: 'RESET' },
  quiz_result_correct: { ...reviewAction, visualKind: 'reward', hue: 145, size: 84, label: 'RIGHT' },
  quiz_result_incorrect: { ...reviewAction, visualKind: 'danger', hue: 4, size: 84, label: 'MISS' },
  quiz_result_reveal: { ...reviewAction, visualKind: 'reward', hue: 42, size: 92, label: 'REVEAL' },
  quiz_result_ai_feedback_ready: { ...globalAction, visualKind: 'link', hue: 284, size: 88, label: 'AI' },

  quiz_manage_create_start: { ...toolbarAction, visualKind: 'create', hue: 145, size: 82, label: 'ADD' },
  quiz_manage_edit_start: { ...toolbarAction, visualKind: 'edit', hue: 198, size: 80, label: 'EDIT' },
  quiz_manage_save: { ...globalAction, visualKind: 'confirm', hue: 156, size: 84, label: 'SAVE' },
  quiz_manage_delete: { ...localAction, visualKind: 'danger', hue: 4, size: 82, label: 'DEL' },
  quiz_manage_batch_delete: { ...globalMilestone, visualKind: 'danger', hue: 2, size: 104, label: 'PURGE' },
  quiz_generate_start: { ...globalAction, visualKind: 'shortcut', hue: 262, size: 88, label: 'GEN' },
  quiz_generate_attach_source: { ...localAction, visualKind: 'create', hue: 36, size: 82, label: 'LOAD' },
  quiz_generate_preview_ready: { ...globalAction, visualKind: 'reward', hue: 42, size: 94, label: 'PREVIEW' },
  quiz_generate_save: { ...globalMilestone, visualKind: 'create', hue: 145, size: 102, label: 'APPLY' },
  quiz_generate_classify_complete: {
    ...globalMilestone,
    visualKind: 'segment',
    hue: 32,
    size: 108,
    label: 'GROUP',
    screenPulse: 'celebration',
  },
  quiz_generate_cancel: { ...globalAction, visualKind: 'mode', hue: 18, size: 80, label: 'CANCEL' },
  quiz_error_missing_input: { ...localAction, visualKind: 'danger', hue: 12, size: 78, label: 'MISS' },
  quiz_error_ai_failed: { ...globalError, size: 90, label: 'AI ERR' },
  quiz_error_persist_failed: { ...globalError, size: 92, label: 'FAIL' },
  quiz_error_stat_failed: { ...localAction, visualKind: 'danger', hue: 6, size: 76, label: 'ERR' },

  pointer_down: { ...tap, size: 48 },
  pointer_click: { ...tap, size: 56 },
  hover_pulse: { ...pointer, visualKind: 'hover', hue: 210, size: 42 },
  key_press: { ...keyboard, visualKind: 'edit', hue: 188, size: 42 },
  shortcut_trigger: { origin: 'keyboard', level: 'action', visualKind: 'shortcut', hue: 262, size: 82, label: 'CMD' },
  navigation: { ...navigation, size: 96 },
  field_focus: { ...keyboard, visualKind: 'focus', hue: 198, size: 64, label: 'FOCUS' },
  field_commit: { ...commit, size: 76 },
  toggle_on: { ...toggle, hue: 145, label: 'ON' },
  toggle_off: { ...toggle, hue: 18, label: 'OFF' },
  text_commit: { ...commit, size: 78 },
  node_select: { origin: 'node', level: 'micro', visualKind: 'focus', hue: 214, size: 54 },
  node_edit_start: { ...nodeAction, visualKind: 'edit', hue: 198, size: 76, label: 'EDIT' },
  node_create: { ...nodeAction, visualKind: 'create', hue: 145, size: 84, label: 'ADD' },
  node_delete: { ...nodeAction, visualKind: 'danger', hue: 4, size: 82, label: 'DEL' },
  node_move: { origin: 'node', level: 'micro', visualKind: 'move', hue: 238, size: 58 },
  drag_start: { ...pointer, visualKind: 'move', hue: 238, size: 54 },
  drag_drop: { origin: 'pointer', level: 'action', visualKind: 'move', hue: 238, size: 78, label: 'DROP' },
  context_menu: { origin: 'pointer', level: 'action', visualKind: 'mode', hue: 36, size: 70, label: 'MENU' },
  toolbar_action: { origin: 'toolbar', level: 'micro', visualKind: 'mode', hue: 36, size: 58 },
  mode_switch: { ...modeSwitch, hue: 36, size: 86, label: 'MODE' },
  save_success: { ...system, visualKind: 'confirm', hue: 156, size: 76, label: 'SAVE' },
  save_error: { ...system, visualKind: 'danger', hue: 4, size: 86, label: 'ERR' },
  import_apply: { origin: 'system', level: 'milestone', visualKind: 'create', hue: 145, size: 98, label: 'APPLY' },
  segment_action: { ...nodeAction, visualKind: 'segment', hue: 26, size: 78, label: 'SEG' },

  grade_forget: { ...reviewFocus, hue: 12, size: 52, label: '1' },
  grade_hard: { ...reviewFocus, hue: 38, size: 56, label: '2' },
  grade_good: { ...reviewFocus, hue: 158, size: 60, label: '3' },
  grade_easy: { ...reviewFocus, hue: 196, size: 64, label: '4' },
  category_expand: { ...expand, size: 86 },
  next_level_expand: { ...expand, size: 82 },
  card_reveal: { ...review, visualKind: 'reward', hue: 42, size: 90, label: 'REVEAL' },
  branch_clear: { ...reward, hue: 145, size: 104, label: 'CLEAR' },
  all_clear_ready: { ...completion, size: 116, label: 'READY' },
  session_complete: { ...completion, size: 126, label: 'DONE' },
  session_reset: { ...review, visualKind: 'mode', hue: 214, size: 84, label: 'RESET' },
}

export function getMindMapFeedbackProfile(event: MindMapFeedbackEvent) {
  return MIND_MAP_FEEDBACK_PROFILES[event]
}
