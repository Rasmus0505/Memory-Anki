import { definePersonalPref } from '@/shared/preferences/personalPrefs'
import type { Tally } from './railProgress'

/**
 * 章节地图的显示筛选：
 * - todo（待做，默认）：没做完的、做完仍有错的照常显示；全对做完 / 跳过 / 无题的
 *   收进每章末尾一行「已做完 N」，点开才展开；整章、整科都做完的默认折叠成一行。
 * - wrong（有错）：只留有错题的，其余全部不显示。
 * - all（全部）：全部展开，什么都不藏。
 * 「有错」只看补漏还没补完的错题：错题补完（改对 / 掌握 / 放过）就算干净了。
 * 已结算的范围一律算做完。
 */
export type RailFilter = 'todo' | 'wrong' | 'all'

export const RAIL_FILTERS: readonly { value: RailFilter; label: string }[] = [
  { value: 'todo', label: '待做' },
  { value: 'wrong', label: '有错' },
  { value: 'all', label: '全部' },
]

export const railFilterPref = definePersonalPref<RailFilter>({
  subKey: 'quiz_flow_rail_filter',
  localKey: 'memory-anki.quiz-flow.rail-filter',
  fallback: 'todo',
  sanitize: (value) => (value === 'wrong' || value === 'all' ? value : 'todo'),
  parseLocal: (raw) => raw,
})

/** 一行（宫殿或单元）当前的状态。 */
export type RowStatus = 'empty' | 'clean' | 'settled' | 'wrong' | 'open'

export function rowStatus(tally: Tally, skipped = false, settled = false): RowStatus {
  if (!tally.total) return 'empty'
  if (settled) return 'settled'
  if (tally.openWrong > 0) return 'wrong'
  if (tally.done || skipped) return 'clean'
  return 'open'
}

/** 这一行要不要直接列出来；false 的在 todo 下收进「已做完」，在 wrong 下直接不显示。 */
export function rowVisible(filter: RailFilter, status: RowStatus, pinned: boolean): boolean {
  if (filter === 'all' || pinned) return true
  if (filter === 'wrong') return status === 'wrong'
  return status === 'open' || status === 'wrong'
}

/** 一组行（章节 / 学科）在当前筛选下是否已经「没事可做」：todo 下默认折叠，wrong 下整组隐藏。 */
export function groupSettled(filter: RailFilter, statuses: readonly RowStatus[], pinned: boolean): boolean {
  if (filter === 'all' || pinned) return false
  return statuses.every((status) => !rowVisible(filter, status, false))
}

/** 收起那一行的文字：「已做完 3 · 已结算 1 · 无题 2」。 */
export function foldLabel(statuses: readonly RowStatus[]): string {
  const count = (status: RowStatus) => statuses.filter((s) => s === status).length
  const clean = count('clean')
  const settled = count('settled')
  const empty = count('empty')
  return [clean ? `已做完 ${clean}` : '', settled ? `已结算 ${settled}` : '', empty ? `无题 ${empty}` : ''].filter(Boolean).join(' · ')
}
