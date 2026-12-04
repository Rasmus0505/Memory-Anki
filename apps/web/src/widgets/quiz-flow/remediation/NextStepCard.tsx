import { useState } from 'react'
import { ChevronDown, LoaderCircle, PartyPopper, RotateCcw, Sparkles } from 'lucide-react'
import { cn } from '@/shared/lib/utils'
import type { ChainView } from './remediationModel'
import type { RemediationController } from './useRemediationController'

interface Choice {
  label: string
  hint: string
  onSelect: () => void
}

function OtherChoices({ choices }: { choices: Choice[] }) {
  const [open, setOpen] = useState(false)
  if (!choices.length) return null
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="flex items-center gap-1 rounded-xl px-3 py-2 text-sm text-qf-muted hover:bg-qf-glass-hover hover:text-qf-ink"
      >
        其他处理 <ChevronDown className={cn('size-3.5 transition', open && 'rotate-180')} />
      </button>
      {open ? (
        <div className="absolute right-0 top-11 z-20 w-[300px] rounded-2xl border border-qf-border-strong bg-qf-sheet p-1.5 shadow-[0_24px_60px_-20px_var(--color-qf-shadow)]">
          {choices.map((choice) => (
            <button
              key={choice.label}
              type="button"
              onClick={() => {
                setOpen(false)
                choice.onSelect()
              }}
              className="block w-full rounded-xl px-3 py-2 text-left hover:bg-qf-glass-hover"
            >
              <span className="block text-[13px] font-semibold text-qf-ink">{choice.label}</span>
              <span className="block text-[11.5px] leading-snug text-qf-muted">{choice.hint}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}

function Card({ tone, title, detail, children }: { tone: 'amber' | 'bad' | 'ok' | 'sky'; title: string; detail?: string; children?: React.ReactNode }) {
  const ring = { amber: 'border-qf-amber/40 bg-qf-amber/[0.07]', bad: 'border-qf-bad/40 bg-qf-bad/[0.07]', ok: 'border-qf-ok/40 bg-qf-ok/[0.07]', sky: 'border-qf-sky/40 bg-qf-sky/[0.07]' }[tone]
  return (
    <section data-testid="remediation-next-step" className={cn('flex flex-wrap items-center gap-3 rounded-2xl border px-4 py-3', ring)}>
      <div className="min-w-0 flex-1">
        <p className="text-[15px] font-semibold text-qf-ink">{title}</p>
        {detail ? <p className="mt-0.5 text-[12.5px] leading-snug text-qf-muted">{detail}</p> : null}
      </div>
      {children ? <div className="flex items-center gap-1">{children}</div> : null}
    </section>
  )
}

function Primary({ onClick, children, busy }: { onClick: () => void; children: React.ReactNode; busy?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center gap-1.5 rounded-xl bg-qf-amber px-4 py-2 text-sm font-semibold text-qf-ink-on-accent shadow-[0_8px_20px_-10px_var(--color-qf-cta-shade)] transition hover:-translate-y-px"
    >
      {busy ? <LoaderCircle className="size-4 animate-spin" /> : null}
      {children}
    </button>
  )
}

/**
 * 补漏页最上面的一张卡：永远只告诉你「现在怎样、下一步做什么」。
 * 一个主按钮；不常用的处理收进「其他处理」，每一项都写明后果。
 */
export function NextStepCard({
  controller,
  onPractice,
  onBackToMain,
  onMasterUnits,
  onImportClipboard,
  onOpenImport,
  onRedo,
}: {
  onImportClipboard: () => void
  /** 打开「复制 / 导入」面板，给这些错题导入 */
  onOpenImport: (rootIds: number[]) => void
  /** 打开「重来」确认 */
  onRedo: (chains: ChainView[]) => void
  controller: RemediationController
  onPractice: () => void
  onBackToMain: () => void
  onMasterUnits: (chains: ChainView[]) => void
}) {
  const { summary, batchChains: chains, doc, activeJobs, batch } = controller
  const byStatus = (status: ChainView['status']) => chains.filter((chain) => chain.status === status)
  // 「重来」后等你导入的错题单独一张卡，不混进「待出题」。
  const held = new Set(doc.held_roots ?? [])
  const waiting = chains.filter((chain) => held.has(chain.rootId) && (chain.status === 'needs_generation' || chain.status === 'needs_next' || chain.status === 'failed'))
  const notHeld = (list: ChainView[]) => list.filter((chain) => !held.has(chain.rootId))
  const failed = notHeld(byStatus('failed'))
  const needsNext = notHeld(byStatus('needs_next'))
  const needsGen = notHeld(byStatus('needs_generation'))
  const maxed = byStatus('maxed')
  const level = needsNext[0]?.nextLevel ?? 2
  const roots = (list: ChainView[]) => list.map((chain) => chain.rootId)
  /** 「补的是哪里」：宫殿名，多于两座时写「等 N 座」；分批时带上第几批。 */
  const where = (list: ChainView[]) => {
    const names = [...new Set(list.map((chain) => controller.palaceTitle(chain.palaceId)))]
    const text = names.length <= 2 ? names.join('、') : `${names.slice(0, 2).join('、')} 等 ${names.length} 座宫殿`
    return `${batch.total > 1 ? `第 ${batch.number} 批 · ` : ''}${text}`
  }
  const answering = byStatus('answering')
  const generating = byStatus('generating')
  const parkChoices = (list: ChainView[]): Choice[] => [
    { label: '先跳过，稍后再补', hint: '这些错题挪到最后，补漏列表里一直留着，随时回来继续。', onSelect: () => controller.dispose(roots(list), 'deferred') },
    { label: '不补了', hint: '这些错题不再出补漏题。单元的评分保持现在的（不会变好）。', onSelect: () => controller.dispose(roots(list), 'let_go') },
    { label: '我已经会了', hint: '这些错题记为已掌握，所在单元记为「记得」并写入复习排期。', onSelect: () => onMasterUnits(list) },
  ]

  if (!controller.overall.total) {
    return (
      <Card
        tone="sky"
        title={controller.outOfScope ? '当前范围里没有错题' : '还没有错题'}
        detail={controller.outOfScope
          ? `右侧勾选范围之外还有 ${controller.outOfScope} 道错题。补漏只做勾选范围里的。`
          : doc.mode === 'manual' ? '真题里做错的题会自动出现在这里，复制提示词给外部 AI 出补漏题。' : '真题里做错的题会自动出现在这里，AI 会按你的设置出补漏题。'}
      />
    )
  }
  if (batch.done && batch.canAdvance) {
    return (
      <Card
        tone="ok"
        title={batch.number > 0 && batch.chains.length ? `第 ${batch.number} 批补完了` : '开始补漏'}
        detail={`下一批 ${batch.nextRoots.length} 道错题${batch.remainingAfter ? `，之后还剩 ${batch.remainingAfter} 道` : '，这是最后一批'}。真题进度不受影响。`}
      >
        <Primary onClick={controller.advanceBatch}>开始第 {batch.nextNumber} 批</Primary>
      </Card>
    )
  }
  if (failed.length) {
    // 已经改成「复制 / 导入」时，主按钮给导入；想再让 AI 试一次收进「其他处理」。
    const retry = () => void controller.generate(failedPlan(failed), 'manual', { force: true })
    return (
      <Card tone="bad" title={`${failed.length} 道错题的 AI 出题失败了`} detail={doc.mode === 'manual' ? `${where(failed)}。现在是「复制 / 导入」方式：复制提示词给外部 AI，再把回复导入。` : '可能是网络或模型配置问题。重试不会重复出题。'}>
        {doc.mode === 'manual' ? <Primary onClick={() => onOpenImport(roots(failed))}>复制 / 导入</Primary> : (
          <Primary onClick={retry}>
            <RotateCcw className="size-4" /> 重试
          </Primary>
        )}
        <OtherChoices choices={[
          ...(doc.mode === 'manual' ? [{ label: '再让 AI 试一次', hint: '用记住的模型重新出这一级，不会重复出题。', onSelect: retry }] : []),
          ...parkChoices(failed),
        ]} />
      </Card>
    )
  }
  if (summary.pendingQuestions) {
    return (
      <Card tone="amber" title={`有 ${summary.pendingQuestions} 道补漏题等你做`} detail={`${where(answering)}。${activeJobs.length ? `另外 AI 还在出 ${activeJobs.length} 组题，出好会接着排进来。` : '做对就击碎；做错的题会进入下一级。'}${waiting.length ? `另有 ${waiting.length} 道错题等你导入新题。` : ''}`}>
        <Primary onClick={onPractice}>开始补漏</Primary>
        <OtherChoices choices={[
          { label: '这组题不满意，重来', hint: '去掉这些错题现在这一级的题，让 AI 换个角度重出，或者你自己从外部 AI 导入。', onSelect: () => onRedo(answering) },
          ...(waiting.length ? [{ label: `给等你导入的 ${waiting.length} 道错题导入`, hint: '粘贴外部 AI 的回复，先预览再放进来。', onSelect: () => onOpenImport(roots(waiting)) }] : []),
        ]} />
      </Card>
    )
  }
  if (waiting.length && !activeJobs.length) {
    return (
      <Card tone="sky" title={`${waiting.length} 道错题等你导入新题`} detail={`${where(waiting)}。旧题已经去掉，AI 不会自动重出。复制提示词给外部 AI，再把回复导入。`}>
        <Primary onClick={() => onOpenImport(roots(waiting))}>复制 / 导入</Primary>
        <OtherChoices choices={[
          { label: '还是让 AI 出', hint: '不用外部 AI 了，交给 AI 重新出这一级。', onSelect: () => void controller.generate(controllerPlan(waiting), 'manual', { force: true }) },
          ...parkChoices(waiting),
        ]} />
      </Card>
    )
  }
  if (activeJobs.length || summary.generating) {
    return (
      <Card tone="sky" title={`AI 正在为 ${summary.generating} 道错题出题`} detail={(generating.length ? `${where(generating)}。` : '') + (doc.placement === 'insert' ? '不用等：出好的题会穿插进真题里，继续做真题就行。关掉页面也不会中断。' : '不用等：出好的题会放在这里，可以先回去做真题。关掉页面也不会中断。')}>
        <button type="button" onClick={onBackToMain} className="rounded-xl px-3 py-2 text-sm text-qf-ink hover:bg-qf-glass-hover">先做真题</button>
      </Card>
    )
  }
  if (needsNext.length) {
    const wrong = needsNext.reduce((sum, chain) => sum + chain.nextSourceIds.length, 0)
    return (
      <Card tone="amber" title={`R${level - 1} 还有 ${wrong} 道没做对`} detail={`${where(needsNext)}。让 AI 针对这 ${wrong} 道再出一级（R${level}），换个角度练。`}>
        {doc.mode === 'manual' ? <Primary onClick={() => onOpenImport(roots(needsNext))}>复制 / 导入 R{level} 题</Primary> : (
          <Primary onClick={() => void controller.generate(controllerPlan(needsNext), 'manual')}>
            <Sparkles className="size-4" /> 出 R{level} 题
          </Primary>
        )}
        <OtherChoices choices={parkChoices(needsNext)} />
      </Card>
    )
  }
  if (doc.mode === 'manual' && doc.manual_pack && doc.manual_pack.batch_number === batch.number && (needsGen.length || needsNext.length)) {
    return (
      <Card tone="sky" title={`第 ${batch.number} 批攻坚包已复制（${doc.manual_pack.root_ids.length} 道错题）`} detail="下一步：把外部 AI 的完整回复复制下来，点下面的按钮导入。复制本身不会改变任何进度。">
        <Primary onClick={onImportClipboard}>从剪贴板导入并开始</Primary>
      </Card>
    )
  }
  if (needsGen.length) {
    const later = doc.mode === 'ai' && doc.trigger === 'after_main'
    return (
      <Card tone="amber" title={`${needsGen.length} 道错题还没有补漏题`} detail={`${where(needsGen)}。` + (later ? '按你的设置，真题全部做完后会一起出题。也可以现在就出。' : doc.mode === 'manual' ? '复制攻坚包给外部 AI，再把它的回复导入。' : '让 AI 为这些错题出 R1 题。')}>
        {doc.mode === 'manual' ? <Primary onClick={() => onOpenImport(roots(needsGen))}>复制 / 导入</Primary> : (
          <Primary onClick={() => void controller.generate(controllerPlan(needsGen), 'manual')}>
            <Sparkles className="size-4" /> {later ? '现在就出' : '出 R1 题'}
          </Primary>
        )}
        <OtherChoices choices={parkChoices(needsGen)} />
      </Card>
    )
  }
  if (maxed.length) {
    return (
      <Card tone="bad" title={`${maxed.length} 道错题练到 R5 还没过`} detail="建议回到导图把这个知识点重新看一遍。">
        <Primary onClick={() => onMasterUnits(maxed)}>我已经会了</Primary>
        <OtherChoices choices={parkChoices(maxed).slice(0, 2)} />
      </Card>
    )
  }
  return (
    <Card tone="ok" title="错题全部处理完了" detail={`${summary.cleared} 道击碎${summary.parked ? `，${summary.parked} 道先放着` : ''}。`}>
      <Primary onClick={onBackToMain}>
        <PartyPopper className="size-4" /> 回到真题
      </Primary>
    </Card>
  )
}

function controllerPlan(chains: ChainView[]) {
  const groups = new Map<string, { level: number; palaceId: number; unitIds: string[]; sourceIds: number[]; rootIds: number[] }>()
  for (const chain of chains) {
    const key = `${chain.palaceId}:${chain.nextLevel}`
    const job = groups.get(key) ?? { level: chain.nextLevel, palaceId: chain.palaceId, unitIds: [], sourceIds: [], rootIds: [] }
    if (!job.unitIds.includes(chain.unitId)) job.unitIds.push(chain.unitId)
    job.sourceIds.push(...chain.nextSourceIds)
    job.rootIds.push(chain.rootId)
    groups.set(key, job)
  }
  return [...groups.values()]
}

function failedPlan(chains: ChainView[]) {
  return controllerPlan(chains)
}
