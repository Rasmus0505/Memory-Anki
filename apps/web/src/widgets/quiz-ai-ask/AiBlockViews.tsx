import { useMemo, type ReactNode } from 'react'
import { Check, X } from 'lucide-react'
import { cn } from '@/shared/lib/utils'
import {
  parseCompareRows,
  parseListItems,
  parseOptionRows,
  parseTable,
  parseTimelineRows,
  type AiBlockKind,
  type AiVerdict,
} from './aiBlocks'
import { renderAiInline } from './aiMarkdown'

/** 单行 Markdown（加粗、行内代码），已经过 DOMPurify。 */
export function Inline({ text, className }: { text: string; className?: string }) {
  const html = useMemo(() => renderAiInline(text), [text])
  // Sanitized by DOMPurify in renderAiInline.
  return <span className={className} dangerouslySetInnerHTML={{ __html: html }} />
}

const VERDICT_STYLE: Record<AiVerdict, { chip: string; row: string }> = {
  ok: { chip: 'bg-qf-ok text-qf-ink-on-accent', row: 'border-qf-ok/45 bg-qf-ok/10' },
  bad: { chip: 'bg-qf-bad text-white', row: 'border-qf-border bg-transparent' },
  neutral: { chip: 'bg-qf-glass text-qf-muted', row: 'border-qf-border bg-transparent' },
}

/** 逐项解析：每个选项一行，对的高亮，错的把理由写清楚。 */
function OptionRows({ body }: { body: string }) {
  const rows = parseOptionRows(body)
  if (!rows) return null
  return (
    <ul className="flex flex-col gap-1.5">
      {rows.map((row, index) => (
        <li key={index} className={cn('flex items-start gap-2.5 rounded-xl border px-2.5 py-2', VERDICT_STYLE[row.verdict].row)}>
          <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-qf-elevated text-[12px] font-bold text-qf-ink-strong">{row.label.slice(0, 2)}</span>
          <span className="min-w-0 flex-1 text-[14px] leading-relaxed text-qf-ink"><Inline text={row.reason || (row.verdict === 'ok' ? '正确' : '')} /></span>
          <span className={cn('mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full', VERDICT_STYLE[row.verdict].chip)} aria-label={row.verdict === 'ok' ? '正确' : row.verdict === 'bad' ? '错误' : ''}>
            {row.verdict === 'ok' ? <Check className="size-3.5" strokeWidth={3} /> : row.verdict === 'bad' ? <X className="size-3.5" strokeWidth={3} /> : null}
          </span>
        </li>
      ))}
    </ul>
  )
}

/** 要点：带序号的几行，一眼数得清。 */
function NumberedPoints({ body }: { body: string }) {
  const items = parseListItems(body)
  if (!items) return null
  return (
    <ol className="flex flex-col gap-1.5">
      {items.map((item, index) => (
        <li key={index} className="flex items-start gap-2.5">
          <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-qf-sky/20 text-[11px] font-bold text-qf-sky">{index + 1}</span>
          <Inline text={item} className="min-w-0 flex-1 text-[14.5px] leading-relaxed text-qf-ink" />
        </li>
      ))}
    </ol>
  )
}

/** 时间脉络：竖线串起各个节点，年份醒目。 */
function Timeline({ body }: { body: string }) {
  const rows = parseTimelineRows(body)
  if (!rows) return null
  return (
    <ol className="relative ml-1 flex flex-col gap-3 border-l border-qf-border-strong pl-4">
      {rows.map((row, index) => (
        <li key={index} className="relative">
          <span className="absolute -left-[21px] top-1.5 size-2.5 rounded-full bg-qf-amber ring-2 ring-qf-sheet" />
          <p className="flex flex-wrap items-baseline gap-x-2 text-[14px] leading-snug">
            <span className="font-bold tabular-nums text-qf-amber">{row.when}</span>
            <Inline text={row.title} className="font-semibold text-qf-ink-strong" />
          </p>
          {row.note ? <Inline text={row.note} className="mt-0.5 block text-[13.5px] leading-relaxed text-qf-muted" /> : null}
        </li>
      ))}
    </ol>
  )
}

/** 对照表：横向可滚动，第一列固定，手机上也不挤。 */
function CompareTable({ body }: { body: string }) {
  const table = parseTable(body)
  if (!table) return null
  return (
    <div className="-mx-1 overflow-x-auto rounded-xl border border-qf-border">
      <table className="w-full min-w-max border-collapse text-left text-[13.5px] leading-snug">
        <thead>
          <tr className="bg-qf-elevated">
            {table.head.map((cell, index) => (
              <th key={index} className={cn('px-3 py-2 font-semibold text-qf-ink-strong', index === 0 && 'sticky left-0 bg-qf-elevated')}>
                <Inline text={cell} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row, rowIndex) => (
            <tr key={rowIndex} className="border-t border-qf-border align-top">
              {row.map((cell, index) => (
                <td key={index} className={cn('max-w-64 px-3 py-2 text-qf-ink', index === 0 && 'sticky left-0 bg-qf-sheet font-semibold text-qf-ink-strong')}>
                  <Inline text={cell} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** 易混对比：每条把几个易混概念并排成卡片。 */
function CompareCards({ body }: { body: string }) {
  const rows = parseCompareRows(body)
  if (!rows) return null
  return (
    <div className="flex flex-col gap-2">
      {rows.map((cells, rowIndex) => (
        <div key={rowIndex} className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${Math.min(cells.length, 3)}, minmax(0, 1fr))` }}>
          {cells.slice(0, 3).map((cell, index) => (
            <div key={index} className="rounded-xl bg-qf-elevated px-2.5 py-2 text-[13.5px] leading-relaxed text-qf-ink">
              <Inline text={cell} />
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

const BODY_RENDERERS: Partial<Record<AiBlockKind, (props: { body: string }) => ReactNode>> = {
  options: OptionRows,
  points: NumberedPoints,
  timeline: Timeline,
  table: CompareTable,
  compare: CompareCards,
}

/** 这种块有专门的版式时返回渲染结果；内容解析不出来返回 null，由调用方退回 Markdown。 */
export function renderStructuredBody(kind: AiBlockKind, body: string): ReactNode | null {
  const Renderer = BODY_RENDERERS[kind]
  if (!Renderer || !body.trim()) return null
  const node = Renderer({ body })
  return node
}
