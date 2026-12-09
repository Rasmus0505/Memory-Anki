
export function stoneHitCount(tier: number): number {
  return Math.max(1, Math.min(3, Math.round(tier) || 1))
}

/** 从第一下裂纹到真正碎开的时长。 */
export function stoneCrackDurationMs(tier: number): number {
  return 140 + (stoneHitCount(tier) - 1) * 150
}

/** 碎片飞散 + 尘雾消散的时长。 */
export const STONE_SHATTER_MS = 720

export function stoneTierLabel(tier: number): string {
  return `R${Math.max(1, Math.round(tier) || 1)}`
}
