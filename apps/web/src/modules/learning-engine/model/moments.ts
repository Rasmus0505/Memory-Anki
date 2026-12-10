import type { EngineMoment } from './types'

export const DEPTH_LABELS = ['没学', '认得', '会辨', '会用', '能迁移']
export const ERROR_LABELS: Record<string, string> = {
  memory_gap: '没记住',
  confusion: '相近概念搞混',
  misattribution: '张冠李戴',
  relation_flip: '因果 / 先后颠倒',
  qualifier_trap: '限定词陷阱',
  misread: '审题失误',
  reasoning_gap: '推理断了',
}
export interface MomentLine { key: string; text: string; detail?: string; tone: 'ok' | 'bad' | 'gold' | 'sky' | 'violet' | 'muted'; big?: boolean }

function quote(name: string) {
  const short = name.length > 14 ? `${name.slice(0, 13)}…` : name
  return `「${short}」`
}

/** 答后瞬间 → 最多两行字（按分量排序：里程碑 > 升级 > 治好 > 解锁 > 诊断 > 涟漪）。 */
export function momentLines(moment: EngineMoment, guessed: boolean): MomentLine[] {
  const lines: MomentLine[] = []
  if (guessed) {
    lines.push({ key: 'guess', text: '记为蒙对：不算掌握，稍后换个问法复验', tone: 'violet' })
  }
  for (const m of moment.milestones.slice(0, 1)) {
    lines.push({ key: `ms-${m.point_id}`, text: `${quote(m.name)}能记 ${Math.round(m.to_days)} 天了`, detail: `记忆稳定性 ${m.from_days} → ${m.to_days} 天`, tone: 'gold', big: true })
  }
  for (const d of moment.depth_up.slice(0, 1)) {
    lines.push({ key: `dp-${d.point_id}`, text: `${quote(d.name)}升到「${DEPTH_LABELS[d.depth] ?? d.depth}」`, tone: 'gold', big: d.depth >= 4 })
  }
  for (const c of moment.cured.slice(0, 1)) {
    lines.push({ key: `cu-${c.point_id}`, text: `${quote(c.name)}的「${ERROR_LABELS[c.error_type] ?? c.error_type}」老毛病治好了`, tone: 'ok' })
  }
  for (const u of moment.unlocked.slice(0, 1)) {
    lines.push({ key: `un-${u.point_id}`, text: `点亮新点${quote(u.name)}`, tone: 'sky' })
  }
  if (moment.diagnosis && moment.correct === false) {
    const suspects = moment.diagnosis.suspects.slice(0, 2)
    const type = moment.diagnosis.error_type ? ERROR_LABELS[moment.diagnosis.error_type] : null
    const head = suspects.length > 1
      ? `可能卡在${suspects.map((s) => `${quote(s.name)}${Math.round(s.p * 100)}%`).join(' / ')}`
      : suspects.length ? `卡在${quote(suspects[0].name)}` : '已记下'
    lines.push({ key: 'dx', text: `${head}${type ? ` · ${type}` : ''} · 稍后再考`, tone: 'bad' })
  }
  if (moment.ripple.length && moment.correct) {
    const names = moment.ripple.map((r) => r.name).filter(Boolean)
    lines.push({ key: 'rp', text: `顺带巩固了 ${moment.ripple.length} 个点`, detail: names.join('、'), tone: 'ok' })
  }
  if (moment.retired) lines.push({ key: 'rt', text: '这题你已很熟，之后换新问法考', tone: 'muted' })
  return lines.slice(0, 2)
}

