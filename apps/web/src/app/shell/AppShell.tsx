import { useEffect, useRef, useState, type PropsWithChildren, type ReactNode } from 'react'
import { ChevronRight, Settings, UserRound } from 'lucide-react'
import { NavLink, useLocation } from 'react-router-dom'
import {
  preloadFreestylePage,
  preloadPalaceEditPage,
  preloadPalaceListPage,
  preloadPalaceShelfPage,
  preloadPracticeRoutes,
  preloadProfilePage,
} from '@/app/router/appRoutes'
import { resolveAppLayoutMode, type AppLayoutMode } from '@/app/router/routeLayoutMeta'
import { ensureStudyTextLibrary } from '@/shared/study-text/studyTextLibrary'
import { markBoot } from '@/shared/lib/bootTiming'
import { useClientPreferenceBootstrap } from '@/app/providers/useClientPreferenceBootstrap'
import { Sheet, SheetClose, SheetContent, SheetHeader, SheetTitle } from '@/shared/components/ui/sheet'
import { OPEN_APP_NAV_EVENT } from '@/shared/lib/appNav'
import { cn } from '@/shared/lib/utils'
import {
  UsbCourierButton,
  UsbCourierDecision,
  useCourierDecisionPrompt,
  useCourierStatus,
} from '@/app/shell/UsbCourier'
import { GlobalCommandPalette } from '@/app/shell/GlobalCommandPalette'
import { useRouteDepthTransition } from '@/app/shell/useRouteDepthTransition'
import { installUiSounds, playUiSound } from '@/shared/feedback/uiSounds'
import { installPointerLight } from '@/shared/ambient/pointerLight'
import { GlobalBackButton } from '@/app/shell/GlobalBackButton'
import { navSections, type NavSectionDefinition } from '@/app/shell/navSections'
import { describeNavigationPath } from '@/shared/page-history/sectionRouteHierarchy'
import { resolveConcreteTarget } from '@/shared/routing/routeRedirects'
import { handleNavClickOnCurrentPage, resolveNavSectionTarget, useRememberNavSectionVisit, warmNavSection } from '@/app/shell/navSectionMemory'

// One slim rail on every page: the same width whether you are on the quiz stage or the shelf,
// so switching pages never makes the layout jump. Labels sit under the icons.
const RAIL_WIDTH_CLASS = 'w-(--spacing-shell-rail)'

function scheduleIdleWarmup(callback: () => void) {
  if (typeof window === 'undefined') return () => {}
  const idleWindow = window as Window & {
    requestIdleCallback?: (callback: () => void) => number
    cancelIdleCallback?: (handle: number) => void
  }
  if (typeof idleWindow.requestIdleCallback === 'function') {
    const handle = idleWindow.requestIdleCallback(callback)
    return () => idleWindow.cancelIdleCallback?.(handle)
  }
  const timeout = window.setTimeout(callback, 0)
  return () => window.clearTimeout(timeout)
}

function useCurrentFullPath() {
  const { pathname, search, hash } = useLocation()
  return `${pathname}${search}${hash}`
}

function NavSectionLink({ section, pathname }: { section: NavSectionDefinition; pathname: string }) {
  const { to, label, icon: Icon } = section
  const currentFullPath = useCurrentFullPath()
  const isActive = section.matches(pathname)
  const target = resolveNavSectionTarget(section, isActive, currentFullPath)
  return (
    <NavLink
      to={target}
      end={to === '/'}
      onClick={(event) => handleNavClickOnCurrentPage(event, target, currentFullPath)}
      className={cn(
        'ma-rail-item group relative flex w-full flex-col items-center justify-center gap-1 rounded-xl px-1 py-2 text-[11px] font-medium',
        isActive ? 'ma-nav-current ma-tab-active' : 'text-muted-foreground hover:bg-accent hover:text-foreground',
      )}
      onMouseEnter={() => warmNavSection(section)}
      onFocus={() => warmNavSection(section)}
      aria-current={isActive ? 'page' : undefined}
      title={label}
    >
      <Icon className="size-[18px]" />
      <span className="max-w-full truncate leading-none">{label}</span>
    </NavLink>
  )
}

function RailContent({ courier }: { courier?: ReactNode }) {
  const { pathname } = useLocation()
  const currentFullPath = useCurrentFullPath()

  useRememberNavSectionVisit()

  useEffect(() => {
    preloadPracticeRoutes()
    void preloadFreestylePage()
    void preloadPalaceShelfPage()
    void preloadPalaceListPage()
  }, [])

  useEffect(() => {
    if (resolveAppLayoutMode(pathname) === 'immersive') return
    void ensureStudyTextLibrary().catch(() => undefined)
  }, [pathname])

  useEffect(() => {
    if (pathname !== '/') return
    return scheduleIdleWarmup(() => { void preloadPalaceEditPage() })
  }, [pathname])

  const settingsActive = pathname === '/profile' || pathname.startsWith('/profile/')
  return (
    <>
      <div className="flex flex-col items-center gap-3 px-2 pb-1 pt-4">
        <NavLink to="/freestyle/quiz" className="flex items-center justify-center rounded-md" aria-label="Memory Anki · 回到刷题" title="Memory Anki">
          <div className="ma-display flex size-9 shrink-0 items-center justify-center rounded-[4px] bg-mark text-[17px] font-semibold text-primary-foreground shadow-[inset_0_1px_0_rgb(255_255_255/0.18),0_1px_2px_rgb(0_0_0/0.18)]">
            记
          </div>
        </NavLink>
        <GlobalBackButton />
      </div>

      <nav className="flex flex-1 flex-col items-stretch gap-1 px-2 py-3" aria-label="主导航">
        {navSections.map((section) => (
          <NavSectionLink key={section.to} section={section} pathname={pathname} />
        ))}
      </nav>

      <div className="flex flex-col items-center gap-1 px-2 pb-3 pt-2">
        {courier}
        <NavLink
          to="/profile"
          onClick={(event) => handleNavClickOnCurrentPage(event, '/profile', currentFullPath)}
          onPointerEnter={() => void preloadProfilePage()}
          onFocus={() => void preloadProfilePage()}
          className={cn(
            'ma-rail-item flex w-full flex-col items-center justify-center gap-1 rounded-xl px-1 py-2 text-[11px] font-medium',
            settingsActive ? 'ma-nav-current ma-tab-active' : 'text-muted-foreground hover:bg-accent hover:text-foreground',
          )}
          aria-label="设置"
          title="设置"
        >
          <Settings className="size-[18px]" />
          <span className="leading-none">设置</span>
        </NavLink>
      </div>
    </>
  )
}

function MobileNavItem({ to, label, icon: Icon, isActive, onWarm }: { to: string; label: string; icon: NavSectionDefinition['icon']; isActive: boolean; onWarm: () => void }) {
  const currentFullPath = useCurrentFullPath()
  return (
    <NavLink
      to={to}
      onClick={(event) => handleNavClickOnCurrentPage(event, to, currentFullPath)}
      className={cn(
        'ma-pressable flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1.5 text-[11px] font-medium transition-colors',
        isActive
          ? 'ma-tab-active bg-primary-soft text-primary-strong'
          : 'text-muted-foreground hover:bg-secondary/70 hover:text-foreground',
      )}
      aria-current={isActive ? 'page' : undefined}
      onFocus={onWarm}
      onTouchStart={onWarm}
    >
      <Icon className="size-[18px]" />
      <span className="max-w-full truncate">{label}</span>
    </NavLink>
  )
}

/** Phone tab bar: the four study areas plus 我的 (settings and data). */
const MOBILE_SECTION_KEYS = ['freestyle-quiz', 'freestyle', 'palaces', 'english'] as const

function SwitchPageSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { pathname, search } = useLocation()
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        className="rounded-t-3xl p-0 pb-[max(env(safe-area-inset-bottom),1rem)]"
        aria-label="切换页面"
        aria-describedby={undefined}
      >
        <SheetHeader className="border-b border-border/70 px-5 pb-3 pr-14 pt-5">
          <SheetTitle>切换页面</SheetTitle>
        </SheetHeader>
        <nav className="flex max-h-[70dvh] flex-col gap-1 overflow-y-auto px-3 py-3" aria-label="全部页面">
          {[...navSections.map((section) => ({ key: section.key, to: resolveNavSectionTarget(section, section.matches(pathname), `${pathname}${search}`), label: section.label, icon: section.icon, warm: () => warmNavSection(section) })),
            { key: 'profile', to: '/profile', label: '我的 · 设置与数据', icon: Settings, warm: () => void preloadProfilePage() }].map((item) => {
            const Icon = item.icon
            return (
              <SheetClose asChild key={item.key}>
                <NavLink
                  to={item.to}
                  onTouchStart={item.warm}
                  className="flex min-h-14 items-center gap-3 rounded-xl px-3 text-left transition-colors hover:bg-secondary/70 active:bg-secondary"
                >
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary-strong">
                    <Icon className="size-4" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1 text-sm font-medium">{item.label}</span>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                </NavLink>
              </SheetClose>
            )
          })}
        </nav>
      </SheetContent>
    </Sheet>
  )
}

function MobileBottomNav({ layoutMode }: { layoutMode: AppLayoutMode }) {
  const { pathname } = useLocation()
  const currentFullPath = useCurrentFullPath()
  const [sheetOpen, setSheetOpen] = useState(false)

  useRememberNavSectionVisit()

  useEffect(() => {
    const open = () => setSheetOpen(true)
    window.addEventListener(OPEN_APP_NAV_EVENT, open)
    return () => window.removeEventListener(OPEN_APP_NAV_EVENT, open)
  }, [])

  // 沉浸页没有底栏，各页面自带按钮发事件打开「切换页面」。
  if (layoutMode === 'immersive') return <SwitchPageSheet open={sheetOpen} onOpenChange={setSheetOpen} />

  const sections = navSections.filter((section) => (MOBILE_SECTION_KEYS as readonly string[]).includes(section.key))
  const profileActive = pathname === '/profile' || pathname.startsWith('/profile/')

  return (
    <>
      <nav
        className="fixed inset-x-0 bottom-0 z-40 flex border-t border-border/70 bg-card/96 px-2 pb-[max(env(safe-area-inset-bottom),0.35rem)] pt-1.5 shadow-[0_-10px_34px_color-mix(in_srgb,var(--color-foreground)_12%,transparent)] backdrop-blur-md md:hidden"
        aria-label="移动端主导航"
      >
        {sections.map((section) => {
          const active = section.matches(pathname)
          return (
            <MobileNavItem
              key={section.key}
              to={resolveNavSectionTarget(section, active, currentFullPath)}
              label={section.label}
              icon={section.icon}
              isActive={active}
              onWarm={() => warmNavSection(section)}
            />
          )
        })}
        <MobileNavItem to="/profile" label="我的" icon={UserRound} isActive={profileActive} onWarm={() => void preloadProfilePage()} />
      </nav>
      <SwitchPageSheet open={sheetOpen} onOpenChange={setSheetOpen} />
    </>
  )
}

const APP_TITLE = '记忆宫殿复习系统'

/** 窗口 / 标签页标题写明当前在哪一页（桌面窗口的标题栏、任务栏、手机多任务里都能看到）。 */
function useDocumentTitle(pathname: string) {
  useEffect(() => {
    if (resolveConcreteTarget(pathname) !== pathname) return
    const label = describeNavigationPath(pathname)
    document.title = label && !label.startsWith('/') ? `${label} · ${APP_TITLE}` : APP_TITLE
  }, [pathname])
}

function ShellFrame({ children }: PropsWithChildren) {
  // Start the one text prepare during render so the first card and later pages
  // join the same promise. A failed prepare falls through to the old page loads.
  void ensureStudyTextLibrary().catch(() => undefined)
  const { pathname } = useLocation()
  const layoutMode = resolveAppLayoutMode(pathname)
  useDocumentTitle(pathname)
  const immersiveFeed = layoutMode === 'immersive'
  const mindMapHost = layoutMode !== 'standard'
  const contentRef = useRef<HTMLDivElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)

  useClientPreferenceBootstrap()
  const { status: courierStatus, setStatus: setCourierStatus } = useCourierStatus()
  const courierDecision = useCourierDecisionPrompt(courierStatus)
  // 首屏外壳挂载即视为「应用打开」的终点，配合入口打点显示整段启动耗时。
  useEffect(() => { markBoot('shell') }, [])
  const immersiveRef = useRef(immersiveFeed)
  immersiveRef.current = immersiveFeed
  useEffect(() => installUiSounds(() => immersiveRef.current), [])
  useEffect(() => installPointerLight(), [])
  useRouteDepthTransition({
    rootRef,
    contentRef,
    pathname,
    enabled: layoutMode === 'standard',
    onTransition: () => {
      if (!immersiveRef.current) playUiSound('paper')
    },
  })

  return (
    <>
      <div ref={rootRef} className={cn('isolate', mindMapHost ? 'flex h-dvh flex-col bg-background' : 'min-h-screen bg-background')}>
        <aside
          data-rail-tone={immersiveFeed ? 'stage' : 'paper'}
          className={cn(
            'memory-anki-warm-panel ma-rail fixed inset-y-0 left-0 z-20 hidden flex-col overflow-hidden border-r border-border bg-card md:flex',
            RAIL_WIDTH_CLASS,
          )}
        >
          <RailContent
            courier={(
              <UsbCourierButton
                status={courierStatus}
                wide={false}
                onSaved={setCourierStatus}
                onOpenDecision={() => courierDecision.setOpen(true)}
              />
            )}
          />
        </aside>

        <main
          className={cn(
            'min-w-0 md:pb-0',
            mindMapHost && 'flex min-h-0 flex-1 flex-col',
            immersiveFeed ? 'pb-0' : 'pb-[calc(var(--spacing-shell-bottom-nav)+env(safe-area-inset-bottom,0px))]',
            'md:pl-(--spacing-shell-rail)',
          )}
        >
          <div
            ref={contentRef}
            className={cn(
              mindMapHost ? 'flex min-h-0 w-full max-w-none flex-1 flex-col p-0' : 'mx-auto w-full max-w-[1600px]',
              !mindMapHost && (immersiveFeed
                ? 'px-0 py-0 sm:px-5 sm:py-5 lg:px-7 lg:py-6 xl:px-9'
                : 'px-2 py-2 sm:px-5 sm:py-5 lg:px-7 lg:py-6 xl:px-9'),
            )}
          >
            {children}
          </div>
        </main>
        <MobileBottomNav layoutMode={layoutMode} />
        <GlobalCommandPalette />
        <UsbCourierDecision
          status={courierStatus}
          open={courierDecision.open}
          onOpenChange={courierDecision.setOpen}
          onResolved={setCourierStatus}
        />
      </div>
    </>
  )
}

export function AppShell({ children }: PropsWithChildren) {
  return <ShellFrame>{children}</ShellFrame>
}
