import { useState } from 'react'
import { Check, GripVertical, LoaderCircle, Pencil, RotateCcw, Sparkles, Trash2, X } from 'lucide-react'
import { Button } from '@/shared/components/ui/button'
import { Input } from '@/shared/components/ui/input'
import { Textarea } from '@/shared/components/ui/textarea'
import { cn } from '@/shared/lib/utils'
import type { Blueprint, BlueprintPoint } from './blueprintModel'

/**
 * 命题蓝图：出题前先看 AI 打算考哪几个点，可以删掉不想考的、改掉问法。
 *
 * 视觉上是「中心是错题、周围是考点」的分支结构，但不用宫殿编辑器的导图引擎：
 * 蓝图只有 2~4 个节点，引入完整画布是杀鸡用牛刀。这里用 CSS 分支线 + 卡片，
 * 拖到右侧回收区即删除，双击文字即改写。
 */
export function BlueprintBoard({
  blueprint,
  wrongStem,
  wrongNote,
  busy,
  onChange,
  onConfirm,
  onRegenerate,
  onCancel,
}: {
  blueprint: Blueprint
  wrongStem: string
  /** 错在哪一句话提示 */
  wrongNote?: string
  busy?: boolean
  onChange: (next: Blueprint) => void
  onConfirm: () => void
  onRegenerate?: () => void
  onCancel?: () => void
}) {
  const [dragging, setDragging] = useState<string | null>(null)
  const [overTrash, setOverTrash] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)

  const points = blueprint.points
  const canConfirm = points.length > 0 && !busy

  const removePoint = (id: string) => {
    onChange({ points: points.filter((item) => item.id !== id) })
  }

  const updatePoint = (id: string, patch: Partial<BlueprintPoint>) => {
    onChange({ points: points.map((item) => (item.id === id ? { ...item, ...patch } : item)) })
  }

  const restoreAll = () => {
    onChange({ points: blueprint.points })
  }

  return (
    <div className="flex flex-col gap-4" data-testid="blueprint-board">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
            <Sparkles className="size-4 text-ai-accent" aria-hidden="true" />
            命题蓝图
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            出题前先看 AI 打算考什么。拖到右下角删掉不想考的点，双击文字可以改。
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {onRegenerate ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 text-xs"
              disabled={busy}
              onClick={onRegenerate}
            >
              <RotateCcw className="size-3.5" aria-hidden="true" />
              换一批
            </Button>
          ) : null}
          {onCancel ? (
            <Button type="button" size="sm" variant="ghost" className="h-7 text-xs" disabled={busy} onClick={onCancel}>
              取消
            </Button>
          ) : null}
        </div>
      </header>

      {/* 中心节点：你做错的那道题 */}
      <div className="rounded-xl border border-border bg-muted/40 px-3.5 py-2.5">
        <p className="text-[11px] font-medium text-muted-foreground">这道题你做错了</p>
        <p className="mt-1 line-clamp-3 text-xs leading-relaxed text-foreground">{wrongStem}</p>
        {wrongNote ? <p className="mt-1 text-[11px] text-muted-foreground">{wrongNote}</p> : null}
      </div>

      {points.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border px-4 py-8 text-center">
          <p className="text-sm text-muted-foreground">所有考点都删掉了。</p>
          {onRegenerate ? (
            <Button type="button" size="sm" variant="outline" className="mt-3" onClick={onRegenerate}>
              让 AI 重新想
            </Button>
          ) : null}
        </div>
      ) : (
        <ul className="flex flex-col gap-2.5" aria-label="考点列表">
          {points.map((item, index) => (
            <li
              key={item.id}
              draggable={!busy && editing !== item.id}
              onDragStart={(event) => {
                setDragging(item.id)
                event.dataTransfer.effectAllowed = 'move'
                event.dataTransfer.setData('text/plain', item.id)
              }}
              onDragEnd={() => {
                setDragging(null)
                setOverTrash(false)
              }}
              className={cn(
                'group relative rounded-xl border border-border bg-card px-3.5 py-3 transition-opacity',
                dragging === item.id && 'opacity-40',
              )}
            >
              <div className="flex items-start gap-2">
                <GripVertical
                  className="mt-0.5 size-4 shrink-0 cursor-grab text-muted-foreground/60 group-hover:text-muted-foreground"
                  aria-hidden="true"
                />
                <div className="min-w-0 flex-1">
                  {editing === item.id ? (
                    <PointEditor
                      point={item}
                      onDone={(patch) => {
                        if (patch) updatePoint(item.id, patch)
                        setEditing(null)
                      }}
                    />
                  ) : (
                    <>
                      <div className="flex items-start justify-between gap-2">
                        <p
                          onDoubleClick={() => !busy && setEditing(item.id)}
                          className="text-sm font-medium leading-snug text-foreground"
                          title="双击可以改写"
                        >
                          <span className="mr-1.5 text-xs text-muted-foreground">{index + 1}.</span>
                          {item.point}
                        </p>
                        <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="size-6"
                            disabled={busy}
                            onClick={() => setEditing(item.id)}
                            aria-label={`改写考点 ${index + 1}`}
                          >
                            <Pencil className="size-3.5" />
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="size-6 text-muted-foreground hover:text-destructive"
                            disabled={busy}
                            onClick={() => removePoint(item.id)}
                            aria-label={`删掉考点 ${index + 1}`}
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        </div>
                      </div>
                      {item.ask ? (
                        <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                          <span className="font-medium text-foreground/70">怎么问：</span>
                          {item.ask}
                        </p>
                      ) : null}
                      {item.traps.length ? (
                        <ul className="mt-2 flex flex-col gap-1">
                          {item.traps.map((trap, trapIndex) => (
                            <li key={trapIndex} className="flex items-start gap-1.5 text-xs text-muted-foreground">
                              <span aria-hidden="true" className="mt-1 size-1 shrink-0 rounded-full bg-muted-foreground/50" />
                              <span>{trap}</span>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {/* 拖到这里删除 */}
      {points.length > 0 ? (
        <div
          onDragOver={(event) => {
            event.preventDefault()
            event.dataTransfer.dropEffect = 'move'
            setOverTrash(true)
          }}
          onDragLeave={() => setOverTrash(false)}
          onDrop={(event) => {
            event.preventDefault()
            const id = event.dataTransfer.getData('text/plain') || dragging
            setOverTrash(false)
            setDragging(null)
            if (id) removePoint(id)
          }}
          className={cn(
            'flex items-center justify-center gap-1.5 rounded-xl border border-dashed px-4 py-3 text-xs transition-colors',
            overTrash
              ? 'border-destructive bg-destructive/10 text-destructive'
              : 'border-border text-muted-foreground',
          )}
        >
          <Trash2 className="size-3.5" aria-hidden="true" />
          把不想考的考点拖到这里删掉
        </div>
      ) : null}

      <footer className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          {points.length ? `确认后按这 ${points.length} 个考点出题` : '至少留一个考点'}
        </p>
        <div className="flex items-center gap-1.5">
          {points.length === 0 && blueprint.points.length > 0 ? (
            <Button type="button" size="sm" variant="ghost" className="h-8 text-xs" onClick={restoreAll} disabled={busy}>
              撤销全部删除
            </Button>
          ) : null}
          <Button type="button" size="sm" className="h-8" disabled={!canConfirm} onClick={onConfirm} data-testid="blueprint-confirm">
            {busy ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" /> : <Check className="size-3.5" aria-hidden="true" />}
            按蓝图出题
          </Button>
        </div>
      </footer>
    </div>
  )
}

function PointEditor({
  point,
  onDone,
}: {
  point: BlueprintPoint
  onDone: (patch: Partial<BlueprintPoint> | null) => void
}) {
  const [text, setText] = useState(point.point)
  const [ask, setAsk] = useState(point.ask)
  const [traps, setTraps] = useState(point.traps.join('\n'))

  return (
    <div className="flex flex-col gap-2">
      <Input
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder="考哪个知识点"
        aria-label="考点"
        autoFocus
      />
      <Textarea
        value={ask}
        onChange={(event) => setAsk(event.target.value)}
        placeholder="怎么问（具体情境）"
        aria-label="设问方式"
        rows={2}
      />
      <Textarea
        value={traps}
        onChange={(event) => setTraps(event.target.value)}
        placeholder="干扰项来源，每行一条"
        aria-label="干扰项来源"
        rows={3}
      />
      <div className="flex justify-end gap-1.5">
        <Button type="button" size="sm" variant="ghost" className="h-7 text-xs" onClick={() => onDone(null)}>
          <X className="size-3.5" aria-hidden="true" />
          取消
        </Button>
        <Button
          type="button"
          size="sm"
          className="h-7 text-xs"
          onClick={() =>
            onDone({
              point: text.trim() || point.point,
              ask: ask.trim(),
              traps: traps.split('\n').map((line) => line.trim()).filter(Boolean),
            })
          }
        >
          <Check className="size-3.5" aria-hidden="true" />
          改好了
        </Button>
      </div>
    </div>
  )
}
