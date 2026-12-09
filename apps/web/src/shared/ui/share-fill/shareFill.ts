export function shareRatio(part: number | null | undefined, whole: number | null | undefined): number {
  if (part == null || whole == null || whole <= 0) return 0
  return Math.min(1, Math.max(0, part / whole))
}

export function shareFillBackground(ratio: number, color: string): string | null {
  const percent = Math.round(Math.min(1, Math.max(0, ratio)) * 100)
  if (percent <= 0) return null
  const tint = `color-mix(in srgb, ${color} 30%, transparent)`
  return `linear-gradient(to right, ${tint} ${percent}%, transparent ${percent}%)`
}

/** Neutral fill for bookshelf palaces and chapters: no status colour. */
export const NEUTRAL_SHARE_FILL = 'var(--color-muted-foreground)'
