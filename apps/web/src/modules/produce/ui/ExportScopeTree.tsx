import { useState } from 'react'
import { ChevronDown, ChevronRight, Search } from 'lucide-react'
import type { ExportCatalogResponse } from '@/shared/api/contracts/produce'
import { Checkbox } from '@/shared/components/ui/checkbox'
import { Button } from '@/shared/components/ui/button'
import { buildExportTree, toggleExportSelection, type ExportTreeNode } from '../application/exportWorkbench'

export function ExportScopeTree({ catalog, selected, onChange }: { catalog: ExportCatalogResponse; selected: number[]; onChange: (ids: number[]) => void }) {
  const [query, setQuery] = useState('')
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const roots = buildExportTree(catalog)
  const chosen = new Set(selected)
  const search = query.trim().toLocaleLowerCase()
  const matches = (node: ExportTreeNode): boolean => node.label.toLocaleLowerCase().includes(search) || node.children.some(matches)
  const renderNode = (node: ExportTreeNode, depth: number, ancestorMatch = false) => {
    const ownMatch = ancestorMatch || node.label.toLocaleLowerCase().includes(search)
    if (search && !ownMatch && !matches(node)) return null
    const count = node.palaceIds.filter(id => chosen.has(id)).length
    const checked = count > 0 && count === node.palaceIds.length ? true : count > 0 ? 'indeterminate' as const : false
    const expanded = search || !collapsed.has(node.key)
    return <div key={node.key}>
      <div className="flex min-h-10 items-center gap-2 rounded-lg pr-2 hover:bg-secondary/60" style={{ paddingLeft: depth * 16 }}>
        {node.children.length ? <button type="button" aria-label={`${expanded ? '收起' : '展开'}${node.label}`} className="grid size-7 shrink-0 place-items-center" onClick={() => setCollapsed(current => { const next = new Set(current); if (next.has(node.key)) next.delete(node.key); else next.add(node.key); return next })}>{expanded ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}</button> : <span className="w-7 shrink-0" />}
        <Checkbox checked={checked} disabled={!node.palaceIds.length} aria-label={`选择${node.label}`} onCheckedChange={value => onChange(toggleExportSelection(selected, node.palaceIds, value === true))} />
        <button type="button" className="min-w-0 flex-1 truncate text-left text-sm" onClick={() => onChange(toggleExportSelection(selected, node.palaceIds, checked !== true))}>{node.label}</button>
        {node.children.length > 0 && <span className="text-xs tabular-nums text-muted-foreground">{count}/{node.palaceIds.length}</span>}
      </div>
      {expanded && node.children.map(child => renderNode(child, depth + 1, Boolean(search && ownMatch)))}
    </div>
  }
  const allKeys = (nodes: ExportTreeNode[]): string[] => nodes.flatMap(node => [node.key, ...allKeys(node.children)])
  return <section className="space-y-3" aria-label="导出范围">
    <h2 className="font-semibold">选择范围</h2>
    <label className="flex items-center gap-2 rounded-lg border border-input px-3"><Search className="size-4 text-muted-foreground" /><input aria-label="搜索学科、章节或宫殿" placeholder="搜索学科、章节或宫殿" className="h-10 w-full bg-transparent text-sm outline-none" value={query} onChange={event => setQuery(event.target.value)} /></label>
    <div className="flex flex-wrap gap-1.5">
      <Button size="sm" variant="outline" onClick={() => onChange(catalog.palaces.map(p => p.id))}>全选</Button>
      <Button size="sm" variant="outline" onClick={() => onChange([])}>清空</Button>
      <Button size="sm" variant="outline" onClick={() => onChange(catalog.palaces.filter(p => p.due).map(p => p.id))}>只选今日到期</Button>
      <Button size="sm" variant="outline" onClick={() => onChange(catalog.palaces.filter(p => p.wrong).map(p => p.id))}>只选有错题</Button>
    </div>
    <div className="flex gap-3 text-xs text-muted-foreground"><button type="button" onClick={() => setCollapsed(new Set())}>全部展开</button><button type="button" onClick={() => setCollapsed(new Set(allKeys(roots)))}>全部收起</button><span className="ml-auto">已选 {selected.length} 座宫殿</span></div>
    <div className="max-h-96 overflow-auto rounded-lg border border-border p-2">{roots.map(node => renderNode(node, 0))}{!roots.some(matches) && <p className="p-4 text-sm text-muted-foreground">没有匹配的范围</p>}</div>
  </section>
}
