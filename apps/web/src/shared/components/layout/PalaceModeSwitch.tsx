import { useEffect } from 'react'
import { Eye, PenLine } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'
import { isEditableKeyboardTarget, isKeyboardOverlayTarget, isKeyboardShortcutSuspended } from '@/shared/keyboard/keyboardTargets'
import { cn } from '@/shared/lib/utils'
import { useRouteActiveRef } from '@/shared/routing/RouteResidency'

/**
 * 宫殿只有一页：查看 / 编辑 两种状态，用这个开关切换（E 键也行）。
 * 换状态时替换当前历史记录，后退不会在两种状态之间来回跳。
 */
export function PalaceModeSwitch({ palaceId, mode }: { palaceId: number; mode: 'view' | 'edit' }) {
  const navigate = useNavigate()
  const { search } = useLocation()

  const routeActiveRef = useRouteActiveRef()
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!routeActiveRef.current) return // 页面在后台常驻时不响应键盘
      if (event.key.toLowerCase() !== 'e' || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.repeat) return
      if (isEditableKeyboardTarget(event.target) || isKeyboardOverlayTarget(event.target) || isKeyboardShortcutSuspended()) return
      event.preventDefault()
      navigate(mode === 'view' ? `/palaces/${palaceId}/edit${search}` : `/palaces/${palaceId}${search}`, { replace: true })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [routeActiveRef, mode, navigate, palaceId, search])

  const item = (value: 'view' | 'edit', label: string, Icon: typeof Eye) => (
    <button
      type="button"
      aria-pressed={mode === value}
      title={`${label}（E 切换）`}
      onClick={() => {
        if (mode === value) return
        navigate(value === 'edit' ? `/palaces/${palaceId}/edit${search}` : `/palaces/${palaceId}${search}`, { replace: true })
      }}
      className={cn(
        'inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-xs font-medium transition-colors duration-(--duration-press)',
        mode === value ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
      )}
    >
      <Icon className="size-3.5" />
      {label}
    </button>
  )

  return (
    <div role="group" aria-label="查看或编辑" className="inline-flex shrink-0 rounded-lg bg-muted p-0.5" data-testid="palace-mode-switch">
      {item('view', '查看', Eye)}
      {item('edit', '编辑', PenLine)}
    </div>
  )
}
