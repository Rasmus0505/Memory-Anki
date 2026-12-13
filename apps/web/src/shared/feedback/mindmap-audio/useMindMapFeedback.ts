import * as React from 'react'
import type { MindMapFeedbackEvent } from '@/shared/feedback/feedbackEvents'
import { clampFeedbackVolume } from '@/shared/feedback/soundEngine'
import {
  REVIEW_FEEDBACK_SETTINGS_UPDATED_EVENT,
  readReviewFeedbackSettings,
  type ReviewFeedbackSettings,
} from '@/shared/feedback/reviewFeedbackSettings'
import { playWebAudioComboMilestone, playWebAudioFeedbackEvent } from './webAudioFeedback'

type EventOptions = Omit<Parameters<typeof playWebAudioFeedbackEvent>[0], 'event'>

export function useMindMapFeedbackAudio(enabled: boolean, volume = 1) {
  const feedbackVolume = clampFeedbackVolume(volume)

  const playEvent = React.useCallback(
    (event: MindMapFeedbackEvent, options?: EventOptions) => {
      if (enabled) playWebAudioFeedbackEvent({ ...options, event, volume: options?.volume ?? feedbackVolume })
    },
    [enabled, feedbackVolume],
  )

  const playComboMilestone = React.useCallback(
    (milestoneStep: number, options?: { volume?: number }) => {
      if (enabled) playWebAudioComboMilestone({ milestoneStep, volume: options?.volume ?? feedbackVolume })
    },
    [enabled, feedbackVolume],
  )

  return React.useMemo(() => ({ playEvent, playComboMilestone }), [playEvent, playComboMilestone])
}

export function useMindMapFeedbackSettings() {
  const [settings, setSettings] = React.useState<ReviewFeedbackSettings>(() => readReviewFeedbackSettings())

  React.useEffect(() => {
    const sync = () => setSettings(readReviewFeedbackSettings())
    window.addEventListener(REVIEW_FEEDBACK_SETTINGS_UPDATED_EVENT, sync)
    return () => window.removeEventListener(REVIEW_FEEDBACK_SETTINGS_UPDATED_EVENT, sync)
  }, [])

  return settings
}
