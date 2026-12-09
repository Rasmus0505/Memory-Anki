import { toast as sonnerToast, type ExternalToast } from 'sonner'
import { playWebAudioFireworkAccent } from '@/shared/feedback/mindmap-audio/webAudioFeedback'
import {
  REVIEW_FEEDBACK_EFFECTIVE_VOLUME_MAX,
  getReviewFeedbackEffectiveVolume,
  readReviewFeedbackSettings,
} from '@/shared/feedback/reviewFeedbackSettings'
import { playUiSound } from './uiSounds'

export type CelebrationScenario = 'milestone' | 'review' | 'completion' | 'quiz'
export type FeedbackToastKind = 'success' | 'error' | 'info' | 'warning' | 'message'

interface CelebrationAudioCue {
  kind: 'milestone' | 'branch_clear' | 'all_clear_ready' | 'session_complete'
  milestoneStep?: number | null
}

export interface TriggerCelebrationRequest {
  audioCue?: CelebrationAudioCue
  scenario?: CelebrationScenario
  soundEnabled?: boolean
  volume?: number
}

function clampVolume(value: number) {
  return Number.isFinite(value) ? Math.max(0, Math.min(REVIEW_FEEDBACK_EFFECTIVE_VOLUME_MAX, value)) : 1
}

function getFeedbackSettings() {
  if (typeof window === 'undefined') return { soundEnabled: true, volume: 1 }
  const settings = readReviewFeedbackSettings()
  return { soundEnabled: settings.soundEnabled, volume: getReviewFeedbackEffectiveVolume(settings) }
}

export function showToast(kind: FeedbackToastKind, message: string, options?: ExternalToast) {
  if (kind === 'success') { playUiSound('chime'); return sonnerToast.success(message, options) }
  if (kind === 'error') { playUiSound('thud'); return sonnerToast.error(message, options) }
  if (kind === 'info') return sonnerToast.info(message, options)
  if (kind === 'warning') return sonnerToast.warning(message, options)
  return sonnerToast.message(message, options)
}

export function triggerCelebration(request: TriggerCelebrationRequest) {
  const settings = getFeedbackSettings()
  const soundEnabled = request.soundEnabled ?? settings.soundEnabled
  const volume = clampVolume(request.volume ?? settings.volume)
  if (!soundEnabled || volume <= 0 || !request.audioCue) return
  playWebAudioFireworkAccent({ kind: request.audioCue.kind, milestoneStep: request.audioCue.milestoneStep ?? 0, volume })
}
