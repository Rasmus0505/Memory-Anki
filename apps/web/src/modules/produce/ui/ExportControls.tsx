import type { ReactNode } from 'react'
import type { ExportBundleRequest, ExportFilters } from '@/shared/api/contracts/produce'
import { Button } from '@/shared/components/ui/button'
import { QUESTION_TYPES } from '../application/exportWorkbench'

export function CheckOption({ label, checked, onChange }: { label: string; checked?: boolean; onChange: (value: boolean) => void }) {
  return <label className="flex min-h-9 cursor-pointer items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-primary" checked={Boolean(checked)} onChange={event => onChange(event.target.checked)} />{label}</label>
}

function Choice({ label, value, onChange, children }: { label: string; value?: string; onChange: (value: string) => void; children: ReactNode }) {
  return <label className="flex flex-col gap-1.5 text-sm"><span>{label}</span><select className="h-10 rounded-lg border border-input bg-card px-2" value={value} onChange={event => onChange(event.target.value)}>{children}</select></label>
}

export function ExportControls({ value, onChange }: { value: ExportBundleRequest; onChange: (value: ExportBundleRequest) => void }) {
  const filters = value.filters!
  const map = value.content!.mindmap!
  const questions = value.content!.questions!
  const updateFilters = (patch: Partial<ExportFilters>) => onChange({ ...value, filters: { ...filters, ...patch } })
  const updateMap = (patch: Partial<typeof map>) => onChange({ ...value, content: { ...value.content, mindmap: { ...map, ...patch } } })
  const updateQuestions = (patch: Partial<typeof questions>) => onChange({ ...value, content: { ...value.content, questions: { ...questions, ...patch } } })
  return <>
    <section className="space-y-3 border-t border-border pt-5">
      <h2 className="font-semibold">组合筛选</h2>
      <div className="grid grid-cols-2 gap-3">
        <Choice label="学习状态" value={filters.learning_status} onChange={learning_status => updateFilters({ learning_status: learning_status as ExportFilters['learning_status'] })}><option value="all">不限</option><option value="learned">已学习过</option><option value="unlearned">尚未学习</option></Choice>
        <Choice label="题目" value={filters.question_status} onChange={question_status => updateFilters({ question_status: question_status as ExportFilters['question_status'] })}><option value="all">全部题目</option><option value="wrong">仅错题</option><option value="unanswered">仅未做题</option><option value="marked">仅已标记</option></Choice>
      </div>
      <div className="flex flex-wrap gap-x-4">{([['due', '今日到期（含逾期）'], ['weak', '薄弱（最近忘记 / 困难）']] as const).map(([key, label]) => <CheckOption key={key} label={label} checked={filters.review_states?.includes(key)} onChange={checked => updateFilters({ review_states: checked ? [...filters.review_states!, key] : filters.review_states!.filter(item => item !== key) })} />)}</div>
      <CheckOption label="只保留命中题目的宫殿" checked={filters.only_palaces_with_matching_questions} onChange={only_palaces_with_matching_questions => updateFilters({ only_palaces_with_matching_questions })} />
      <details open={questions.enabled || filters.question_status !== 'all'} className="rounded-xl border border-border p-3"><summary className="cursor-pointer text-sm font-medium">题目细筛</summary>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <Choice label="错题档位" value={filters.wrong_band} onChange={wrong_band => updateFilters({ wrong_band: wrong_band as ExportFilters['wrong_band'] })}><option value="all">不限档位</option><option value="once">错 1 次</option><option value="repeated">错 ≥ 2 次</option><option value="latest_wrong">最近一次仍错</option></Choice>
          <Choice label="来源" value={filters.source} onChange={source => updateFilters({ source: source as ExportFilters['source'] })}><option value="all">全部来源</option><option value="exam">仅明确真题</option><option value="ai">仅明确 AI 题</option></Choice>
        </div>
        <div className="mt-3 flex flex-wrap gap-2"><Button size="sm" variant="ghost" onClick={() => updateFilters({ question_types: QUESTION_TYPES.filter(([type]) => type !== 'short_answer').map(([type]) => type) })}>客观题</Button><Button size="sm" variant="ghost" onClick={() => updateFilters({ question_types: ['short_answer'] })}>主观题</Button><Button size="sm" variant="ghost" onClick={() => updateFilters({ question_types: [] })}>全部题型</Button></div>
        <div className="grid grid-cols-4 gap-x-2">{QUESTION_TYPES.map(([type, label]) => <CheckOption key={type} label={label} checked={filters.question_types?.includes(type)} onChange={checked => updateFilters({ question_types: checked ? [...filters.question_types!, type] : filters.question_types!.filter(item => item !== type) })} />)}</div>
      </details>
    </section>
    <section className="space-y-3 border-t border-border pt-5"><h2 className="font-semibold">导出内容</h2>
      <CheckOption label="导出思维导图" checked={map.enabled} onChange={enabled => updateMap({ enabled })} />
      {map.enabled && <div className="space-y-2 border-l-2 border-border pl-4"><Choice label="导图范围" value={map.mode} onChange={mode => updateMap({ mode: mode as typeof map.mode })}><option value="full">完整宫殿导图</option><option value="matched_units">仅命中复习单元分支</option></Choice>{([
        ['include_node_ids', '节点 ID'], ['include_marks', '永久标记'], ['include_memory_state', '记忆状态与到期日'], ['include_highlights', '黄色重点'],
      ] as const).map(([key, label]) => <CheckOption key={key} label={label} checked={map[key]} onChange={checked => updateMap({ [key]: checked })} />)}</div>}
      <CheckOption label="导出配套题目" checked={questions.enabled} onChange={enabled => updateQuestions({ enabled })} />
      {questions.enabled && <div className="grid grid-cols-2 border-l-2 border-border pl-4">{([
        ['include_options', '选项'], ['include_answers', '正确答案'], ['include_analysis', '解析'], ['include_attempt_stats', '我的作答统计'], ['include_source', '题目出处'], ['include_bound_nodes', '绑定脑图节点名'],
      ] as const).map(([key, label]) => <CheckOption key={key} label={label} checked={questions[key]} onChange={checked => updateQuestions({ [key]: checked })} />)}</div>}
      <Choice label="排布顺序" value={value.layout} onChange={layout => onChange({ ...value, layout: layout as ExportBundleRequest['layout'] })}><option value="palace_first">每座宫殿先导图后题目</option><option value="maps_first">全部导图在前，题目在后</option></Choice>
      <Choice label="输出格式" value={value.format} onChange={format => onChange({ ...value, format: format as ExportBundleRequest['format'] })}><option value="markdown">Markdown</option><option value="text">纯文本缩进大纲</option><option value="json">JSON</option></Choice>
      <details><summary className="cursor-pointer py-2 text-sm">附加提示词</summary><textarea aria-label="附加提示词" className="min-h-28 w-full rounded-lg border border-input bg-background p-3 text-sm" maxLength={20000} placeholder="给外部 AI 的出题或讲解指令" value={value.prompt} onChange={event => onChange({ ...value, prompt: event.target.value })} /></details>
    </section>
  </>
}
