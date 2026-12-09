export interface PalaceRatingSettleCard { cardId: string; unitId: string }
export function palaceRatingPreviewLabel(dueCount: number, kind: 'pass' | 'fail' | 'locked') {
  const count = Math.max(1, Math.round(dueCount) || 1)
  if (kind === 'locked') return `${count}小节不改期`
  if (kind === 'fail') return `${count}小节重练`
  return `${count}小节`
}

export function palaceRatingEffectLine(label: string, dueCount: number) {
  const count = Math.max(1, Math.round(dueCount) || 1)
  return `已选${label} · 今日 ${count} 个到期 · 未首学只改当前卡`
}

