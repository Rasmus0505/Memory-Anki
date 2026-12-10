import { useEffect, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ENGLISH_ZONE_TARGETS, rememberEnglishZone } from '@/shared/routing/englishZone'
import { BookOpenText, Captions, ListChecks, type LucideIcon } from 'lucide-react'
import { PageContainer } from '@/shared/components/layout/PageLayout'
import { PageHeader } from '@/shared/components/layout/PageHeader'
import { cn } from '@/shared/lib/utils'

export type EnglishHubZone = 'hub' | 'practice' | 'listening' | 'cloze'

const ZONE_LINKS: Array<{ id: Exclude<EnglishHubZone, 'hub'>; label: string; to: string; icon: LucideIcon }> = [
  { id: 'practice', label: '刷题', to: ENGLISH_ZONE_TARGETS.practice, icon: ListChecks },
  { id: 'listening', label: '听写', to: ENGLISH_ZONE_TARGETS.listening, icon: Captions },
  { id: 'cloze', label: '完形', to: ENGLISH_ZONE_TARGETS.cloze, icon: BookOpenText },
]

/** 英语只有一个入口：顶部这一排在 刷题 / 听写 / 完形 之间切换，并记住上次的选择。 */
export function EnglishZoneNav({ zone = 'hub', sticky = true, className }: { zone?: EnglishHubZone; sticky?: boolean; className?: string }) {
  useEffect(() => {
    if (zone === 'hub') return
    rememberEnglishZone(zone)
  }, [zone])
  return (
    <div
      role="navigation"
      aria-label="英语分区"
      data-testid="english-zone-nav"
      className={cn(
        'flex w-full max-w-md gap-1 self-start rounded-xl border border-border/70 bg-muted/90 p-1 backdrop-blur-md',
        sticky ? 'sticky top-0 z-30' : null,
        className,
      )}
    >
      {ZONE_LINKS.map((item) => {
        const Icon = item.icon
        const active = zone === item.id
        return (
          <Link
            key={item.id}
            to={item.to}
            data-testid={`english-zone-${item.id}`}
            replace
            aria-current={active ? 'page' : undefined}
            className={cn(
              'ma-pressable inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-medium transition-colors',
              active
                ? 'bg-background text-foreground shadow-soft'
                : 'text-muted-foreground hover:bg-background/60 hover:text-foreground',
            )}
          >
            <Icon className="size-4" />
            {item.label}
          </Link>
        )
      })}
    </div>
  )
}

export function EnglishZoneLayout({
  zone = 'hub',
  children,
  title = '英语学习',
  description = '上传视频生成逐句听写课程。',
  showZoneNav = true,
}: { zone?: EnglishHubZone; children: ReactNode; title?: string; description?: string; showZoneNav?: boolean }) {
  return (
    <PageContainer wide className="gap-5">
      <PageHeader title={title} description={description} />

      {showZoneNav ? <EnglishZoneNav zone={zone} /> : null}

      <div className="min-h-[50vh]">{children}</div>
    </PageContainer>
  )
}
