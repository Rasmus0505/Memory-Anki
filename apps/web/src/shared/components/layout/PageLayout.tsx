import type { ReactNode } from 'react'
import { cn } from '@/shared/lib/utils'

export function PageContainer({
  children,
  wide = false,
  className,
}: {
  children: ReactNode
  wide?: boolean
  className?: string
}) {
  return (
    <div
      className={cn(
        'mx-auto flex w-full flex-col gap-4 sm:gap-6',
        wide ? 'max-w-7xl' : 'max-w-5xl',
        className,
      )}
    >
      {children}
    </div>
  )
}
