import type { MindMapReviewFxType } from '@/shared/feedback/feedbackEvents'
import { resolveFeedbackChannels, type ReviewFeedbackSettings } from '@/shared/feedback/reviewFeedbackSettings'
import type { ReviewMindMapNode } from './review-flow-tree'
import type { RevealState } from './revealState'

type RevealMap = Record<string, RevealState>
type Celebration = 'milestone' | 'branchClear' | 'allClearReady'

export function deriveReviewFeedbackTransition(root: ReviewMindMapNode, previous: RevealMap, next: RevealMap) {
  const expanded: string[] = []
  const revealed: string[] = []
  let clearedBranch: string | null = null
  let wasComplete = true
  let complete = true

  function visit(node: ReviewMindMapNode) {
    if (node.id !== root.id) {
      const before = previous[node.id] ?? 'hidden'
      const after = next[node.id] ?? 'hidden'
      if (before === 'hidden' && after === 'placeholder') expanded.push(node.id)
      if (before === 'placeholder' && after === 'revealed') revealed.push(node.id)
      if (before !== 'revealed') wasComplete = false
      if (after !== 'revealed') complete = false
      if (node.children.length && !childrenVisible(node, previous) && childrenVisible(node, next)) {
        clearedBranch = node.id
      }
    }
    node.children.forEach(visit)
  }

  visit(root)
  const events: MindMapReviewFxType[] = []
  if (expanded.length) {
    const topLevel = root.children.some((child) => expanded.includes(child.id))
    events.push(topLevel ? 'category_expand' : 'next_level_expand')
  }
  if (revealed.length) events.push('card_reveal')
  if (clearedBranch !== null) events.push('branch_clear')
  if (complete && !wasComplete) events.push('all_clear_ready')
  return { events, revealed, nodeUid: clearedBranch ?? revealed.at(-1) ?? expanded.at(-1) ?? null }
}

function childrenVisible(node: ReviewMindMapNode, states: RevealMap) {
  return node.children.every(({ id }) => states[id] === 'placeholder' || states[id] === 'revealed')
}

export interface ReviewRewards {
  revealed: Set<string>
  lastCelebration?: number
  lastByKind: Partial<Record<Celebration, number>>
}

export function claimCelebration(rewards: ReviewRewards, settings: ReviewFeedbackSettings, kind: Celebration, now: number) {
  const channels = resolveFeedbackChannels(settings)
  if (!settings.soundEnabled && !settings.animationEnabled) return false
  if (!(kind === 'allClearReady' ? channels.completionEffects : channels.milestoneEffects)) return false
  const config = settings.celebration[kind]
  if (!config.enabled) return false
  const last = rewards.lastByKind[kind]
  if (rewards.lastCelebration != null && now - rewards.lastCelebration < settings.celebration.globalCooldownMs) return false
  if (last != null && now - last < config.cooldownMs) return false
  rewards.lastCelebration = now
  rewards.lastByKind[kind] = now
  return true
}
