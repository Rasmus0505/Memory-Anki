import { useMemo, useState } from 'react'
import { Plus, X } from 'lucide-react'
import { Button } from '@/shared/components/ui/button'
import { toast } from '@/shared/feedback/toast'
import { cn } from '@/shared/lib/utils'
import { addPointEdgeApi, deletePointEdgeApi, updatePointEdgeApi } from '../api/learningEngineApi'
import type { EditableEdgeKind, PalaceGraph, PointEdge, PointStatus } from '../model/types'
import { POINT_STATUS_LABELS, keepsFor, type PalacePoint } from './usePalaceKnowledge'

const DEPTH = ['没学', '认得', '会辨', '会用', '能迁移']

const KIND_LABELS: Record<EditableEdgeKind, string> = {
  prereq_hard: '必须先会',
  prereq_soft: '最好先会',
  confusable: '容易搞混',
  contrast: '对比着记',
  causal: '因果',
}
const KINDS = Object.keys(KIND_LABELS) as EditableEdgeKind[]

export const STATUS_DOT: Record<PointStatus, string> = {
  fog: 'bg-muted-foreground/25',
  fresh: 'bg-sky-400',
  amber: 'bg-amber-400',
  red: 'bg-destructive',
  green: 'bg-emerald-500',
  gold: 'bg-gradient-to-br from-yellow-200 via-amber-400 to-amber-600',
}

/** 没选中知识点时的图例。 */
export function KnowledgeLegend() {
  return (
    <div className="flex flex-col gap-2 text-xs text-muted-foreground">
      <ul className="grid grid-cols-2 gap-x-3 gap-y-1.5">
        {(Object.keys(STATUS_DOT) as PointStatus[]).map((status) => (
          <li key={status} className="flex items-center gap-1.5">
            <span className={cn('size-2.5 shrink-0 rounded-full', STATUS_DOT[status])} />
            {status === 'amber' ? '快忘了' : POINT_STATUS_LABELS[status]}
          </li>
        ))}
      </ul>
      <p>点导图上的卡片，看它的前置、易混和因果关系，也可以在这里改。</p>
    </div>
  )
}

/** 一个知识点的状态 + 关系列表（按类型分组，附理由），可删、改类型、补一条（白皮书 D14）。 */
export function PointRelationsPanel({
  graph,
  point,
  onChanged,
  onFocusNode,
}: {
  graph: PalaceGraph
  point: PalacePoint
  onChanged: () => void
  onFocusNode: (nodeUid: string) => void
}) {
  const names = useMemo(() => {
    const map = new Map<string, { name: string; node?: string; outside?: boolean }>()
    for (const p of graph.points) map.set(p.id, { name: p.name, node: p.node_uids[0] })
    for (const p of graph.external) map.set(p.id, { name: p.name, outside: true })
    return map
  }, [graph])
  const edges = graph.edges.filter((e) => e.src === point.id || e.dst === point.id)
  const groups = KINDS.map((kind) => ({ kind, items: edges.filter((e) => e.kind === kind) })).filter((g) => g.items.length)

  const run = async (action: () => Promise<unknown>, done: string) => {
    try {
      await action()
      toast.success(done)
      onChanged()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '没改成，稍后再试')
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <span className={cn('size-2.5 shrink-0 rounded-full', STATUS_DOT[point.status])} />
          <span className="min-w-0 truncate text-sm font-medium" title={point.name}>{point.name}</span>
        </div>
        <p className="text-xs text-muted-foreground">
          {POINT_STATUS_LABELS[point.status]}
          {point.recall != null ? ` · 想起把握 ${Math.round(point.recall * 100)}%` : ''}
          {point.stability_days != null ? ` · ${keepsFor(point.stability_days)}` : ''}
          {point.depth ? ` · ${DEPTH[point.depth]}` : ''}
        </p>
        {point.genes.length ? <p className="text-xs text-destructive">常犯：{point.genes.join('、')}</p> : null}
      </div>

      {groups.length ? (
        groups.map((group) => (
          <section key={group.kind} className="flex flex-col gap-1">
            <h4 className="text-xs font-medium text-muted-foreground">{KIND_LABELS[group.kind]}</h4>
            <ul className="flex flex-col gap-1">
              {group.items.map((edge) => (
                <EdgeRow
                  key={edge.id}
                  edge={edge}
                  pointId={point.id}
                  other={names.get(edge.src === point.id ? edge.dst : edge.src)}
                  onFocusNode={onFocusNode}
                  onKind={(kind) => void run(() => updatePointEdgeApi(edge.id, { kind }), '关系已改')}
                  onDelete={() => void run(() => deletePointEdgeApi(edge.id), '关系已删，之后 AI 建网也不会再加回来')}
                />
              ))}
            </ul>
          </section>
        ))
      ) : (
        <p className="text-xs text-muted-foreground">还没有关系。点「AI 精划」让 AI 挖，或者自己补一条。</p>
      )}

      <AddEdgeForm
        graph={graph}
        point={point}
        onAdd={(other, kind, reason) =>
          // 前置关系：选中的那个点要先学（other → 当前点）
          run(() => addPointEdgeApi(kind.startsWith('prereq') ? { src: other, dst: point.id, kind, reason } : { src: point.id, dst: other, kind, reason }), '关系已加上')}
      />
    </div>
  )
}

function EdgeRow({
  edge,
  pointId,
  other,
  onFocusNode,
  onKind,
  onDelete,
}: {
  edge: PointEdge
  pointId: string
  other?: { name: string; node?: string; outside?: boolean }
  onFocusNode: (nodeUid: string) => void
  onKind: (kind: EditableEdgeKind) => void
  onDelete: () => void
}) {
  // 边 src → dst 表示 src 是 dst 的前置
  const direction = edge.kind.startsWith('prereq') ? (edge.dst === pointId ? '前置' : '后续') : ''
  return (
    <li className="group -mx-2 flex items-start gap-2 rounded-md px-2 py-1.5 hover:bg-accent/60">
      <div className="min-w-0 flex-1">
        <button
          type="button"
          disabled={!other?.node}
          onClick={() => other?.node && onFocusNode(other.node)}
          className="max-w-full truncate text-left text-sm enabled:hover:underline disabled:cursor-default"
          title={other?.name}
        >
          {direction ? <span className="mr-1 text-xs text-muted-foreground">{direction}</span> : null}
          {other?.name ?? '另一个知识点'}
          {other?.outside ? <span className="ml-1 text-xs text-muted-foreground">（别的宫殿）</span> : null}
        </button>
        {edge.reason ? <p className="text-xs leading-snug text-muted-foreground">{edge.reason}</p> : null}
      </div>
      <select
        aria-label="改关系类型"
        className="h-7 shrink-0 rounded-md border bg-background px-1 text-xs opacity-70 group-hover:opacity-100"
        value={edge.kind}
        onChange={(event) => onKind(event.target.value as EditableEdgeKind)}
      >
        {KINDS.map((k) => <option key={k} value={k}>{KIND_LABELS[k]}</option>)}
      </select>
      <button type="button" aria-label="删除这条关系" onClick={onDelete} className="mt-1 shrink-0 text-muted-foreground hover:text-destructive">
        <X className="size-4" />
      </button>
    </li>
  )
}

function AddEdgeForm({
  graph,
  point,
  onAdd,
}: {
  graph: PalaceGraph
  point: PalacePoint
  onAdd: (dst: string, kind: EditableEdgeKind, reason: string) => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [target, setTarget] = useState('')
  const [kind, setKind] = useState<EditableEdgeKind>('confusable')
  const [reason, setReason] = useState('')
  const options = graph.points.filter((p) => p.id !== point.id)
  const picked = options.find((p) => p.name === target)
  if (!open) {
    return (
      <Button size="sm" variant="outline" className="self-start" onClick={() => setOpen(true)}>
        <Plus className="size-3.5" />补一条
      </Button>
    )
  }
  return (
    <form
      className="flex flex-col gap-2 rounded-lg border p-2"
      onSubmit={(event) => {
        event.preventDefault()
        if (!picked) return
        void onAdd(picked.id, kind, reason).then(() => {
          setOpen(false)
          setTarget('')
          setReason('')
        })
      }}
    >
      <input
        list={`le-points-${point.id}`}
        value={target}
        onChange={(event) => setTarget(event.target.value)}
        placeholder="和哪个知识点？输入搜索"
        className="h-8 rounded-md border bg-background px-2 text-sm"
        autoFocus
      />
      <datalist id={`le-points-${point.id}`}>
        {options.slice(0, 400).map((p) => <option key={p.id} value={p.name} />)}
      </datalist>
      <div className="flex gap-2">
        <select
          aria-label="关系类型"
          className="h-8 rounded-md border bg-background px-1 text-sm"
          value={kind}
          onChange={(event) => setKind(event.target.value as EditableEdgeKind)}
        >
          {KINDS.map((k) => <option key={k} value={k}>{k.startsWith('prereq') ? `是前置（${KIND_LABELS[k]}）` : KIND_LABELS[k]}</option>)}
        </select>
        <input
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          placeholder="理由（可不填）"
          className="h-8 min-w-0 flex-1 rounded-md border bg-background px-2 text-sm"
        />
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>取消</Button>
        <Button type="submit" size="sm" disabled={!picked}>加上</Button>
      </div>
    </form>
  )
}
