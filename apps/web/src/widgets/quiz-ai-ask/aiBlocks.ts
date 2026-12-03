/**
 * 「AI 问」的回答格式：AI 按约定把答案分成「块」，界面把每块渲染成卡片。
 *
 *   ::: 结论
 *   一两句话的直接答案
 *   :::
 *
 * 流式输出时最后一块可能还没写完（没有结尾的 :::），照样先渲染出来。
 * AI 没按格式写（旧对话、换了不听话的模型）时，整段当普通 Markdown 显示。
 */
export type AiBlockKind =
  | 'conclusion' | 'options' | 'points' | 'wrong' | 'compare' | 'table' | 'timeline'
  | 'mindmap' | 'mnemonic' | 'exam' | 'warn' | 'other'

export interface AiBlockMeta {
  kind: AiBlockKind
  label: string
}

const BLOCK_META: Record<string, AiBlockMeta> = {
  结论: { kind: 'conclusion', label: '结论' },
  选项: { kind: 'options', label: '逐项解析' },
  要点: { kind: 'points', label: '要点' },
  错因: { kind: 'wrong', label: '错因' },
  对比: { kind: 'compare', label: '易混对比' },
  表格: { kind: 'table', label: '对照表' },
  时间线: { kind: 'timeline', label: '时间脉络' },
  导图: { kind: 'mindmap', label: '挂回导图' },
  口诀: { kind: 'mnemonic', label: '记忆抓手' },
  考法: { kind: 'exam', label: '考研怎么考' },
  提醒: { kind: 'warn', label: '提醒' },
}

export type AiSegment =
  | { type: 'text'; text: string }
  | { type: 'block'; meta: AiBlockMeta; name: string; body: string; open: boolean }

const OPEN = /^\s*:::\s*([^\s:][^:]*?)\s*$/
const CLOSE = /^\s*:::\s*$/

export function parseAiBlocks(text: string): AiSegment[] {
  const segments: AiSegment[] = []
  let loose: string[] = []
  let block: { name: string; lines: string[] } | null = null
  const flushLoose = () => {
    const joined = loose.join('\n').trim()
    if (joined) segments.push({ type: 'text', text: joined })
    loose = []
  }
  for (const line of (text || '').split('\n')) {
    if (block) {
      if (CLOSE.test(line)) {
        segments.push(makeBlock(block.name, block.lines, false))
        block = null
      } else {
        block.lines.push(line)
      }
      continue
    }
    const open = OPEN.exec(line)
    if (open) {
      flushLoose()
      block = { name: open[1], lines: [] }
    } else {
      loose.push(line)
    }
  }
  if (block) segments.push(makeBlock(block.name, block.lines, true))
  flushLoose()
  return segments
}

function makeBlock(name: string, lines: string[], open: boolean): AiSegment {
  return {
    type: 'block',
    name,
    meta: BLOCK_META[name] ?? { kind: 'other', label: name },
    body: lines.join('\n').trim(),
    open,
  }
}

/** 没有块标记的回答（旧对话等）：照普通 Markdown 显示。 */
export function hasAiBlocks(segments: readonly AiSegment[]) {
  return segments.some((segment) => segment.type === 'block')
}

/** 复制 / 追加到解析 / 折叠条用：把块还原成「【结论】…」的纯文本。 */
export function aiBlocksToPlainText(text: string): string {
  const segments = parseAiBlocks(text)
  if (!hasAiBlocks(segments)) return text
  return segments
    .map((segment) => (segment.type === 'text' ? segment.text : `【${segment.meta.label}】\n${segment.body}`))
    .join('\n\n')
    .trim()
}

// ─── 块内容的结构化解析（解析不出来就返回 null，界面退回普通 Markdown） ───────────

const LIST_ITEM = /^\s*(?:[-*•]|\d+[.、)])\s+(.*)$/

/** 「- 一」「1. 二」这样的列表；有非列表文字就返回 null。续行（缩进或普通句子）并入上一条。 */
export function parseListItems(body: string): string[] | null {
  const items: string[] = []
  for (const line of body.split('\n')) {
    if (!line.trim()) continue
    const match = LIST_ITEM.exec(line)
    if (match) items.push(match[1].trim())
    else if (items.length && /^\s+/.test(line)) items[items.length - 1] += ` ${line.trim()}`
    else return null
  }
  return items.length ? items : null
}

/** 一行按「｜」或「|」切开成几格。 */
export function splitCells(line: string): string[] {
  return line.split(/[｜|]/).map((cell) => cell.trim()).filter((cell, index, all) => cell || (index > 0 && index < all.length - 1))
}

export type AiVerdict = 'ok' | 'bad' | 'neutral'

export interface AiOptionRow {
  label: string
  verdict: AiVerdict
  reason: string
}

const OK_WORDS = /^(✓|✔|√|对|正确|是|选|应选)/
const BAD_WORDS = /^(✗|✘|×|错|错误|否|不选|排除)/

/** 「- A｜✓｜理由」：逐项解析。判断词可以是 ✓/✗/对/错/正确/错误。 */
export function parseOptionRows(body: string): AiOptionRow[] | null {
  const items = parseListItems(body)
  if (!items) return null
  const rows: AiOptionRow[] = []
  for (const item of items) {
    const cells = splitCells(item)
    if (cells.length < 2) return null
    const [label, second, ...rest] = cells
    const verdict: AiVerdict = OK_WORDS.test(second) ? 'ok' : BAD_WORDS.test(second) ? 'bad' : 'neutral'
    rows.push({ label, verdict, reason: (verdict === 'neutral' ? [second, ...rest] : rest).join('｜') })
  }
  return rows
}

export interface AiTimelineRow {
  when: string
  title: string
  note: string
}

/** 「- 1902｜壬寅学制｜说明」：时间脉络。 */
export function parseTimelineRows(body: string): AiTimelineRow[] | null {
  const items = parseListItems(body)
  if (!items) return null
  const rows: AiTimelineRow[] = []
  for (const item of items) {
    const cells = splitCells(item)
    if (cells.length < 2) return null
    rows.push({ when: cells[0], title: cells[1], note: cells.slice(2).join('｜') })
  }
  return rows
}

export interface AiTable {
  head: string[]
  rows: string[][]
}

/** Markdown 管道表格；格式不对返回 null。 */
export function parseTable(body: string): AiTable | null {
  const lines = body.split('\n').map((line) => line.trim()).filter(Boolean)
  if (lines.length < 3 || !lines.every((line) => line.includes('|'))) return null
  const cells = (line: string) => line.replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim())
  if (!cells(lines[1]).every((cell) => /^:?-{2,}:?$/.test(cell))) return null
  const head = cells(lines[0])
  const rows = lines.slice(2).map((line) => {
    const row = cells(line)
    while (row.length < head.length) row.push('')
    return row.slice(0, head.length)
  })
  return head.length >= 2 ? { head, rows } : null
}

/** 「- **甲**：特点 ｜ **乙**：特点」：易混对比，每条一行，按「｜」分成并排的卡片。 */
export function parseCompareRows(body: string): string[][] | null {
  const items = parseListItems(body)
  if (!items) return null
  const rows = items.map(splitCells)
  return rows.every((row) => row.length >= 2) ? rows : null
}
