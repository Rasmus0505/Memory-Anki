import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import type { ExportBundleResponse, ExportCatalogResponse } from '@/shared/api/contracts/produce'
import { getMutationQueueSummary } from '@/shared/persistence/mutationQueue'
import { toast } from '@/shared/feedback/toast'
import { getExportBundle, getExportCatalog } from '../api/exportApi'
import { defaultExportRequest, EXPORT_PROMPT_KEY } from './exportWorkbench'

export function useExportWorkbench() {
  const [searchParams] = useSearchParams()
  const [value, setValue] = useState(() => {
    const initial = defaultExportRequest()
    initial.scope!.palace_ids = [...new Set((searchParams.get('palace_ids') ?? '').split(',').map(Number).filter(id => Number.isInteger(id) && id > 0))]
    try { initial.prompt = localStorage.getItem(EXPORT_PROMPT_KEY) ?? '' } catch { /* Storage may be unavailable in private contexts. */ }
    return initial
  })
  const [catalog, setCatalog] = useState<ExportCatalogResponse | null>(null)
  const [catalogError, setCatalogError] = useState('')
  const [preview, setPreview] = useState<ExportBundleResponse | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [action, setAction] = useState<'copy' | 'download' | null>(null)
  const [reload, setReload] = useState(0)
  const [pendingWrites, setPendingWrites] = useState(0)
  const requestVersion = useRef(0)
  const selected = value.scope!.palace_ids!
  const enabled = value.content!.mindmap!.enabled || value.content!.questions!.enabled
  const serialized = JSON.stringify(value)

  useEffect(() => {
    const controller = new AbortController()
    setCatalogError('')
    void getExportCatalog(controller.signal).then(result => {
      if (!controller.signal.aborted) setCatalog(result)
    }).catch(reason => { if (!controller.signal.aborted) setCatalogError(reason instanceof Error ? reason.message : '无法加载范围') })
    return () => controller.abort()
  }, [reload])

  useEffect(() => {
    const controller = new AbortController()
    const version = ++requestVersion.current
    setError('')
    setPreview(null)
    if (!selected.length || !enabled) { setLoading(false); return () => controller.abort() }
    setLoading(true)
    const timer = setTimeout(() => {
      void getExportBundle(JSON.parse(serialized), controller.signal).then(result => {
        if (!controller.signal.aborted && version === requestVersion.current) setPreview(result)
      }).catch(reason => {
        if (!controller.signal.aborted && version === requestVersion.current) setError(reason instanceof Error ? reason.message : '预览失败')
      }).finally(() => { if (!controller.signal.aborted && version === requestVersion.current) setLoading(false) })
    }, 350)
    return () => { clearTimeout(timer); controller.abort() }
  }, [serialized, selected.length, enabled, reload])

  useEffect(() => {
    try { localStorage.setItem(EXPORT_PROMPT_KEY, value.prompt ?? '') } catch { /* Export remains available without preference storage. */ }
  }, [value.prompt])

  useEffect(() => {
    const refresh = () => { void getMutationQueueSummary().then(summary => setPendingWrites(summary.total)).catch(() => undefined) }
    refresh()
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [serialized, reload])

  const perform = async (kind: 'copy' | 'download') => {
    if (action || loading || !preview?.content || !selected.length) return
    setAction(kind)
    try {
      const result = await getExportBundle({ ...value, response_mode: 'full' })
      if (!result.content) throw new Error('当前筛选没有可导出的内容。')
      if (kind === 'copy') {
        if (!navigator.clipboard?.writeText) throw new Error('当前环境无法写入剪贴板，请下载文件。')
        await navigator.clipboard.writeText(result.content)
        toast.success(`已复制 ${result.stats.char_count.toLocaleString()} 字 · ${result.stats.question_count} 道题`)
      } else {
        const mime = value.format === 'json' ? 'application/json' : value.format === 'markdown' ? 'text/markdown' : 'text/plain'
        const url = URL.createObjectURL(new Blob([result.content], { type: `${mime};charset=utf-8` }))
        const link = document.createElement('a')
        link.href = url
        link.download = result.suggested_filename
        document.body.append(link)
        link.click()
        link.remove()
        setTimeout(() => URL.revokeObjectURL(url), 1000)
        toast.success(`已下载 ${result.stats.char_count.toLocaleString()} 字 · ${result.stats.question_count} 道题`)
      }
    } catch (reason) { toast.error(reason instanceof Error ? reason.message : '导出失败，请重试。') }
    finally { setAction(null) }
  }
  return { value, setValue, selected, enabled, catalog, catalogError, preview, error, loading, action, pendingWrites,
    retry: () => setReload(current => current + 1), perform }
}
