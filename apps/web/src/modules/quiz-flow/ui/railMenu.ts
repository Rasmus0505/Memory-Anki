import type { QuizFlowPalace, QuizFlowUnit } from '../model/types'
import type { BatchKey } from '../model/visibleOrder'
import type { Tally } from './railProgress'

/** 右键 / ⋯ 菜单针对的那一行。 */
export interface RailTarget {
  kind: 'subject' | 'chapter' | 'palace' | 'unit'
  title: string
  keys: BatchKey[]
  questionIds: number[]
  /** 这一行覆盖的全部宫殿（学科 / 章节有多个） */
  palaces: QuizFlowPalace[]
  palace?: QuizFlowPalace
  unit?: QuizFlowUnit
  tally: Tally
  /** 勾选状态 */
  check: 'on' | 'off' | 'mixed'
  deferred?: boolean
  /** 整行都已结算 */
  settled?: boolean
  /** 当前勾选范围有多少个键（>0 时菜单多一条「结算勾选范围」） */
  batchSize?: number
}

export interface RailMenuActions {
  onFocusQuestions: (questionIds: readonly number[]) => void
  onOpenPalace: (palaceId: number, focusNodeUids?: readonly string[]) => void
  onEditPalace: (palaceId: number) => void
  onOnlyBatch: (keys: BatchKey[]) => void
  onToggleBatch: (keys: BatchKey[], on: boolean) => void
  onRedoWrong: (questionIds: readonly number[], title: string) => void
  onMastered: (unit: QuizFlowUnit) => void
  onDefer: (unit: QuizFlowUnit) => void
  onSkipPalaces: (palaces: QuizFlowPalace[], skip: boolean, title: string) => void
  onCopyQuestions: (questionIds: readonly number[]) => void
  onCopyOutline: (palaceId: number) => void
  /** 打开结算确认；keys 为 null = 结算当前勾选范围 */
  onSettleScope: (keys: BatchKey[] | null, title: string) => void
  onUnsettle: (keys: BatchKey[], title: string) => void
}

export type RailMenuEntry =
  | { type: 'item'; id: string; label: string; hint?: string; tone?: 'ok' | 'muted'; disabled?: boolean; run: () => void }
  | { type: 'separator'; id: string }

const KIND_WORD: Record<RailTarget['kind'], string> = { subject: '整科', chapter: '整章', palace: '这个宫殿', unit: '这个单元' }

/**
 * 菜单内容按行的类型给，只列在这一行有意义的操作；分四段：
 * 去做题 / 看宫殿 → 做题范围 → 状态 → 复制。
 */
export function railMenuEntries(target: RailTarget, actions: RailMenuActions): RailMenuEntry[] {
  const groups: RailMenuEntry[][] = []
  const { palace, unit, tally } = target
  const hasQuestions = target.questionIds.length > 0
  const viewPalace = unit ? palace : target.kind === 'palace' ? palace : undefined

  const go: RailMenuEntry[] = [
    { type: 'item', id: 'focus', label: '从这里开始做', disabled: !hasQuestions, run: () => actions.onFocusQuestions(target.questionIds) },
  ]
  if (viewPalace) {
    const nodes = unit ? [unit.anchor_uid, ...unit.node_uids].filter(Boolean) : undefined
    go.push(
      { type: 'item', id: 'view', label: unit ? '查看宫殿（定位到这里）' : '查看宫殿导图', run: () => actions.onOpenPalace(viewPalace.palace_id, nodes) },
      { type: 'item', id: 'edit', label: '编辑宫殿', hint: '新标签', tone: 'muted', run: () => actions.onEditPalace(viewPalace.palace_id) },
    )
  }
  groups.push(go)

  const scope: RailMenuEntry[] = [
    { type: 'item', id: 'only', label: `只做${KIND_WORD[target.kind]}`, disabled: !hasQuestions, run: () => actions.onOnlyBatch(target.keys) },
    target.check === 'on'
      ? { type: 'item', id: 'uncheck', label: '移出勾选范围', run: () => actions.onToggleBatch(target.keys, false) }
      : { type: 'item', id: 'check', label: '加入勾选范围', run: () => actions.onToggleBatch(target.keys, true) },
  ]
  groups.push(scope)

  const state: RailMenuEntry[] = []
  if (tally.wrong > 0) {
    state.push({ type: 'item', id: 'redo', label: `重做错题 ${tally.wrong}`, run: () => actions.onRedoWrong(target.questionIds, target.title) })
  }
  const soloUnit = unit ?? (palace && palace.units.length === 1 ? palace.units[0] : undefined)
  if (soloUnit && soloUnit.question_ids.length) {
    state.push({ type: 'item', id: 'mastered', label: '标掌握', hint: '记得', tone: 'ok', run: () => actions.onMastered(soloUnit) })
  }
  if (unit) {
    state.push({ type: 'item', id: 'defer', label: target.deferred ? '取消留后补' : '留后补（挪到最后做）', run: () => actions.onDefer(unit) })
  } else if (target.palaces.length) {
    const allSkipped = target.palaces.every((p) => p.skipped)
    state.push({
      type: 'item',
      id: 'skip',
      label: allSkipped ? '恢复出题' : '本轮跳过',
      hint: allSkipped ? undefined : '排期不变',
      run: () => actions.onSkipPalaces(target.palaces, !allSkipped, target.title),
    })
  }
  if (state.length) groups.push(state)

  const settle: RailMenuEntry[] = []
  if (target.settled) {
    settle.push({ type: 'item', id: 'unsettle', label: '撤销结算', hint: '题目放回本轮', tone: 'muted', run: () => actions.onUnsettle(target.keys, target.title) })
  } else if (hasQuestions) {
    settle.push({ type: 'item', id: 'settle', label: `结算${KIND_WORD[target.kind]}…`, tone: 'ok', run: () => actions.onSettleScope(target.keys, target.title) })
  }
  if (target.batchSize) {
    settle.push({ type: 'item', id: 'settle-batch', label: '结算勾选范围…', hint: `${target.batchSize} 项`, tone: 'ok', run: () => actions.onSettleScope(null, '勾选范围') })
  }
  if (settle.length) groups.push(settle)

  const copy: RailMenuEntry[] = [
    { type: 'item', id: 'copy-q', label: '复制题目', disabled: !hasQuestions, run: () => actions.onCopyQuestions(target.questionIds) },
  ]
  if (viewPalace) copy.push({ type: 'item', id: 'copy-outline', label: '复制导图大纲', run: () => actions.onCopyOutline(viewPalace.palace_id) })
  groups.push(copy)

  return groups.flatMap((group, index) => (index ? [{ type: 'separator' as const, id: `sep-${index}` }, ...group] : group))
}
