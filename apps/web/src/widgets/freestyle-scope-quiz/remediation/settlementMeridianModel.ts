import type { PalaceLiveSnapshot, UnitLiveSnapshot } from './unitStatusModel'

/**
 * 结算页「学习经脉」的纯计算模型（不依赖 React，可测试）。
 *
 * 节点 = 单元（unit）。状态直接由已有的单元生命周期推出，不另存一套数据：
 * - 未接触：还没开始作答
 * - 在学：正在作答，或做错后补漏链还没闭环（卡点）
 * - 已掌握：首次做对（直接通过 / 翻面记得 / 手动跳过视为掌握）
 * - 攻克：做错过，经补漏闭环后做对
 */

export type MeridianNodeState = 'untouched' | 'learning' | 'mastered' | 'conquered'

export interface MeridianNode {
  unitId: string
  title: string
  state: MeridianNodeState
  detail: string
  x: number
  y: number
}

export interface MeridianLink {
  fromIndex: number
  toIndex: number
  path: string
  /** 起点已打通：气已经流过这一段 */
  lit: boolean
  /** 起点已打通，但终点仍是卡点：气在这里堵住 */
  stalled: boolean
}

export interface SettlementMeridian {
  nodes: MeridianNode[]
  links: MeridianLink[]
  counts: Record<MeridianNodeState, number>
  width: number
  height: number
  cleared: boolean
}

const VIEW_WIDTH = 680
const MARGIN_X = 72
const TOP_Y = 64
const ROW_GAP = 112
const PER_ROW = 4

export function classifyUnitState(unit: UnitLiveSnapshot): { state: MeridianNodeState; detail: string } | null {
  if (unit.phase === 'no_questions') return null
  if (unit.phase === 'final_passed') {
    if (unit.finalizedBy === 'remediated') return { state: 'conquered', detail: '错后经补漏闭环做对' }
    if (unit.finalizedBy === 'skipped') return { state: 'mastered', detail: '已手动标记掌握' }
    if (unit.finalizedBy === 'flip') return { state: 'mastered', detail: '翻面确认记得' }
    return { state: 'mastered', detail: '首次做对' }
  }
  if (unit.phase === 'weak_pending' || unit.phase === 'remediating') {
    return { state: 'learning', detail: '卡点：补漏链还没闭环' }
  }
  if (unit.phase === 'in_progress') return { state: 'learning', detail: '正在作答' }
  return { state: 'untouched', detail: '还没开始' }
}

function isPassed(state: MeridianNodeState): boolean {
  return state === 'mastered' || state === 'conquered'
}

/** 蛇形排布：每行 PER_ROW 个节点，偶数行从左到右，奇数行从右到左。 */
export function layoutSerpentine(count: number): { points: Array<{ x: number; y: number }>; height: number } {
  if (count <= 0) return { points: [], height: TOP_Y * 2 }
  const rows = Math.ceil(count / PER_ROW)
  const span = VIEW_WIDTH - MARGIN_X * 2
  const points: Array<{ x: number; y: number }> = []
  for (let i = 0; i < count; i += 1) {
    const row = Math.floor(i / PER_ROW)
    const col = i % PER_ROW
    const inRow = Math.min(PER_ROW, count - row * PER_ROW)
    const step = inRow > 1 ? span / (inRow - 1) : 0
    const colInRow = row % 2 === 0 ? col : inRow - 1 - col
    points.push({
      x: inRow > 1 ? MARGIN_X + colInRow * step : VIEW_WIDTH / 2,
      y: TOP_Y + row * ROW_GAP,
    })
  }
  return { points, height: TOP_Y + (rows - 1) * ROW_GAP + TOP_Y }
}

/** 两点之间的三次贝塞尔：同行是轻波浪，换行是向外侧鼓出的弧，像经脉绕行。 */
export function channelPath(from: { x: number; y: number }, to: { x: number; y: number }, index: number): string {
  const dy = to.y - from.y
  if (Math.abs(dy) < 1) {
    const dx = to.x - from.x
    const wave = index % 2 === 0 ? 26 : -26
    const c1 = `${from.x + dx / 3} ${from.y + wave}`
    const c2 = `${from.x + (2 * dx) / 3} ${to.y + wave}`
    return `M${from.x} ${from.y} C${c1} ${c2} ${to.x} ${to.y}`
  }
  const side = from.x > VIEW_WIDTH / 2 ? 1 : -1
  const bulge = 64 * side
  const c1 = `${from.x + bulge} ${from.y + dy / 3}`
  const c2 = `${to.x + bulge} ${to.y - dy / 3}`
  return `M${from.x} ${from.y} C${c1} ${c2} ${to.x} ${to.y}`
}

export function buildSettlementMeridian(palace: PalaceLiveSnapshot): SettlementMeridian {
  const entries = palace.units
    .map((unit) => {
      const classified = classifyUnitState(unit)
      return classified ? { unit, ...classified } : null
    })
    .filter((entry): entry is { unit: UnitLiveSnapshot; state: MeridianNodeState; detail: string } => entry !== null)

  const { points, height } = layoutSerpentine(entries.length)
  const nodes: MeridianNode[] = entries.map((entry, index) => ({
    unitId: entry.unit.unitId,
    title: entry.unit.title,
    state: entry.state,
    detail: entry.detail,
    x: points[index].x,
    y: points[index].y,
  }))

  const links: MeridianLink[] = []
  for (let i = 0; i < nodes.length - 1; i += 1) {
    const from = nodes[i]
    const to = nodes[i + 1]
    const lit = isPassed(from.state)
    links.push({
      fromIndex: i,
      toIndex: i + 1,
      path: channelPath(from, to, i),
      lit,
      stalled: lit && to.state === 'learning',
    })
  }

  const counts: Record<MeridianNodeState, number> = { untouched: 0, learning: 0, mastered: 0, conquered: 0 }
  for (const node of nodes) counts[node.state] += 1

  return {
    nodes,
    links,
    counts,
    width: VIEW_WIDTH,
    height,
    cleared: nodes.length > 0 && nodes.every((node) => isPassed(node.state)),
  }
}
