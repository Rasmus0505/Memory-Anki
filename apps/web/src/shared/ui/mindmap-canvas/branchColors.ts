export const BRANCH_COLORS: readonly string[] = [
  '#c0673f', // 赤陶
  '#d28a2c', // 琥珀
  '#7d8c3c', // 橄榄
  '#4e8c7c', // 青苔
  '#88598a', // 梅子
  '#b85f68', // 玫瑰陶
  '#a88638', // 赭石
  '#4d7b8a', // 暖青石
] as const

export function getBranchColor(index: number): string {
  return BRANCH_COLORS[index % BRANCH_COLORS.length]
}
