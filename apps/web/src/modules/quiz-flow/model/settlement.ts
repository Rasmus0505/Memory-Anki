import type { QuizFlowProgress, QuizFlowSession, QuizFlowUnit, SettledScope, SettlementSummary } from './types'
import type { BatchKey } from './visibleOrder'

/** 范围里的单元：`u:` 直接命中，`p:` 带上整座宫殿的单元。keys 为 null = 整轮。 */
export function unitsInKeys(session: QuizFlowSession, keys: readonly BatchKey[] | null): QuizFlowUnit[] {
  if (!keys) return session.map.units
  const wanted = new Set(keys)
  const result: QuizFlowUnit[] = []
  for (const subject of session.map.subjects) {
    for (const chapter of subject.chapters) {
      for (const palace of chapter.palaces) {
        const whole = wanted.has(`p:${palace.palace_id}`)
        for (const unit of palace.units) if (whole || wanted.has(`u:${unit.unit_id}`)) result.push(unit)
      }
    }
  }
  return result
}

export function questionIdsInKeys(session: QuizFlowSession, keys: readonly BatchKey[] | null): number[] {
  if (!keys) return [...session.progress.question_ids]
  const wanted = new Set(keys)
  const ids = new Set<number>()
  for (const subject of session.map.subjects) {
    for (const chapter of subject.chapters) {
      for (const palace of chapter.palaces) {
        if (wanted.has(`p:${palace.palace_id}`)) palace.question_ids.forEach((id) => ids.add(id))
        for (const unit of palace.units) if (wanted.has(`u:${unit.unit_id}`)) unit.question_ids.forEach((id) => ids.add(id))
      }
    }
  }
  return [...ids]
}

export interface ScopeDescription {
  title: string
  kind: string
  detail: string
}

/**
 * 按层级给范围起名：整科勾满就叫学科名，整章勾满叫章名，否则列宫殿（只勾了部分单元的
 * 写「宫殿（N 个单元）」）。不会再出现「第一节…、第一节… 等 13 座宫殿」这种拼法。
 */
export function describeScope(session: QuizFlowSession, keys: readonly BatchKey[]): ScopeDescription {
  const wanted = new Set(keys)
  const palaceKeys = (palace: QuizFlowSession['map']['subjects'][number]['chapters'][number]['palaces'][number]) => (
    palace.units.length ? palace.units.map((u) => `u:${u.unit_id}`) : [`p:${palace.palace_id}`]
  )
  const hits = (palace: Parameters<typeof palaceKeys>[0]) => (
    wanted.has(`p:${palace.palace_id}`) ? palaceKeys(palace).length : palaceKeys(palace).filter((k) => wanted.has(k)).length
  )
  const full = (palace: Parameters<typeof palaceKeys>[0]) => hits(palace) === palaceKeys(palace).length
  const live = <T extends { question_ids: number[] }>(list: T[]) => list.filter((p) => p.question_ids.length > 0)

  const names: { kind: '学科' | '章节' | '宫殿' | '单元'; name: string }[] = []
  let subjects = 0
  let chapters = 0
  let palaces = 0
  let units = 0
  /** 范围里整座宫殿的总数（含整科、整章里的） */
  let covered = 0
  for (const subject of session.map.subjects) {
    const subjectPalaces = live(subject.chapters.flatMap((c) => c.palaces))
    if (!subjectPalaces.some((p) => hits(p) > 0)) continue
    if (subjectPalaces.every(full)) {
      names.push({ kind: '学科', name: subject.name })
      subjects += 1
      covered += subjectPalaces.length
      continue
    }
    for (const chapter of subject.chapters) {
      const chapterPalaces = live(chapter.palaces)
      if (!chapterPalaces.some((p) => hits(p) > 0)) continue
      if (chapter.name && chapterPalaces.length > 1 && chapterPalaces.every(full)) {
        names.push({ kind: '章节', name: chapter.name })
        chapters += 1
        covered += chapterPalaces.length
        continue
      }
      for (const palace of chapterPalaces) {
        const n = hits(palace)
        if (!n) continue
        const own = palace.units.length === 1 && palace.units[0] ? palace.units[0].title : palace.title
        if (full(palace)) {
          names.push({ kind: '宫殿', name: chapter.name && chapterPalaces.length === 1 && chapter.name.length > own.length ? chapter.name : own })
          palaces += 1
          covered += 1
        } else {
          const picked = palace.units.filter((u) => wanted.has(`u:${u.unit_id}`))
          names.push(n === 1 && picked[0]
            ? { kind: '单元', name: picked[0].title }
            : { kind: '单元', name: `${palace.title}（${n} 个单元）` })
          units += n
        }
      }
    }
  }
  const title = !names.length ? '勾选范围'
    : names.length <= 2 ? names.map((n) => n.name).join('、')
      : `${names[0].name} 等 ${names.length} 处`
  const kinds = new Set(names.map((n) => n.kind))
  const kind = names.length === 1 ? names[0].kind : kinds.size === 1 ? `${names.length} 个${names[0].kind}` : '勾选范围'
  // 只有一处时，标题已经说明它是学科 / 章节，细节只补规模。
  const single = names.length === 1
  const sameKind = kinds.size === 1
  const detail = single || sameKind
    ? (names[0]?.kind === '学科' || names[0]?.kind === '章节') && covered > 1 ? `共 ${covered} 座宫殿` : ''
    : [
    subjects ? `${subjects} 个学科` : '',
    chapters ? `${chapters} 章` : '',
    palaces ? `${palaces} 座宫殿` : '',
    units ? `${units} 个单元` : '',
  ].filter(Boolean).join(' + ')
  return { title, kind, detail }
}

/**
 * 按「现在」的作答算一份成绩单。题数用本轮还在的题（progress），不信地图上可能过时的计数。
 * openWrongIds：补漏还没补完的错题。
 */
export function summarizeSettlement(
  session: QuizFlowSession,
  progress: QuizFlowProgress,
  keys: readonly BatchKey[] | null,
  options: { title?: string; openWrongIds: ReadonlySet<number>; ratingOf: (unit: QuizFlowUnit) => number | null },
): SettlementSummary {
  const inRound = new Set(progress.question_ids)
  const ids = (keys ? questionIdsInKeys(session, keys) : progress.question_ids).filter((id) => inRound.has(id))
  let answered = 0
  let correct = 0
  let wrong = 0
  let wrongOpen = 0
  for (const id of ids) {
    const state = progress.states[id]
    if (!state?.resolved) continue
    answered += 1
    if (state.correct === false) {
      wrong += 1
      if (options.openWrongIds.has(id)) wrongOpen += 1
    } else correct += 1
  }
  const units = unitsInKeys(session, keys).filter((unit) => unit.question_ids.length > 0)
  const rated = units
    .map((unit) => ({ unit_id: unit.unit_id, title: unit.title, rating: options.ratingOf(unit) }))
    .filter((line) => line.rating != null)
  const unratedTouched = units.filter((unit) => options.ratingOf(unit) == null
    && unit.question_ids.some((id) => progress.states[id]?.resolved)).length
  const scope = keys ? describeScope(session, keys) : null
  return {
    title: scope?.title ?? options.title ?? '本轮',
    scope_kind: scope?.kind ?? '本轮',
    scope_detail: scope?.detail ?? '',
    questions: ids.length,
    answered,
    correct,
    wrong,
    wrong_cleared: wrong - wrongOpen,
    units: units.length,
    rated,
    unrated_touched: unratedTouched,
  }
}

/** 结算前要提醒的事；全空 = 真的做完了，可以放心结算。 */
export function settlementWarnings(summary: SettlementSummary): { tone: 'warn' | 'info'; text: string }[] {
  const list: { tone: 'warn' | 'info'; text: string }[] = []
  const left = summary.questions - summary.answered
  if (left > 0) list.push({ tone: 'warn', text: `还有 ${left} 题没做，结算后本轮不再出这些题` })
  const openWrong = summary.wrong - summary.wrong_cleared
  if (openWrong > 0) list.push({ tone: 'warn', text: `${openWrong} 道错题的补漏还没做完，会留在补漏页继续，不会丢` })
  if (summary.unrated_touched > 0) list.push({ tone: 'info', text: `${summary.unrated_touched} 个单元做了题但没写进排期，复习时间不变` })
  return list
}

export function settledKeySet(scopes: readonly SettledScope[] | undefined): Set<BatchKey> {
  return new Set((scopes ?? []).flatMap((scope) => scope.keys))
}

/** 撤销结算：把这些键从所有结算记录里拿掉，空了的记录删掉。 */
export function unsettleKeys(scopes: readonly SettledScope[] | undefined, keys: readonly BatchKey[]): SettledScope[] {
  const drop = new Set(keys)
  return (scopes ?? [])
    .map((scope) => ({ ...scope, keys: scope.keys.filter((key) => !drop.has(key)) }))
    .filter((scope) => scope.keys.length > 0)
}

/** 成绩单的一句评语。 */
export function settlementGrade(summary: SettlementSummary): { label: string; tone: 'ok' | 'amber' | 'bad' } {
  if (!summary.answered) return { label: '收工', tone: 'amber' }
  const rate = summary.correct / summary.answered
  if (rate >= 1) return { label: '满分通关', tone: 'ok' }
  if (summary.wrong > 0 && summary.wrong_cleared === summary.wrong && rate >= 0.6) return { label: '错题全清', tone: 'ok' }
  if (rate >= 0.9) return { label: '漂亮', tone: 'ok' }
  if (rate >= 0.75) return { label: '稳了', tone: 'amber' }
  if (rate >= 0.6) return { label: '过关', tone: 'amber' }
  return { label: '再刷一遍', tone: 'bad' }
}
