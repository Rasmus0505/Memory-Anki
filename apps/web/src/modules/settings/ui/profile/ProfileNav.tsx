import { Archive, Bot, BrainCircuit, Cpu, GraduationCap, HardDriveDownload, Keyboard, Sprout, Trash2, TriangleAlert, Volume2 } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import { cn } from '@/shared/lib/utils'

/**
 * 设置只有一层：每一项都是一页，页内不再有第二排标签。
 * 有的项落在同一路由的不同分区（?section= / ?tab=），对用户来说没有区别。
 */
interface NavItem { href: string; label: string; icon: LucideIcon }

const GROUPS: { label: string; items: NavItem[] }[] = [
  {
    label: '学习',
    items: [
      { href: '/profile/growth', label: '成长', icon: Sprout },
      { href: '/profile', label: '考试与外观', icon: GraduationCap },
      { href: '/profile/feedback', label: '声音与反馈', icon: Volume2 },
      { href: '/profile?section=shortcuts', label: '快捷键', icon: Keyboard },
      { href: '/profile/ai', label: 'AI', icon: Bot },
      { href: '/profile/engine', label: '学习引擎', icon: BrainCircuit },
    ],
  },
  {
    label: '数据',
    items: [
      { href: '/profile/backups', label: '备份与恢复', icon: Archive },
      { href: '/profile/backups?tab=transfer', label: '导入导出', icon: HardDriveDownload },
      { href: '/profile/backups?tab=trash', label: '回收站', icon: Trash2 },
      { href: '/profile?section=runtime', label: '本机', icon: Cpu },
      { href: '/profile/backups?tab=danger', label: '危险区', icon: TriangleAlert },
    ],
  },
]

export const PROFILE_NAV_ITEMS = GROUPS.flatMap((group) => group.items)

function isActive(href: string, pathname: string, search: string) {
  const [path, query = ''] = href.split('?')
  if (path !== pathname) return false
  const want = new URLSearchParams(query)
  const have = new URLSearchParams(search)
  const key = path === '/profile' ? 'section' : 'tab'
  return (want.get(key) ?? '') === (have.get(key) ?? '') || (!want.get(key) && have.get(key) === 'backups')
}

/** The page title is the item the learner picked. */
export function useProfileNavLabel(fallback: string) {
  const { pathname, search } = useLocation()
  return PROFILE_NAV_ITEMS.find((item) => isActive(item.href, pathname, search))?.label ?? fallback
}

export function ProfileNav() {
  const { pathname, search } = useLocation()

  return (
    <nav aria-label="设置" className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1 [scrollbar-width:none] lg:mx-0 lg:flex-col lg:gap-0.5 lg:overflow-visible lg:p-0">
      {GROUPS.map((group, index) => (
        <div key={group.label} className="contents lg:block">
          <div className={cn('hidden px-3 pb-1 text-[11px] font-medium tracking-[0.08em] text-ink-faint lg:block', index > 0 && 'mt-4')}>
            {group.label}
          </div>
          {group.items.map(({ href, label, icon: Icon }) => {
            const active = isActive(href, pathname, search)
            return (
              <Link
                key={href}
                to={href}
                replace
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'ma-pressable inline-flex min-h-10 shrink-0 items-center gap-2.5 whitespace-nowrap rounded-lg px-3 text-sm font-medium transition-colors lg:min-h-9 lg:w-full',
                  active ? 'bg-primary-soft text-primary-strong' : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                  href.endsWith('danger') && !active && 'lg:text-destructive/80',
                )}
              >
                <Icon className="size-4 shrink-0" />
                <span className="truncate">{label}</span>
              </Link>
            )
          })}
        </div>
      ))}
    </nav>
  )
}
