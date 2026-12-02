import { useEffect, useMemo, useState } from 'react'
import { Button } from '@/shared/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/components/ui/dialog'
import { prefersReducedMotion } from '@/shared/lib/prefersReducedMotion'
import { cn } from '@/shared/lib/utils'
import {
  buildSettlementMeridian,
  type MeridianNode,
  type MeridianNodeState,
} from './settlementMeridianModel'
import type { PalaceLiveSnapshot } from './unitStatusModel'
import './settlementMeridian.css'

const STEP_MS = 360
const STATE_LABEL: Record<MeridianNodeState, string> = {
  untouched: '未接触',
  learning: '在学',
  mastered: '已掌握',
  conquered: '攻克',
}
const NODE_CLASS: Record<MeridianNodeState, string> = {
  untouched: '',
  learning: 'sm-learning',
  mastered: 'sm-mastered',
  conquered: 'sm-conquered',
}

function shortLabel(title: string): string {
  const text = title.trim()
  return text.length > 7 ? `${text.slice(0, 6)}…` : text
}

export function SettlementMeridian({
  palace,
  open,
  onOpenChange,
}: {
  palace: PalaceLiveSnapshot | null
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const meridian = useMemo(
    () => (palace ? buildSettlementMeridian(palace) : null),
    [palace],
  )
  const timeline = useMemo(() => {
    if (!meridian) return []
    const steps: Array<{ kind: 'node' | 'link'; index: number }> = []
    meridian.nodes.forEach((_node, index) => {
      steps.push({ kind: 'node', index })
      if (index < meridian.links.length) steps.push({ kind: 'link', index })
    })
    return steps
  }, [meridian])

  const [step, setStep] = useState(0)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const palaceKey = palace?.palaceId ?? null

  // 每次打开结算页都从零开始「打通」一遍；减少动态效果时直接到终态。
  useEffect(() => {
    if (!open) return
    setSelectedId(null)
    if (prefersReducedMotion()) {
      setStep(timeline.length)
      return
    }
    setStep(0)
  }, [open, palaceKey, timeline.length])

  useEffect(() => {
    if (!open || step >= timeline.length) return
    if (prefersReducedMotion()) return
    const timer = window.setTimeout(() => setStep((current) => current + 1), STEP_MS)
    return () => window.clearTimeout(timer)
  }, [open, step, timeline.length])

  if (!palace || !meridian) return null

  const passed = meridian.counts.mastered + meridian.counts.conquered
  const selected = selectedId ? meridian.nodes.find((node) => node.unitId === selectedId) ?? null : null
  const headline = meridian.cleared ? `「${palace.title}」打通` : `「${palace.title}」结算`
  const summary = `已掌握 ${passed}/${meridian.nodes.length}${meridian.counts.conquered > 0 ? ` · 攻克 ${meridian.counts.conquered}` : ''}${meridian.counts.learning > 0 ? ` · 卡点 ${meridian.counts.learning}` : ''}`

  const shown = (kind: 'node' | 'link', index: number) =>
    timeline.findIndex((item) => item.kind === kind && item.index === index) < step

  const selectNode = (node: MeridianNode) => setSelectedId((current) => (current === node.unitId ? null : node.unitId))

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{headline}</DialogTitle>
          <DialogDescription>{summary}</DialogDescription>
        </DialogHeader>

        <svg
          viewBox={`0 0 ${meridian.width} ${meridian.height}`}
          width="100%"
          role="img"
          aria-label={`${palace.title} 学习经脉，${summary}`}
          className="block h-auto"
        >
          {meridian.links.map((link) => {
            const className = cn(
              'sm-link',
              link.stalled ? 'sm-stall' : link.lit ? 'sm-lit' : 'sm-dark',
              shown('link', link.fromIndex) && 'sm-shown',
            )
            return <path key={`link-${link.fromIndex}`} className={className} d={link.path} pathLength={1} />
          })}

          {meridian.nodes.map((node, index) => {
            const isSelected = node.unitId === selectedId
            return (
              <g
                key={node.unitId}
                role="button"
                tabIndex={0}
                aria-label={`${node.title}：${STATE_LABEL[node.state]}`}
                aria-pressed={isSelected}
                className={cn(
                  'sm-node',
                  NODE_CLASS[node.state],
                  shown('node', index) && 'sm-shown',
                  isSelected && 'sm-node-selected',
                )}
                onClick={() => selectNode(node)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    selectNode(node)
                  }
                }}
              >
                {node.state === 'learning' ? <circle className="sm-pulse" cx={node.x} cy={node.y} r={16} /> : null}
                {node.state === 'conquered' ? <circle className="sm-halo" cx={node.x} cy={node.y} r={22} /> : null}
                <circle className="sm-core" cx={node.x} cy={node.y} r={14} />
                <text className="sm-label" x={node.x} y={node.y + 36} textAnchor="middle">
                  {shortLabel(node.title)}
                </text>
              </g>
            )
          })}
        </svg>

        <div aria-live="polite" className="min-h-5 text-sm text-foreground">
          {selected ? (
            <span>
              {selected.title} · {STATE_LABEL[selected.state]} · {selected.detail}
            </span>
          ) : null}
        </div>

        <DialogFooter>
          <Button type="button" onClick={() => onOpenChange(false)}>
            继续刷题
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
