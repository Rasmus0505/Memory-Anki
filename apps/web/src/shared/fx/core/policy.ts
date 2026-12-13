import {
  getSceneEffectiveVolume,
  readReviewFeedbackSettings,
  resolveFeedbackChannels,
} from '@/shared/feedback/reviewFeedbackSettings'
import { prefersReducedMotion } from '@/shared/lib/prefersReducedMotion'

export interface FxGate {
  motion: boolean
  sound: boolean
  haptic: boolean
  volume: number
}

export function resolveFxGate(scene: 'review' | 'completion'): FxGate {
  const settings = readReviewFeedbackSettings()
  const channels = resolveFeedbackChannels(settings)
  const osMotion = !prefersReducedMotion()
  const config = settings.scenes[scene]
  const completion = scene === 'completion'
  const enabled = config.enabled && (!completion || channels.completionEffects)
  return {
    motion: enabled && osMotion && settings.animationEnabled && config.animationEnabled
      && !(completion && settings.reducedCelebrationMotion),
    sound: enabled && settings.soundEnabled && config.soundEnabled && (completion || channels.learningSounds),
    haptic: enabled && settings.hapticsEnabled && osMotion,
    volume: getSceneEffectiveVolume(settings, scene),
  }
}
