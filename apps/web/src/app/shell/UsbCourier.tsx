import { useCallback, useEffect, useRef, useState } from 'react'
import { Usb } from 'lucide-react'
import { request } from '@/shared/api/http'
import { Button } from '@/shared/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/components/ui/dialog'
import { toast } from '@/shared/feedback/toast'
import { cn } from '@/shared/lib/utils'

/**
 * U 盘搬运箱 (backend: core/usb_courier.py). The live database stays on this
 * computer's disk; the USB only carries the latest snapshot between computers.
 * This shows one quiet icon in the sidebar and only interrupts when a decision
 * is needed (both computers studied, or newer data arrived on the stick).
 */
type CourierState =
  | 'disabled'
  | 'usb_missing'
  | 'synced'
  | 'pending'
  | 'saving'
  | 'usb_newer'
  | 'conflict'
  | 'needs_update'
  | 'error'

interface DbSummary {
  palaces?: number
  answers?: number
  last_answer_at?: string | null
}

export interface CourierStatus {
  state: CourierState
  usb_present: boolean
  message: string
  last_export_at?: string | null
  last_import_at?: string | null
  usb_device_name?: string | null
  usb_saved_at?: string | null
  usb_summary?: DbSummary | null
  local_summary?: DbSummary | null
}

const POLL_MS = 5000
// U 盘是唯一的数据来源：有更新的数据就自动载入，不再让人选；只剩「先更新程序」需要动手。
const DECISION_STATES = new Set<CourierState>(['needs_update'])

function getCourierStatus() {
  return request<CourierStatus>('/courier/status', { timeoutMs: 8000 })
}

function resolveCourier(keep: 'usb' | 'local') {
  return request<CourierStatus>('/courier/resolve', {
    method: 'POST',
    body: JSON.stringify({ keep }),
    headers: { 'Content-Type': 'application/json' },
    persistence: false,
    timeoutMs: 120_000,
  })
}

function saveCourierNow() {
  return request<CourierStatus>('/courier/save-now', { method: 'POST', persistence: false, timeoutMs: 120_000 })
}

export function useCourierStatus() {
  const [status, setStatus] = useState<CourierStatus | null>(null)
  // 服务器换上了 U 盘的数据（last_import_at 变了）：页面里还是旧数据，刷新一次。
  const seenImport = useRef<string | null | undefined>(undefined)
  const refresh = useCallback(async () => {
    try {
      const next = await getCourierStatus()
      const imported = next.last_import_at ?? null
      if (seenImport.current === undefined) seenImport.current = imported
      else if (imported !== seenImport.current) {
        seenImport.current = imported
        toast.success('已载入 U 盘里的最新数据，正在刷新…')
        window.setTimeout(() => window.location.reload(), 800)
      }
      setStatus(next)
    } catch {
      // Backend restarting or offline: keep the last known state.
    }
  }, [])
  useEffect(() => {
    void refresh()
    const tick = () => {
      if (document.visibilityState === 'visible') void refresh()
    }
    const timer = window.setInterval(tick, POLL_MS)
    document.addEventListener('visibilitychange', tick)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [refresh])
  return { status, setStatus, refresh }
}

function formatTime(value?: string | null) {
  if (!value) return ''
  const date = new Date(value.includes('T') || value.endsWith('Z') ? value : `${value.replace(' ', 'T')}Z`)
  if (Number.isNaN(date.getTime())) return ''
  const sameDay = date.toDateString() === new Date().toDateString()
  return date.toLocaleString('zh-CN', sameDay
    ? { hour: '2-digit', minute: '2-digit' }
    : { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

export function describeCourier(status: CourierStatus | null): { label: string; tone: 'ok' | 'busy' | 'warn' | 'alert' | 'off' } {
  if (!status || status.state === 'disabled') return { label: 'U 盘搬运未启用', tone: 'off' }
  switch (status.state) {
    case 'synced':
      // 按 U 盘载入时本机有 U 盘里没有的作答：一直提示到下次存盘，告诉你备份在哪。
      if (status.message.includes('U 盘里没有')) return { label: status.message, tone: 'warn' }
      return { label: `已存到 U 盘${status.last_export_at ? ` · ${formatTime(status.last_export_at)}` : ''}，可以拔`, tone: 'ok' }
    case 'saving':
      return { label: '正在存到 U 盘…先别拔', tone: 'busy' }
    case 'pending':
      return { label: '有新记录，几秒后自动存到 U 盘', tone: 'busy' }
    case 'usb_missing':
      return { label: status.message || '没插 U 盘，新记录先存在本机', tone: 'warn' }
    case 'usb_newer':
      return { label: status.message || '正在载入 U 盘里的数据…', tone: 'warn' }
    case 'conflict':
      return { label: '两台电脑都有新记录，需要你选一份', tone: 'alert' }
    case 'needs_update':
      return { label: '先「更新并启动」再载入 U 盘数据', tone: 'alert' }
    default:
      return { label: status.message || 'U 盘同步出错', tone: 'alert' }
  }
}

const toneDot: Record<string, string> = {
  ok: 'bg-success',
  busy: 'bg-warning animate-pulse',
  warn: 'bg-warning',
  alert: 'bg-destructive',
  off: 'hidden',
}

/** Sidebar icon: dot colour = state; click = save now (or open the decision). */
export function UsbCourierButton({
  status,
  onOpenDecision,
  onSaved,
  wide,
}: {
  status: CourierStatus | null
  onOpenDecision: () => void
  onSaved: (status: CourierStatus) => void
  wide: boolean
}) {
  const [busy, setBusy] = useState(false)
  if (!status || status.state === 'disabled') return null
  const { label, tone } = describeCourier(status)
  const click = async () => {
    if (DECISION_STATES.has(status.state)) {
      onOpenDecision()
      return
    }
    if (!status.usb_present) {
      toast.info('插上卷标为 MemoryAnki 的 U 盘后会自动存过去。')
      return
    }
    setBusy(true)
    try {
      const next = await saveCourierNow()
      onSaved(next)
      if (next.state === 'synced') toast.success('已存到 U 盘，可以拔了。')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '存到 U 盘失败')
    } finally {
      setBusy(false)
    }
  }
  return (
    <button
      type="button"
      onClick={() => void click()}
      disabled={busy}
      className={cn(
        'relative inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground',
        wide && 'lg:order-first',
      )}
      aria-label={label}
      title={label}
    >
      <Usb className={cn('size-4', busy && 'animate-pulse')} />
      <span className={cn('absolute right-1.5 top-1.5 size-2 rounded-full ring-2 ring-card', toneDot[tone])} />
    </button>
  )
}

function SummaryLine({ title, summary, when }: { title: string; summary?: DbSummary | null; when?: string }) {
  return (
    <div className="rounded-lg border border-border/70 px-3 py-2">
      <div className="text-sm font-medium">{title}</div>
      <div className="text-xs text-muted-foreground">
        {summary?.answers != null ? `${summary.answers} 条做题记录` : '记录数未知'}
        {summary?.last_answer_at ? ` · 最后做题 ${formatTime(summary.last_answer_at)}` : ''}
        {when ? ` · 存于 ${when}` : ''}
      </div>
    </div>
  )
}

/** Only opens when a decision is needed; also on the phone. */
export function UsbCourierDecision({
  status,
  open,
  onOpenChange,
  onResolved,
}: {
  status: CourierStatus | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onResolved: (status: CourierStatus) => void
}) {
  const [busy, setBusy] = useState<'usb' | 'local' | null>(null)
  if (!status || !DECISION_STATES.has(status.state)) return null
  const other = status.usb_device_name || '另一台电脑'
  const choose = async (keep: 'usb' | 'local') => {
    setBusy(keep)
    try {
      const next = await resolveCourier(keep)
      onResolved(next)
      onOpenChange(false)
      if (keep === 'usb') {
        toast.success('已载入 U 盘数据，正在刷新…')
        window.setTimeout(() => window.location.reload(), 600)
      } else {
        toast.success('已用这台电脑的数据覆盖 U 盘（U 盘旧数据留了备份）。')
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '操作失败，请重试')
    } finally {
      setBusy(null)
    }
  }
  const conflict = status.state === 'conflict'
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent floating={false} className="max-w-md" showCloseButton>
        <DialogHeader>
          <DialogTitle>
            {conflict ? '两台电脑都有新记录' : status.state === 'needs_update' ? '需要先更新程序' : 'U 盘里有更新的数据'}
          </DialogTitle>
          <DialogDescription>
            {conflict
              ? '没法自动合并，选一份继续用。另一份不会删，会留一个备份。'
              : status.state === 'needs_update'
                ? 'U 盘数据来自更新的版本。关掉应用，双击「更新并启动」后会自动载入。'
                : `${other} 存了新的学习进度，这台电脑上没有新记录，可以直接载入。`}
          </DialogDescription>
        </DialogHeader>
        {status.state !== 'needs_update' ? (
          <div className="grid gap-2">
            <SummaryLine title={`U 盘（${other}）`} summary={status.usb_summary} when={formatTime(status.usb_saved_at)} />
            {conflict ? <SummaryLine title="这台电脑" summary={status.local_summary} /> : null}
          </div>
        ) : null}
        <DialogFooter className="gap-2 sm:gap-2">
          {conflict ? (
            <Button variant="outline" disabled={busy !== null} onClick={() => void choose('local')}>
              {busy === 'local' ? '正在存…' : '用这台电脑的'}
            </Button>
          ) : (
            <Button variant="outline" onClick={() => onOpenChange(false)}>稍后</Button>
          )}
          {status.state !== 'needs_update' ? (
            <Button disabled={busy !== null} onClick={() => void choose('usb')}>
              {busy === 'usb' ? '正在载入…' : conflict ? `用 U 盘的（${other}）` : '载入'}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Opens the decision dialog by itself once per new decision. */
export function useCourierDecisionPrompt(status: CourierStatus | null) {
  const [open, setOpen] = useState(false)
  const [promptedFor, setPromptedFor] = useState<string | null>(null)
  useEffect(() => {
    if (!status || !DECISION_STATES.has(status.state)) return
    const key = `${status.state}:${status.usb_saved_at ?? ''}`
    if (key === promptedFor) return
    setPromptedFor(key)
    setOpen(true)
  }, [promptedFor, status])
  return { open, setOpen }
}
