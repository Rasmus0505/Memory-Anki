import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ClipboardPaste, Copy, X } from 'lucide-react'
import { cn } from '@/shared/lib/utils'
import { toast } from '@/shared/feedback/toast'
import type { ChainView, RemediationQuestion } from './remediationModel'
import type { ImportMode, ImportPreview, RemediationController } from './useRemediationController'

/** 补漏页的弹窗外壳：与结算弹窗一致，Esc / 点外面关闭，手机上不超出安全区。 */
function Shell({ label, onClose, children, wide = false }: { label: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])
  return createPortal(
    <div className="qf-ink-scope qf-phone-layer fixed inset-0 z-[130] flex items-end justify-center bg-qf-scrim p-3 sm:items-center sm:p-4" onClick={onClose} role="presentation">
      <div
        role="dialog"
        aria-label={label}
        onClick={(event) => event.stopPropagation()}
        className={cn(
          'flex max-h-[calc(100dvh-var(--safe-top,0px)-var(--safe-bottom,0px)-1.5rem)] w-full flex-col overflow-hidden rounded-3xl border border-qf-border-strong bg-qf-sheet text-qf-ink shadow-[0_30px_80px_-30px_var(--color-qf-shadow)]',
          wide ? 'max-w-[600px]' : 'max-w-[440px]',
        )}
      >
        {children}
      </div>
    </div>,
    document.body,
  )
}

function Head({ title, detail, onClose }: { title: string; detail?: string; onClose: () => void }) {
  return (
    <div className="flex items-start gap-3 px-5 pb-2 pt-5">
      <div className="min-w-0 flex-1">
        <h2 className="font-serif text-lg font-semibold leading-snug">{title}</h2>
        {detail ? <p className="mt-0.5 text-[12.5px] leading-snug text-qf-muted">{detail}</p> : null}
      </div>
      <button type="button" aria-label="关闭" onClick={onClose} className="rounded-lg p-1 text-qf-faint hover:bg-qf-glass-hover hover:text-qf-ink"><X className="size-4" /></button>
    </div>
  )
}

const levelText = (levels: Iterable<number>) => [...new Set(levels)].sort().map((level) => `R${level}`).join('、')

function whereText(chains: readonly ChainView[], palaceTitle: (id: number) => string) {
  const names = [...new Set(chains.map((chain) => palaceTitle(chain.palaceId)))]
  return names.length <= 2 ? names.join('、') : `${names.slice(0, 2).join('、')} 等 ${names.length} 座宫殿`
}

/**
 * 重来：这组补漏题不满意 → 整组去掉，再选让 AI 重出还是自己从外部 AI 导入。
 */
export function RedoDialog({ controller, chains, onClose, onImport }: {
  controller: RemediationController
  chains: ChainView[]
  onClose: () => void
  /** 选了「我自己导入」：去掉之后打开导入面板 */
  onImport: (rootIds: number[]) => void
}) {
  const targets = chains.filter((chain) => chain.levels.length > 0)
  const [busy, setBusy] = useState(false)
  const count = targets.reduce((sum, chain) => sum + (chain.levels.at(-1)?.ids.length ?? 0), 0)
  const answered = targets.reduce((sum, chain) => sum + (chain.levels.at(-1)?.answered ?? 0), 0)
  const levels = levelText(targets.map((chain) => chain.levels.at(-1)!.level))
  const run = async (then: 'ai' | 'import') => {
    setBusy(true)
    const rootIds = targets.map((chain) => chain.rootId)
    await controller.redo(rootIds, then).finally(() => setBusy(false))
    onClose()
    if (then === 'import') onImport(rootIds)
  }
  return (
    <Shell label="重来这组补漏题" onClose={onClose}>
      <Head title="这组补漏题不满意，重来" detail={`${whereText(targets, controller.palaceTitle)} · ${targets.length} 道错题`} onClose={onClose} />
      <div className="space-y-2 px-5 pb-2 text-[13px] leading-relaxed text-qf-ink-soft">
        {targets.length ? (
          <>
            <p>会去掉这些错题最新一级（{levels}）的 <b className="text-qf-ink">{count}</b> 道补漏题{answered ? <>，其中 <b className="text-qf-amber">{answered}</b> 道已经做过，作答记录一起清掉</> : ''}。原来的错题和更早几级的记录不动。</p>
            <p className="text-[12px] text-qf-faint">让 AI 重出时会告诉它上一组被退回、换个角度出。点错了 8 秒内可以撤销。</p>
          </>
        ) : <p>这些错题还没有补漏题，不用重来，直接出题或导入就行。</p>}
      </div>
      <div className="flex flex-wrap justify-end gap-2 px-5 pb-5 pt-3">
        <button type="button" onClick={onClose} className="rounded-xl px-4 py-2 text-sm text-qf-muted hover:bg-qf-glass-hover">取消</button>
        <button type="button" disabled={busy || !targets.length} onClick={() => void run('import')} className="rounded-xl border border-qf-border px-4 py-2 text-sm text-qf-ink hover:bg-qf-glass-hover disabled:opacity-40">删掉，我自己导入</button>
        <button type="button" disabled={busy || !targets.length} onClick={() => void run('ai')} className="rounded-xl bg-qf-amber px-4 py-2 text-sm font-semibold text-qf-ink-on-accent disabled:opacity-40">删掉，让 AI 重出</button>
      </div>
    </Shell>
  )
}

const TYPE_TEXT: Record<string, string> = {
  multiple_choice: '单选', single_choice: '单选', multiple_select: '多选', true_false: '判断', fill_blank: '填空', short_answer: '简答', matching: '连线', ordering: '排序',
}

/**
 * 复制 / 导入：任何出题方式都能用。
 * ① 复制出题提示词给外部 AI；② 粘贴回复 → 先预览读到哪些题，能勾掉不要的；③ 追加或替换现有的题。
 */
export function ImportSheet({ controller, rootIds, autoReadClipboard = false, defaultMode = 'append', onClose, onImported }: {
  controller: RemediationController
  rootIds: number[]
  autoReadClipboard?: boolean
  defaultMode?: ImportMode
  onClose: () => void
  onImported: (added: RemediationQuestion[]) => void
}) {
  const [text, setText] = useState('')
  const [mode, setMode] = useState<ImportMode>(defaultMode)
  const [excluded, setExcluded] = useState<Set<number>>(() => new Set())
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const targets = useMemo(() => controller.allChains.filter((chain) => rootIds.includes(chain.rootId)), [controller.allChains, rootIds])

  const readClipboard = async () => {
    try {
      const value = await navigator.clipboard.readText()
      if (!value.trim()) toast.info('剪贴板是空的，先去复制 AI 的完整回复')
      else setText(value)
    } catch {
      toast.info('读不到剪贴板，请直接粘贴到框里')
    }
  }
  useEffect(() => {
    if (autoReadClipboard) void readClipboard()
    // 只在打开时读一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const preview: ImportPreview | null = useMemo(
    () => (text.trim() ? controller.previewImport(text, rootIds, mode) : null),
    // 文档变化（例如别处刚导入）也要重新算
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [controller.doc, mode, rootIds, text],
  )
  // 换了内容就把勾掉的清空
  useEffect(() => setExcluded(new Set()), [text])
  const plan = preview?.plan ?? controller.previewImport('', rootIds, mode)?.plan
  const replaceable = plan?.replaceable ?? []
  const replaceCount = replaceable.reduce((sum, chain) => sum + (chain.levels.at(-1)?.ids.length ?? 0), 0)
  const replaceAnswered = replaceable.reduce((sum, chain) => sum + (chain.levels.at(-1)?.answered ?? 0), 0)
  const items = preview?.result.added ?? []
  const keepCount = items.filter((item) => !excluded.has(item.question.id)).length
  const levels = levelText((plan?.chains ?? []).map((chain) => chain.nextLevel))

  const copy = async () => {
    const ok = await controller.copyPrompt(rootIds, mode === 'replace' ? replaceable.flatMap((chain) => (chain.levels.at(-1)?.ids ?? []).map((id) => controller.doc.questions[id]?.question.stem ?? '')).filter(Boolean) : [])
    if (ok) {
      setCopied(true)
      toast.success('出题提示词已复制，发给外部 AI，再把它的完整回复复制回来')
    }
  }

  const confirm = async () => {
    if (!preview || !keepCount) return
    setBusy(true)
    const added = await controller.commitImport(preview, (id) => !excluded.has(id)).finally(() => setBusy(false))
    if (added.length) {
      onClose()
      onImported(added)
    }
  }

  return (
    <Shell label="复制 / 导入补漏题" onClose={onClose} wide>
      <Head
        title="复制 / 导入补漏题"
        detail={targets.length ? `${whereText(targets, controller.palaceTitle)} · ${targets.length} 道错题${levels ? ` · 出 ${levels} 题` : ''}` : '没有可以导入的错题'}
        onClose={onClose}
      />
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 pb-3">
        {replaceable.length ? (
          <div className="space-y-1.5">
            <div role="radiogroup" aria-label="导入方式" className="flex gap-1 rounded-xl bg-qf-glass p-1">
              {([['append', '追加到现有的题'], ['replace', '替换现有的题']] as const).map(([value, label]) => (
                <button key={value} type="button" role="radio" aria-checked={mode === value} onClick={() => setMode(value)} className={cn('flex-1 rounded-lg px-2.5 py-1.5 text-xs transition', mode === value ? 'bg-qf-elevated font-semibold text-qf-ink' : 'text-qf-muted hover:text-qf-ink')}>{label}</button>
              ))}
            </div>
            <p className="text-[11.5px] leading-snug text-qf-faint">
              {mode === 'replace'
                ? `导入时先去掉 ${replaceable.length} 道错题现有的 ${replaceCount} 道题${replaceAnswered ? `（${replaceAnswered} 道已做过，作答一起清掉）` : ''}，再放入新题。`
                : `新题加到现有的题后面，已经出好的 ${replaceCount} 道题保留。`}
            </p>
          </div>
        ) : null}

        <section className="space-y-2">
          <p className="text-[13px] font-semibold text-qf-ink-soft">① 复制出题提示词，发给外部 AI</p>
          <button type="button" disabled={!plan?.jobs.length} onClick={() => void copy()} className="flex items-center gap-1.5 rounded-xl border border-qf-border px-3 py-2 text-sm text-qf-ink hover:bg-qf-glass-hover disabled:opacity-40">
            {copied ? <Check className="size-4 text-qf-ok" /> : <Copy className="size-4" />} {copied ? '已复制，可以再复制一次' : '复制出题提示词'}
          </button>
        </section>

        <section className="space-y-2">
          <div className="flex items-center gap-2">
            <p className="flex-1 text-[13px] font-semibold text-qf-ink-soft">② 粘贴外部 AI 的完整回复</p>
            <button type="button" onClick={() => void readClipboard()} className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-qf-sky hover:bg-qf-glass-hover"><ClipboardPaste className="size-3.5" /> 读剪贴板</button>
          </div>
          <textarea
            aria-label="外部 AI 的回复"
            value={text}
            onChange={(event) => setText(event.target.value)}
            rows={text ? 3 : 5}
            placeholder="把外部 AI 的完整回复粘贴到这里（含 JSON 的那一整段）"
            className="w-full resize-y rounded-xl border border-qf-border bg-qf-glass p-3 text-[13px] text-qf-ink placeholder:text-qf-faint"
          />
        </section>

        {preview ? (
          <section data-testid="remediation-import-preview" className="space-y-2">
            <p className="text-[13px] font-semibold text-qf-ink-soft">
              ③ 读到 {items.length} 道题{items.length && excluded.size ? `，勾掉 ${excluded.size} 道` : ''}
            </p>
            {preview.result.rejected || preview.result.duplicates || preview.result.trimmed || preview.result.errors.length ? (
              <ul className="space-y-0.5 text-[12px] text-qf-amber">
                {preview.result.rejected ? <li>· {preview.result.rejected} 道题补的不是这些错题，不会导入</li> : null}
                {preview.result.duplicates ? <li>· {preview.result.duplicates} 道题和已有的题一模一样，不会导入</li> : null}
                {preview.result.trimmed ? <li>· AI 多出了 {preview.result.trimmed} 道题，已按你的新题数量限制截断</li> : null}
                {preview.result.errors.slice(0, 3).map((error) => <li key={error}>· {error}</li>)}
              </ul>
            ) : null}
            {items.length ? (
              <ul className="max-h-[38vh] divide-y divide-qf-border/60 overflow-y-auto rounded-2xl border border-qf-border">
                {items.map((item) => {
                  const off = excluded.has(item.question.id)
                  return (
                    <li key={item.question.id}>
                      <label className={cn('flex cursor-pointer items-start gap-2.5 px-3 py-2 hover:bg-qf-glass-hover', off && 'opacity-45')}>
                        <input
                          type="checkbox"
                          checked={!off}
                          onChange={() => setExcluded((current) => {
                            const next = new Set(current)
                            if (next.has(item.question.id)) next.delete(item.question.id)
                            else next.add(item.question.id)
                            return next
                          })}
                          className="mt-0.5 size-4 shrink-0 accent-[var(--color-qf-amber)]"
                        />
                        <span className="shrink-0 rounded bg-qf-glass px-1 text-[10.5px] font-semibold text-qf-muted">R{item.level} · {TYPE_TEXT[item.question.question_type] ?? '题'}</span>
                        <span className={cn('min-w-0 flex-1 text-[13px] leading-snug text-qf-ink', off && 'line-through')}>{item.question.stem}</span>
                      </label>
                    </li>
                  )
                })}
              </ul>
            ) : <p className="text-[12.5px] text-qf-muted">没读到可用的题。确认复制的是 AI 的完整回复。</p>}
          </section>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-qf-border/70 px-5 py-3">
        <button type="button" onClick={onClose} className="rounded-xl px-4 py-2 text-sm text-qf-muted hover:bg-qf-glass-hover">取消</button>
        <button type="button" disabled={busy || !keepCount} onClick={() => void confirm()} className="rounded-xl bg-qf-ok px-4 py-2 text-sm font-semibold text-qf-ink-on-accent disabled:opacity-40">
          {keepCount ? `${mode === 'replace' && replaceable.length ? '替换并' : ''}导入 ${keepCount} 道，开始做` : '导入'}
        </button>
      </div>
    </Shell>
  )
}

export interface EndSummary {
  total: number
  answered: number
  correct: number
  /** 还有没做完的题的错题链 */
  pendingChains: ChainView[]
  pendingQuestions: number
}

/** 提前结束补漏：把这次做了多少摆出来，剩下的你选怎么处理。 */
export function EndPracticeDialog({ summary, onClose, onKeep, onDispose }: {
  summary: EndSummary
  onClose: () => void
  onKeep: () => void
  onDispose: (action: 'deferred' | 'let_go' | 'mastered') => void
}) {
  const wrong = summary.answered - summary.correct
  const choices: { key: 'keep' | 'deferred' | 'let_go' | 'mastered'; label: string; hint: string }[] = [
    { key: 'keep', label: '留着，下次接着做', hint: '没做的题原样留着，补漏页随时从这里继续。' },
    { key: 'deferred', label: '剩下的先跳过', hint: `这 ${summary.pendingChains.length} 道错题挪到最后；分批补漏时可以先开始下一批。` },
    { key: 'let_go', label: '剩下的不补了', hint: '不再出补漏题，所在单元的评分保持现在的。' },
    { key: 'mastered', label: '剩下的我已经会了', hint: '记为已掌握，所在单元记为「记得」并写入复习排期。' },
  ]
  return (
    <Shell label="结束这次补漏" onClose={onClose}>
      <Head title="结束这次补漏？" onClose={onClose} />
      <div className="px-5">
        <div className="grid grid-cols-3 gap-2 text-center">
          {[
            ['已做', `${summary.answered}/${summary.total}`, 'text-qf-ink'],
            ['做对', String(summary.correct), 'text-qf-ok'],
            ['做错', String(wrong), wrong ? 'text-qf-bad' : 'text-qf-ink'],
          ].map(([label, value, tone]) => (
            <div key={label} className="rounded-2xl bg-qf-glass px-2 py-2.5">
              <div className={cn('text-lg font-semibold tabular-nums', tone)}>{value}</div>
              <div className="text-[11px] text-qf-muted">{label}</div>
            </div>
          ))}
        </div>
        <p className="mt-3 text-[13px] text-qf-ink-soft">还有 <b className="text-qf-amber">{summary.pendingQuestions}</b> 道没做，属于 {summary.pendingChains.length} 道错题。剩下的怎么处理？</p>
      </div>
      <div className="space-y-1 px-3 pb-2 pt-2">
        {choices.map((choice, index) => (
          <button
            key={choice.key}
            type="button"
            autoFocus={index === 0}
            onClick={() => (choice.key === 'keep' ? onKeep() : onDispose(choice.key))}
            className={cn('block w-full rounded-2xl px-3 py-2.5 text-left hover:bg-qf-glass-hover', index === 0 && 'bg-qf-amber/[0.08] ring-1 ring-qf-amber/40')}
          >
            <span className="block text-[13.5px] font-semibold text-qf-ink">{choice.label}</span>
            <span className="block text-[11.5px] leading-snug text-qf-muted">{choice.hint}</span>
          </button>
        ))}
      </div>
      <div className="flex justify-end px-5 pb-4">
        <button type="button" onClick={onClose} className="rounded-xl px-4 py-2 text-sm text-qf-muted hover:bg-qf-glass-hover">继续做</button>
      </div>
    </Shell>
  )
}

