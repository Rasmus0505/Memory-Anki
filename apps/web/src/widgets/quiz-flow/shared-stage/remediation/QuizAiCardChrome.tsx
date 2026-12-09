import type { PalaceQuizQuestion } from '@/shared/api/contracts'

const TIER_LABEL: Record<string, string> = {
  L1_anchor: '锚定',
  L2_discriminate: '辨析',
  L3_transfer: '迁移',
}

export function formatAiBadgeLabel(question: PalaceQuizQuestion): string {
  const round = question.source_meta?.remediation_round
  const tier = question.source_meta?.remediation_tier
  const tierText = tier ? (TIER_LABEL[tier] ?? '') : ''
  const parts = ['AI']
  if (round) parts.push(`R${round}`)
  if (tierText) parts.push(tierText)
  return parts.join(' · ')
}

export function QuizAiTrapNote({
  question,
  answered,
}: {
  question: PalaceQuizQuestion
  answered: boolean
}) {
  const trapNote = question.source_meta?.trap_note
  if (!answered || !trapNote) return null
  return (
    <div className="mt-2 rounded-lg border border-ai-border/40 bg-ai-accent-soft/70 px-3 py-1.5 text-xs text-ai-accent">
      <span className="font-semibold">易错狙击：</span>
      {trapNote}
    </div>
  )
}
