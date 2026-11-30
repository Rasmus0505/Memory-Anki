import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, ArrowRight, ClipboardPaste, Copy } from 'lucide-react'
import type { QuizRuntimeState } from '@/modules/quiz/public'
import { rateQuizFlowUnitApi, type QuizFlowSnapshot, type QuizFlowStore } from '@/modules/quiz-flow/public'
import type { PalaceQuizQuestion } from '@/shared/api/contracts'
import { toast } from '@/shared/feedback/toast'
import { buildJobPrompt, importGenerated } from './remediationAdapters'
import { ChainList } from './ChainList'
import { NextStepCard } from './NextStepCard'
import { planJobs, type ChainView } from './remediationModel'
import { RemediationQuestionView } from './RemediationQuestionView'
import { RemediationSettings } from './RemediationSettings'
import type { RemediationController } from './useRemediationController'

export function RemediationStage({
  controller,
  store,
  snapshot,
  onBackToMain,
}: {
  controller: RemediationController
  store: QuizFlowStore
  snapshot: QuizFlowSnapshot
  onBackToMain: () => void
}) {
  const { doc, batchChains, chains } = controller
  const session = snapshot.session
  const [practicing, setPracticing] = useState(false)
  const [cursor, setCursor] = useState(0)
  const [pasteOpen, setPasteOpen] = useState(false)
  const [pasteText, setPasteText] = useState('')

  const queue = useMemo(() => batchChains
    .filter((chain) => chain.status === 'answering')
    .flatMap((chain) => chain.pendingIds)
    .sort((a, b) => (doc.questions[a]?.level ?? 0) - (doc.questions[b]?.level ?? 0)), [batchChains, doc.questions])
  const answeredInSession = useMemo(() => Object.values(doc.questions)
    .filter((item) => batchChains.some((c) => c.rootId === item.rootId) && doc.states[item.question.id]?.resolved)
    .map((item) => item.question.id), [batchChains, doc.questions, doc.states])
  const list = practicing ? [...answeredInSession.filter((id) => !queue.includes(id)), ...queue] : []
  const currentId = list[Math.min(cursor, Math.max(0, list.length - 1))]
  const current = currentId != null ? doc.questions[currentId] : undefined

  const rootIds = useMemo(() => chains.map((chain) => chain.rootId).filter((id) => id > 0), [chains])
  useEffect(() => {
    void store.ensureQuestions(rootIds)
  }, [rootIds, store])
  const questionOf = (id: number): PalaceQuizQuestion | undefined => (id < 0 ? doc.questions[id]?.question : snapshot.questions.get(id))
  const unitTitle = (unitId: string) => session?.map.units.find((unit) => unit.unit_id === unitId)?.title ?? '整座宫殿'
  const others = chains.filter((chain) => !batchChains.includes(chain))

  const master = (list: ChainView[]) => {
    controller.dispose(list.map((c) => c.rootId), 'mastered')
    if (!session) return
    for (const unitId of new Set(list.map((c) => c.unitId).filter((u) => !u.startsWith('palace:')))) {
      void rateQuizFlowUnitApi(session.round.round_id, unitId, 3)
        .then((result) => toast.success(`「${unitTitle(unitId)}」记为记得${result.change?.due_date ? `，下次 ${result.change.due_date.slice(5)}` : ''}`))
    }
  }

  const copyPack = async () => {
    const planned = planJobs(batchChains)
    if (!planned.length) {
      toast.info('这一批没有需要出题的错题')
      return
    }
    await store.ensureQuestions(planned.flatMap((job) => job.sourceIds.filter((id) => id > 0)))
    const states = { ...(snapshot.progress?.states ?? {}), ...doc.states } as Record<number, QuizRuntimeState>
    const texts = await Promise.all(planned.map((job) => buildJobPrompt(job, job.sourceIds.map(questionOf).filter((q): q is PalaceQuizQuestion => q != null), states, doc)))
    await navigator.clipboard.writeText(texts.join('\n\n---\n\n'))
    const roots = planned.flatMap((job) => job.rootIds)
    const again = doc.manual_pack?.batch_number === controller.batch.number
    // 只记一笔「复制过」，不改任何题和链的状态；再点只是重新复制同一批。
    void controller.mutate((d) => ({ ...d, manual_pack: { batch_number: controller.batch.number, root_ids: roots, copied_at: new Date().toISOString() } }))
    toast.success(again
      ? '已重新复制同一批攻坚包，进度没有任何变化'
      : `攻坚包已复制（${roots.length} 道错题）。把外部 AI 的完整回复复制下来，再点「从剪贴板导入并开始」`)
  }

  const importText = async (raw: string) => {
    if (!session || !raw.trim()) return
    const needing = batchChains.filter((chain) => chain.status === 'needs_generation' || chain.status === 'needs_next' || chain.status === 'failed')
    const sourceIds = needing.flatMap((chain) => chain.nextSourceIds)
    const level = Math.min(...needing.map((chain) => chain.nextLevel), 9) || 1
    const result = importGenerated(raw, {
      session, doc, level, jobId: null, sourceIds, palaceId: needing[0]?.palaceId ?? null,
      mainQuestions: sourceIds.map(questionOf).filter((q): q is PalaceQuizQuestion => q != null && q.id > 0),
    })
    if (!result.added.length) {
      toast.error(result.errors[0] ?? '没读到可用的题目，确认复制的是 AI 的完整回复')
      return
    }
    await controller.mutate((currentDoc) => ({ ...currentDoc, questions: { ...currentDoc.questions, ...Object.fromEntries(result.added.map((item) => [item.question.id, item])) } }))
    void controller.mutate((d) => ({ ...d, manual_pack: null }))
    setPasteOpen(false)
    setPasteText('')
    setPracticing(true)
    setCursor(0)
    toast.success(`导入 ${result.added.length} 道补漏题${result.rejected ? `，${result.rejected} 道来源不符已拒收` : ''}，开始做吧`)
  }

  const importClipboard = async () => {
    try {
      await importText(await navigator.clipboard.readText())
    } catch {
      setPasteOpen(true)
      toast.info('读不到剪贴板，请把回复粘贴到下面的框里')
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-1">
      <NextStepCard controller={controller} onPractice={() => { setPracticing(true); setCursor(0) }} onBackToMain={onBackToMain} onMasterUnits={master} onImportClipboard={() => void importClipboard()} />
      {controller.batch.total > 1 ? (
        <p className="px-1 text-xs text-qf-muted">分批补漏：第 {controller.batch.number} / {controller.batch.total} 批 · 这一批 {batchChains.length} 道错题{controller.batch.remainingAfter ? ` · 后面还有 ${controller.batch.remainingAfter} 道` : ''}</p>
      ) : null}
      <RemediationSettings doc={doc} aiLabel={controller.aiLabel} onChange={(patch) => void controller.mutate((d) => ({ ...d, ...patch }))} />
      {doc.mode === 'manual' ? (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-qf-border bg-qf-glass px-4 py-3">
          <button type="button" onClick={() => void copyPack()} className="flex items-center gap-1.5 rounded-xl bg-qf-amber px-3 py-2 text-sm font-semibold text-qf-ink-on-accent"><Copy className="size-4" /> {doc.manual_pack?.batch_number === controller.batch.number ? '再复制一次（同一批）' : `复制攻坚包（第 ${controller.batch.number} 批）`}</button>
          <button type="button" onClick={() => void importClipboard()} className="flex items-center gap-1.5 rounded-xl border border-qf-border px-3 py-2 text-sm text-qf-ink"><ClipboardPaste className="size-4" /> 从剪贴板导入并开始</button>
          <button type="button" onClick={() => setPasteOpen((v) => !v)} className="text-xs text-qf-muted hover:text-qf-ink">{pasteOpen ? '收起粘贴框' : '手动粘贴'}</button>
          {pasteOpen ? (
            <div className="w-full space-y-2">
              <textarea value={pasteText} onChange={(event) => setPasteText(event.target.value)} rows={5} placeholder="把外部 AI 的完整回复粘贴到这里" className="w-full rounded-xl border border-qf-border bg-qf-sheet p-3 text-sm text-qf-ink" />
              <button type="button" onClick={() => void importText(pasteText)} className="rounded-xl bg-qf-ok px-3 py-1.5 text-sm font-semibold text-qf-ink-on-accent">导入并开始</button>
            </div>
          ) : null}
        </div>
      ) : null}
      {practicing && current ? (
        <div className="flex min-h-[420px] flex-col gap-2">
          <RemediationQuestionView
            item={current}
            parentStem={questionOf(current.parentId)?.stem ?? ''}
            state={doc.states[current.question.id]}
            onStateChange={(updater) => controller.updateState(current.question.id, updater)}
            position={`${Math.min(cursor, list.length - 1) + 1} / ${list.length}`}
          />
          <div className="flex justify-between">
            <button type="button" onClick={() => setPracticing(false)} className="rounded-xl px-3 py-2 text-sm text-qf-muted hover:bg-qf-glass-hover">看补漏全貌</button>
            <div className="flex gap-2">
              <button type="button" disabled={cursor <= 0} onClick={() => setCursor((c) => Math.max(0, c - 1))} className="flex items-center gap-1 rounded-xl border border-qf-border px-4 py-2 text-sm text-qf-ink-soft disabled:opacity-40"><ArrowLeft className="size-4" /> 上一题</button>
              <button type="button" disabled={cursor >= list.length - 1} onClick={() => setCursor((c) => Math.min(list.length - 1, c + 1))} className="flex items-center gap-1 rounded-xl bg-qf-amber px-5 py-2 text-sm font-semibold text-qf-ink-on-accent disabled:opacity-40">下一题 <ArrowRight className="size-4" /></button>
            </div>
          </div>
        </div>
      ) : null}
      <ChainList title={controller.batch.total > 1 ? '这一批' : '本轮错题'} chains={batchChains} questionOf={questionOf} unitTitle={unitTitle} onDispose={(chain, action) => (action === 'mastered' ? master([chain]) : controller.dispose([chain.rootId], action))} />
      <ChainList title="其余错题" chains={others} questionOf={questionOf} unitTitle={unitTitle} onDispose={(chain, action) => (action === 'mastered' ? master([chain]) : controller.dispose([chain.rootId], action))} />
    </div>
  )
}
