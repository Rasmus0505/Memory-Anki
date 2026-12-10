import { useEffect, useState } from 'react'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { useNavigationHistory } from '@/shared/page-history/useNavigationHistory'
import { cn } from '@/shared/lib/utils'

/**
 * Two small arrows at the top of the desktop rail: back / forward inside the current section
 * (Alt+← / Alt+→ do the same). Phones have no global bar; deeper pages carry their own back arrow.
 */
export function GlobalBackButton() {
  const { canGoBack, canGoForward, goBack, goForward, sectionLabel, backTargetLabel, forwardTargetLabel } = useNavigationHistory()
  // System fullscreen (mind map / flip card) hides the rail; never float arrows over the stage.
  const [isSystemFullscreen, setIsSystemFullscreen] = useState(() => Boolean(document.fullscreenElement))

  useEffect(() => {
    const handleFullscreenChange = () => setIsSystemFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', handleFullscreenChange)
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange)
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      if (event.key === 'ArrowLeft' && canGoBack) { event.preventDefault(); goBack() }
      else if (event.key === 'ArrowRight' && canGoForward) { event.preventDefault(); goForward() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [canGoBack, canGoForward, goBack, goForward])

  if (isSystemFullscreen) return null

  const section = sectionLabel ? `${sectionLabel}内` : ''
  const backTitle = canGoBack ? `${section}返回${backTargetLabel ? `「${backTargetLabel}」` : '上一页'}（Alt+←）` : '已在起点'
  const forwardTitle = canGoForward ? `${section}前进${forwardTargetLabel ? `到「${forwardTargetLabel}」` : ''}（Alt+→）` : '没有可前进的页面'
  const arrow = 'flex size-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-30'

  return (
    <div className="flex items-center gap-0.5" data-testid="section-history-controls">
      <button type="button" className={cn('ma-pressable', arrow)} aria-label="后退" title={backTitle} disabled={!canGoBack} onClick={goBack}>
        <ArrowLeft className="size-4" />
      </button>
      <button type="button" className={cn('ma-pressable', arrow)} aria-label="前进" title={forwardTitle} disabled={!canGoForward} onClick={goForward}>
        <ArrowRight className="size-4" />
      </button>
    </div>
  )
}
