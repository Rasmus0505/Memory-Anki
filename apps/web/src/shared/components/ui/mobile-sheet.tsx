import type { ComponentPropsWithoutRef, ReactNode } from 'react'
import { cn } from '@/shared/lib/utils'

export const MOBILE_SHEET_HEADER_CLASS =
  'flex shrink-0 items-center justify-between gap-3 border-b border-border/70 px-4 pb-3 pt-[max(env(safe-area-inset-top,0px),0.5rem)]'

export function MobileSheetHeader({
  className,
  children,
  ...props
}: { className?: string; children: ReactNode } & Omit<
  ComponentPropsWithoutRef<'div'>,
  'className' | 'children'
>) {
  return (
    <div data-mobile-sheet-header="true" className={cn(MOBILE_SHEET_HEADER_CLASS, className)} {...props}>
      {children}
    </div>
  )
}
