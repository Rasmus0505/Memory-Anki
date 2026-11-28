import { Copy, Download, FileOutput, LoaderCircle, RotateCcw } from 'lucide-react'
import { Button } from '@/shared/components/ui/button'
import { applyExportPreset, defaultExportRequest, QUESTION_TYPES } from '../application/exportWorkbench'
import { useExportWorkbench } from '../application/useExportWorkbench'
import { ExportScopeTree } from './ExportScopeTree'
import { ExportControls } from './ExportControls'

export function ExportWorkbench() {
  const state = useExportWorkbench()
  const { value, setValue, preview, selected, loading, action } = state
  const filters = value.filters!
  const filterTags = [
    filters.learning_status === 'learned' ? '已学习过' : filters.learning_status === 'unlearned' ? '尚未学习' : '',
    filters.review_states?.length ? filters.review_states.map(item => item === 'due' ? '待复习' : '薄弱').join(' 或 ') : '',
    filters.question_status === 'wrong' ? '仅错题' : filters.question_status === 'unanswered' ? '仅未做题' : filters.question_status === 'marked' ? '仅已标记' : '',
    filters.wrong_band === 'once' ? '错 1 次' : filters.wrong_band === 'repeated' ? '错 ≥ 2 次' : filters.wrong_band === 'latest_wrong' ? '最近仍错' : '',
    filters.source !== 'all' ? filters.source === 'exam' ? '明确真题' : '明确 AI 题' : '',
    ...(filters.question_types ?? []).map(type => QUESTION_TYPES.find(([key]) => type === key)?.[1] ?? type),
    filters.only_palaces_with_matching_questions ? '保留命中题目的宫殿' : '',
  ].filter(Boolean)
  const resetFilters = () => setValue({ ...value, filters: defaultExportRequest().filters })
  const disabled = Boolean(action || loading || !state.enabled || !preview?.content || !selected.length)
  return <main className="mx-auto w-full max-w-7xl space-y-6 px-4 py-6 pb-28 sm:px-6" aria-label="复制导出工作台">
    <header className="space-y-4">
      <div className="flex items-center gap-3"><span className="grid size-11 place-items-center rounded-xl bg-primary-soft text-primary-strong"><FileOutput className="size-6" /></span><h1 className="text-2xl font-semibold tracking-tight">复制导出</h1></div>
      <div className="flex flex-wrap gap-2">{([
        ['full', '整章导图 + 题库全量打包'], ['wrong', '错题 + 完整导图'], ['review', '仅待复习 / 薄弱导图速览'],
      ] as const).map(([key, label]) => <Button key={key} variant="outline" className="h-auto min-h-9 whitespace-normal rounded-full py-2 text-left" onClick={() => setValue(applyExportPreset(value, key))}>{label}</Button>)}</div>
    </header>
    <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(320px,420px)_minmax(0,1fr)]">
      <div className="space-y-5 rounded-2xl border border-border bg-card p-4 sm:p-5" aria-busy={Boolean(action)}>
        {state.catalogError ? <div role="alert" className="space-y-3"><p>{state.catalogError}</p><Button variant="outline" onClick={state.retry}>重试加载范围</Button></div> : state.catalog ? <ExportScopeTree catalog={state.catalog} selected={selected} onChange={ids => setValue({ ...value, scope: { ...value.scope, palace_ids: ids } })} /> : <p className="flex items-center gap-2 text-sm text-muted-foreground"><LoaderCircle className="size-4 animate-spin" />正在加载范围…</p>}
        <ExportControls value={value} onChange={setValue} />
      </div>
      <section className="min-w-0 space-y-4 lg:sticky lg:top-4 lg:self-start" aria-label="导出预览">
        <div className="rounded-2xl border border-border bg-card p-5">
          <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-semibold">命中概览</h2><span className="text-xs text-muted-foreground">Token 为估算值</span></div>
          <p className="mt-4 text-lg font-medium tabular-nums" aria-live="polite">{preview ? `${preview.stats.chapter_count} 章 · ${preview.stats.palace_count} 座宫殿 · ${preview.stats.unit_count} 个复习单元 · ${preview.stats.question_count} 道题目` : loading ? '正在计算…' : '选择范围后显示统计'}</p>
          {preview && <p className="mt-2 text-sm tabular-nums text-muted-foreground">{preview.stats.char_count.toLocaleString()} 字 · 约 {preview.stats.estimated_tokens.toLocaleString()} Token</p>}
          {filterTags.length > 0 && <div className="mt-4 flex flex-wrap items-center gap-2">{filterTags.map(tag => <span key={tag} className="rounded-full bg-secondary px-2.5 py-1 text-xs">{tag}</span>)}<button type="button" className="text-xs text-primary" onClick={resetFilters}>重置筛选</button></div>}
        </div>
        {state.pendingWrites > 0 && <p role="status" className="rounded-xl border border-border bg-secondary/60 p-3 text-sm">有 {state.pendingWrites} 项修改尚未同步；这里导出服务器已保存的内容。</p>}
        {preview?.notices.map(notice => <p key={notice} className="rounded-xl bg-secondary/60 p-3 text-sm text-muted-foreground">{notice}</p>)}
        <div className="overflow-hidden rounded-2xl border border-border bg-card">
          <div className="flex items-center justify-between border-b border-border px-4 py-3"><h2 className="text-sm font-medium">内容预览</h2><Button size="sm" variant="ghost" onClick={state.retry} disabled={loading}><RotateCcw className="size-3.5" />刷新</Button></div>
          {!selected.length ? <div className="grid min-h-72 place-content-center gap-2 px-6 text-center"><p className="font-medium">先选择学科、章节或宫殿</p><p className="text-sm text-muted-foreground">勾选章节即可打包整章内容。</p></div> : !state.enabled ? <p className="p-8 text-center text-sm">请至少开启思维导图或配套题目。</p> : state.error ? <div role="alert" className="space-y-4 p-6"><p className="text-sm">{state.error}</p><Button variant="outline" onClick={state.retry}>原地重试</Button></div> : loading ? <div className="flex min-h-72 items-center justify-center gap-2 text-sm text-muted-foreground"><LoaderCircle className="size-4 animate-spin" />正在组装预览…</div> : preview && (!preview.content || !preview.stats.palace_count || (!value.content!.mindmap!.enabled && !preview.stats.question_count)) ? <div className="space-y-4 p-8 text-center"><p>所选范围没有符合当前组合条件的内容。</p><Button variant="outline" onClick={resetFilters}>重置筛选</Button></div> : <pre className="max-h-[60vh] min-h-72 overflow-auto whitespace-pre-wrap break-words p-4 text-xs leading-6 sm:text-sm">{preview?.content}</pre>}
          {preview?.truncated && <p className="border-t border-border bg-secondary/50 px-4 py-3 text-sm">预览已截断，复制与下载为完整内容。</p>}
        </div>
        <div className="flex flex-wrap gap-3 rounded-2xl border border-border bg-card p-4">
          <Button className="flex-1" size="lg" disabled={disabled} loading={action === 'copy'} onClick={() => void state.perform('copy')}><Copy className="size-4" />一键复制到剪贴板</Button>
          <Button variant="outline" size="lg" disabled={disabled} loading={action === 'download'} onClick={() => void state.perform('download')}><Download className="size-4" />下载为文件</Button>
        </div>
      </section>
    </div>
  </main>
}
