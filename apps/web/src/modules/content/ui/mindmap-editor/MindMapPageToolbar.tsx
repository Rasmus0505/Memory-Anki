import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import {
  Brain,
  Check,
  ClipboardList,
  Eye,
  FolderTree,
  Languages,
  MapPin,
  MoreHorizontal,
  PenLine,  Search,
  Target,
  TextSelect,
  Wand2,
} from 'lucide-react'
import { Button } from '@/shared/components/ui/button'
import { useDropdownMenuActionCoordinator } from '@/shared/components/ui/dropdown-menu'
import { Input } from '@/shared/components/ui/input'
import { resolveOverlayPortalContainer } from '@/shared/lib/overlayPortal'
import { cn } from '@/shared/lib/utils'
import type { MindMapTask } from '@/shared/api/contracts'
import { recordSessionRecorderUiAction } from '@/shared/debug/session-recorder'

interface MindMapToolbarSegmentOption { id: number; name: string }
interface MindMapToolbarSegmentControl {
  active: boolean; targetSegmentId: number | 'new' | null; options: MindMapToolbarSegmentOption[]; disabled?: boolean
  onToggle: () => void; onTargetChange: (targetSegmentId: number | 'new' | null) => void; onConfirm: () => void; onCancel: () => void
}
interface MindMapToolbarAction {
  label: string
  onClick: () => void
  disabled?: boolean
  opensOverlay?: boolean
}
interface MindMapToolbarModeControl { value: 'edit' | 'preview' | 'recall'; onChange: (value: 'edit' | 'preview' | 'recall') => void; disabled?: boolean }
interface MindMapToolbarToggleAction extends MindMapToolbarAction { active?: boolean }
type OverflowAction = MindMapToolbarAction & {
  destructive?: boolean
  separatorBefore?: boolean
  active?: boolean
}

/**
 * Plain overflow menu. Radix DropdownMenu's Popper anchor setState loops inside
 * the mind-map host and the canvas error boundary then unmounts 文字转脑图.
 */
const OVERFLOW_MENU_MIN_WIDTH = 192
const OVERFLOW_MENU_MARGIN = 8

function MindMapOverflowMenu({ actions }: { actions: OverflowAction[] }) {
  const menu = useDropdownMenuActionCoordinator()
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null)
  const [box, setBox] = useState<{ top: number; left: number } | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)

  const menuOpen = menu.open
  const setMenuOpen = menu.setOpen

  const place = useCallback(() => {
    if (!anchor) return
    const rect = anchor.getBoundingClientRect()
    const viewportWidth = window.innerWidth
    const measured = menuRef.current?.offsetWidth ?? 0
    const menuWidth = Math.min(
      measured > 0 ? measured : OVERFLOW_MENU_MIN_WIDTH,
      Math.max(OVERFLOW_MENU_MIN_WIDTH, viewportWidth - OVERFLOW_MENU_MARGIN * 2),
    )
    // Prefer right-aligning the panel to the trigger (the usual overflow-menu
    // feel), but clamp inside the viewport so a trigger near the left edge can
    // never push the panel off-screen.
    const maxLeft = Math.max(OVERFLOW_MENU_MARGIN, viewportWidth - OVERFLOW_MENU_MARGIN - menuWidth)
    const left = Math.round(
      Math.min(Math.max(rect.right - menuWidth, OVERFLOW_MENU_MARGIN), maxLeft),
    )
    const top = Math.round(rect.bottom + 4)
    setBox((current) => (
      current && current.top === top && current.left === left ? current : { top, left }
    ))
  }, [anchor])

  useEffect(() => {
    if (!menuOpen || !anchor) return
    place()
    // Re-measure once the panel is mounted so long labels still stay in view.
    const frame = window.requestAnimationFrame(place)
    window.addEventListener('resize', place)
    return () => {
      window.cancelAnimationFrame(frame)
      window.removeEventListener('resize', place)
    }
  }, [anchor, menuOpen, place])

  useEffect(() => {
    if (!menuOpen) return
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target
      if (!(target instanceof Node)) return
      if (anchor?.contains(target)) return
      if (target instanceof Element && target.closest('[data-mindmap-overflow-menu]')) return
      setMenuOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [anchor, menuOpen, setMenuOpen])

  if (!actions.length) return null
  const host = menu.open ? resolveOverlayPortalContainer() : null
  return (
    <>
      <button
        ref={setAnchor}
        type="button"
        aria-label="更多脑图操作"
        aria-haspopup="menu"
        aria-expanded={menu.open}
        className="ma-pressable inline-flex size-9 max-sm:size-8 items-center justify-center rounded-lg border border-input bg-background text-foreground shadow-sm hover:bg-accent"
        onClick={() => menu.setOpen((open) => !open)}
        onKeyDown={(event: ReactKeyboardEvent<HTMLButtonElement>) => {
          if (event.key !== 'Enter' && event.key !== ' ') return
          event.preventDefault()
          menu.setOpen(true)
        }}
      >
        <MoreHorizontal className="size-4" />
      </button>
      {host && box ? createPortal(
        <div
          ref={menuRef}
          role="menu"
          data-mindmap-overflow-menu
          className="z-[250] min-w-48 overflow-y-auto rounded-md border bg-popover p-1 text-popover-foreground shadow-md"
          style={{
            position: 'fixed',
            top: box.top,
            left: box.left,
            maxWidth: `calc(100vw - ${OVERFLOW_MENU_MARGIN * 2}px)`,
            maxHeight: `calc(100dvh - ${box.top + OVERFLOW_MENU_MARGIN}px)`,
          }}
        >
          {actions.map((action, index) => (
            <div key={`${action.label}-${index}`}>
              {action.separatorBefore ? <div className="my-1 h-px bg-border" role="separator" /> : null}
              <button
                type="button"
                role="menuitem"
                disabled={action.disabled}
                aria-checked={action.active ? true : undefined}
                className={cn(
                  'flex w-full items-center justify-between gap-2 rounded-sm px-2 py-1.5 text-left text-sm hover:bg-accent',
                  action.destructive && 'text-destructive',
                )}
                onClick={() => {
                  menu.runAction(() => {
                    recordSessionRecorderUiAction('menu', '菜单操作')
                    action.onClick()
                  }, action.opensOverlay)
                }}
              >
                <span className="min-w-0 flex-1">{action.label}</span>
                {action.active ? <Check className="size-3.5 shrink-0" aria-hidden /> : null}
              </button>
            </div>
          ))}
        </div>,
        host,
      ) : null}
    </>
  )
}

export interface MindMapPageToolbarProps {
  compact?: boolean
  embedded?: boolean
  className?: string
  taskControl?: { value: MindMapTask; onChange: (value: MindMapTask) => void; disabled?: boolean } | null
  searchControl?: {
    value: string
    onChange: (value: string) => void
    placeholder?: string
    resultCount?: number
    /** Opens global palace lookup (or other overlay) without local filtering. */
    onFocus?: () => void
    onClick?: () => void
    readOnly?: boolean
  } | null
  focusAction?: MindMapToolbarAction | null
  fitAction?: MindMapToolbarAction | null
  ratingAction?: MindMapToolbarToggleAction | null
  moreActions?: Array<MindMapToolbarAction & { destructive?: boolean; separatorBefore?: boolean; active?: boolean }>
  segmentControl?: MindMapToolbarSegmentControl | null
  modeControl?: MindMapToolbarModeControl | null
  modeToggle?: MindMapToolbarAction | null
  importMindMapAction?: MindMapToolbarAction | null
  importTextAction?: MindMapToolbarAction | null
  /** Dedicated toggle after modeToggle (编辑右边). Not buried in overflow. */
  englishAction?: MindMapToolbarToggleAction | null
  /** Dedicated text-selection toggle for review/practice hosts. */
  textAction?: MindMapToolbarToggleAction | null
  /** Dedicated permanent-mark mode toggle for edit hosts. Not buried in ⋯. */
  permanentMarkAction?: MindMapToolbarToggleAction | null
  quizAction?: MindMapToolbarAction | null
  immersiveAction?: MindMapToolbarToggleAction | null
  nativeFullscreenAction?: MindMapToolbarToggleAction | null
  clearUiAction?: MindMapToolbarToggleAction | null
}

/** Square icon button below xl so the row fits beside the canvas tools; labelled from xl up. */
const COMPACT_TOGGLE_CLASS = 'max-xl:size-9 max-xl:gap-0 max-xl:px-0 max-sm:size-8'

function resolveSegmentTargetLabel(control: MindMapToolbarSegmentControl) {
  if (!control.active) return '学习组'
  if (control.targetSegmentId === 'new' || control.targetSegmentId == null) return '学习组中 · 新学习组'
  return `学习组中 · ${control.options.find((item) => item.id === control.targetSegmentId)?.name || '当前学习组'}`
}

export function MindMapPageToolbar(props: MindMapPageToolbarProps) {
  const {
    compact = false, embedded = false, className, taskControl = null, searchControl = null, focusAction = null, fitAction = null, ratingAction = null,
    moreActions = [], segmentControl = null, modeControl = null, modeToggle = null, importMindMapAction = null,
    importTextAction = null, englishAction = null, textAction = null, permanentMarkAction = null, quizAction = null,
    immersiveAction = null, nativeFullscreenAction = null, clearUiAction = null,
  } = props
  // englishAction stays a dedicated icon toggle immediately left of 文字模式.
  // quizAction is the first primary icon; do not also bury it in ⋯ (avoids duplicate "做题").
  const legacyActions = [importMindMapAction, importTextAction].filter(Boolean) as MindMapToolbarAction[]
  const overflowActions = [...moreActions, ...legacyActions, immersiveAction, nativeFullscreenAction, clearUiAction].filter(Boolean) as OverflowAction[]
  // moreActions alone must open the ⋯ menu (freestyle: 进入编辑 lives there).
  // Toggles that shape the edit session (英语 / 文字 / 永久标记) stay dedicated buttons.
  const modern = Boolean(
    taskControl || searchControl || focusAction || fitAction || ratingAction || moreActions.length > 0,
  )

  // Embedded: this group is the one that yields width (its search box shrinks),
  // so the canvas tools after it stay on the row instead of scrolling off.
  return (
    <div className={cn(embedded ? cn('flex flex-wrap items-center gap-1 sm:min-w-0 sm:flex-1 sm:flex-nowrap sm:gap-2', searchControl ? 'min-w-0 flex-1' : 'shrink-0') : 'rounded-2xl border border-border/70 bg-background/90 p-3', !embedded && (compact ? 'space-y-2.5' : 'space-y-3'), className)}>
      {/* Phones wrap the embedded flip-card strip instead of hiding scrollable
          tools; from sm up it stays one line beside the canvas tools. */}
      <div className={cn('flex min-w-0 items-center gap-1 sm:gap-2', embedded ? cn('sm:flex-nowrap', searchControl ? 'flex-wrap' : 'flex-nowrap') : 'flex-wrap')}>
        {quizAction ? (
          <Button
            type="button"
            variant="outline"
            size="icon"
            disabled={quizAction.disabled}
            aria-label={quizAction.label}
            title={quizAction.label}
            onClick={quizAction.onClick}
            className="max-sm:size-8"
          >
            <ClipboardList aria-hidden />
          </Button>
        ) : null}
        {ratingAction ? <Button type="button" variant={ratingAction.active ? 'default' : 'outline'} onClick={ratingAction.onClick} disabled={ratingAction.disabled}><Brain className="size-4" />{ratingAction.label}</Button> : null}
        {taskControl ? (
          <div className="inline-flex rounded-lg border border-border/70 bg-background p-1">
            {([{ value: 'build', label: '构建', icon: PenLine }, { value: 'learn', label: '学习', icon: Brain }] as const).map(({ value, label, icon: Icon }) => (
              <button key={value} type="button" disabled={taskControl.disabled} onClick={() => taskControl.onChange(value)} className={cn('inline-flex min-h-10 items-center gap-1.5 rounded-md px-3 text-sm font-medium', taskControl.value === value ? 'bg-foreground text-background' : 'text-muted-foreground hover:bg-muted')}>
                <Icon className="size-4" />{label}
              </button>
            ))}
          </div>
        ) : null}
        {searchControl ? (
          searchControl.readOnly ? (
            <>
              {/* A read-only search is just a launcher for the global lookup:
                  on a phone an icon says the same thing without the input's width. */}
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label={searchControl.placeholder ?? '搜索'}
                title={searchControl.placeholder ?? '搜索'}
                onClick={() => (searchControl.onClick ?? searchControl.onFocus)?.()}
                className="max-sm:size-8 sm:hidden"
              >
                <Search aria-hidden />
              </Button>
              {/* Shrinks first so the canvas tools beside it never scroll off the row. */}
              <div className="relative hidden min-w-36 flex-1 sm:block sm:max-w-sm">
                <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={searchControl.value}
                  readOnly
                  onChange={(event) => searchControl.onChange(event.target.value)}
                  onFocus={() => searchControl.onFocus?.()}
                  onClick={() => searchControl.onClick?.()}
                  placeholder={searchControl.placeholder ?? '搜索标题和备注'}
                  className="min-h-10 pl-9 pr-12"
                />
                {searchControl.value ? <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">{searchControl.resultCount ?? 0}</span> : null}
              </div>
            </>
          ) : (
            <div className="relative min-w-0 flex-1 basis-full sm:basis-auto sm:min-w-36 sm:max-w-sm">
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchControl.value}
                onChange={(event) => searchControl.onChange(event.target.value)}
                onFocus={() => searchControl.onFocus?.()}
                onClick={() => searchControl.onClick?.()}
                placeholder={searchControl.placeholder ?? '搜索标题和备注'}
                className="min-h-10 pl-9 pr-12"
              />
              {searchControl.value ? <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">{searchControl.resultCount ?? 0}</span> : null}
            </div>
          )
        ) : null}
        {focusAction ? <Button type="button" variant="outline" onClick={focusAction.onClick} disabled={focusAction.disabled}><Target className="size-4" />{focusAction.label}</Button> : null}
        {fitAction ? <Button type="button" variant="outline" onClick={fitAction.onClick} disabled={fitAction.disabled}>{fitAction.label}</Button> : null}
        {segmentControl ? <Button type="button" variant={segmentControl.active ? 'default' : 'outline'} onClick={segmentControl.onToggle}><FolderTree className="size-4" />{resolveSegmentTargetLabel(segmentControl)}</Button> : null}
        {segmentControl?.active ? (
          <>
            <select aria-label="学习组目标" className="min-h-10 shrink-0 rounded-md border bg-background px-2 text-sm" value={segmentControl.targetSegmentId === 'new' || segmentControl.targetSegmentId == null ? 'new' : String(segmentControl.targetSegmentId)} onChange={(event) => segmentControl.onTargetChange(event.target.value === 'new' ? 'new' : Number(event.target.value))}>
              <option value="new">新建学习组</option>{segmentControl.options.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
            </select>
            <Button size="sm" onClick={segmentControl.onConfirm}>确认</Button>
            <Button size="sm" variant="outline" onClick={segmentControl.onCancel}>取消</Button>
          </>
        ) : null}
        {!modern && modeControl ? (
          <div className="inline-flex rounded-lg border border-border/70 bg-background p-1">
            {([{ value: 'edit', label: '编辑模式', icon: PenLine }, { value: 'preview', label: '预览模式', icon: Eye }, { value: 'recall', label: '回忆模式', icon: Brain }] as const).map(({ value, label, icon: Icon }) => (
              <button key={value} type="button" onClick={() => modeControl.onChange(value)} className={cn('inline-flex min-h-10 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium', modeControl.value === value ? 'bg-foreground text-background' : 'text-muted-foreground hover:bg-muted')}><Icon className="size-3.5" />{label}</button>
            ))}
          </div>
        ) : null}
        {/* modeToggle is optional primary chrome; freestyle puts 进入编辑 inside moreActions ⋯ instead. */}
        {modeToggle ? <Button type="button" variant="outline" onClick={modeToggle.onClick}><Wand2 className="size-4" />{modeToggle.label}</Button> : null}
        {/* 英语 sits immediately left of 文字模式 as an icon. 做题 is also icon-only.
            Accessible names stay on aria-label/title. */}
        {englishAction ? (
          <Button
            type="button"
            variant={englishAction.active ? 'default' : 'outline'}
            size="icon"
            disabled={englishAction.disabled}
            aria-pressed={Boolean(englishAction.active)}
            aria-label={englishAction.label}
            title={englishAction.label}
            onClick={englishAction.onClick}
            className="max-sm:size-8"
          >
            <Languages aria-hidden />
          </Button>
        ) : null}
        {textAction ? (
          <Button
            type="button"
            variant={textAction.active ? 'default' : 'outline'}
            disabled={textAction.disabled}
            aria-pressed={Boolean(textAction.active)}
            aria-label={textAction.label}
            title={textAction.label}
            onClick={textAction.onClick}
            className={COMPACT_TOGGLE_CLASS}
          >
            {/* Icon until the row is wide enough for words; the name stays in title/aria-label. */}
            <TextSelect className="xl:hidden" aria-hidden />
            <span className="hidden xl:inline">{textAction.label}</span>
          </Button>
        ) : null}
        {permanentMarkAction ? (
          <Button
            type="button"
            variant={permanentMarkAction.active ? 'default' : 'outline'}
            disabled={permanentMarkAction.disabled}
            aria-pressed={Boolean(permanentMarkAction.active)}
            aria-label={permanentMarkAction.label}
            title={permanentMarkAction.label}
            onClick={permanentMarkAction.onClick}
            className={COMPACT_TOGGLE_CLASS}
          >
            <MapPin className="size-4" aria-hidden />
            <span className="hidden xl:inline">{permanentMarkAction.label}</span>
          </Button>
        ) : null}
        {!modern ? legacyActions.map((action) => <Button key={action.label} type="button" variant="outline" disabled={action.disabled} onClick={action.onClick}>{action.label}</Button>) : null}
        {!modern && immersiveAction ? <Button type="button" variant="outline" onClick={immersiveAction.onClick}>{immersiveAction.label}</Button> : null}
        {!modern && nativeFullscreenAction ? <Button type="button" variant="outline" onClick={nativeFullscreenAction.onClick}>{nativeFullscreenAction.label}</Button> : null}
        {!modern && clearUiAction ? <Button type="button" variant="outline" onClick={clearUiAction.onClick}>{clearUiAction.label}</Button> : null}
        <MindMapOverflowMenu actions={overflowActions} />
      </div>
    </div>
  )
}
