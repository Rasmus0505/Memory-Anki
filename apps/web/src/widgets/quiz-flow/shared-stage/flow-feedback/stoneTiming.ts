export function stoneHitCount(tier: number): number {
  return Math.max(1, Math.min(3, Math.round(tier) || 1))
}

/** 从第一下裂纹到真正碎开的时长。 */
export function stoneCrackDurationMs(tier: number): number {
  return 140 + (stoneHitCount(tier) - 1) * 150
}