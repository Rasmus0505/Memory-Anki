import { useEffect, useRef, useState } from 'react'
import { emitReviewCelebration } from '@/shared/components/celebration'
import type { MindMapReviewFxPayload } from '@/shared/feedback/feedbackEvents'
import { useMindMapFeedbackAudio, useMindMapFeedbackSettings } from '@/shared/feedback/mindmap-audio/useMindMapFeedback'
import { getSceneEffectiveVolume, resolveFeedbackChannels } from '@/shared/feedback/reviewFeedbackSettings'
import { usePrefersReducedMotion } from '@/shared/lib/prefersReducedMotion'
import type { RevealState } from './revealState'
import { claimCelebration, deriveReviewFeedbackTransition, type ReviewRewards } from './review-feedback'
import type { ReviewMindMapNode } from './review-flow-tree'

export function useReviewFeedback({ root, revealMap }: {
  root: ReviewMindMapNode
  revealMap: Record<string, RevealState>
}) {
  const settings = useMindMapFeedbackSettings()
  const reducedMotion = usePrefersReducedMotion()
  const audio = useMindMapFeedbackAudio(settings.soundEnabled)
  const [signal, setSignal] = useState<MindMapReviewFxPayload | null>(null)
  const previous = useRef(revealMap)
  const rewards = useRef<ReviewRewards>({ revealed: new Set(), lastByKind: {} })
  const steps = settings.celebration.milestone.steps

  useEffect(() => {
    rewards.current = { revealed: new Set(), lastByKind: {} }
  }, [steps])

  useEffect(() => {
    const { events, revealed, nodeUid } = deriveReviewFeedbackTransition(root, previous.current, revealMap)
    previous.current = revealMap
    if (!events.length) return

    const progress = rewards.current
    const previousCount = progress.revealed.size
    for (const id of revealed) progress.revealed.add(id)
    const milestone = progress.revealed.size > previousCount ? steps.indexOf(progress.revealed.size) : -1
    const now = Date.now()
    if (milestone !== -1 && claimCelebration(progress, settings, 'milestone', now) && settings.celebration.milestone.soundEnabled) {
      audio.playComboMilestone(milestone, { volume: getSceneEffectiveVolume(settings, 'milestone') })
    }

    const { learningSounds } = resolveFeedbackChannels(settings)
    for (const event of events) {
      if (event === 'card_reveal') continue
      const scene = event === 'all_clear_ready' ? 'completion' : 'review'
      const config = settings.scenes[scene]
      if (scene === 'review' && !learningSounds) continue
      if (config.enabled && config.soundEnabled) {
        audio.playEvent(event, { volume: getSceneEffectiveVolume(settings, scene) })
      }
    }

    if (milestone === -1 && settings.animationEnabled && !reducedMotion) {
      const branch = events.includes('branch_clear')
      const kind = branch ? 'branchClear' : 'allClearReady'
      if ((branch || events.includes('all_clear_ready')) && claimCelebration(progress, settings, kind, now)) {
        emitReviewCelebration({
          kind: branch ? 'branch_clear' : 'all_clear_ready',
          reducedMotion,
          soundEnabled: settings.soundEnabled && settings.celebration[kind].soundEnabled,
          volume: getSceneEffectiveVolume(settings, branch ? 'review' : 'completion'),
        })
      }
    }
    setSignal({ type: events[0], nodeUid })
  }, [audio, reducedMotion, revealMap, root, settings, steps])

  return signal
}
