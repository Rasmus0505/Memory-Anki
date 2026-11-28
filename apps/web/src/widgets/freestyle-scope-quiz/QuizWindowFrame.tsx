import { forwardRef, type ReactNode } from 'react'
import { Dialog, DialogContent } from '@/shared/components/ui/dialog'

export const QuizWindowFrame = forwardRef<HTMLDivElement, {
  open: boolean
  onOpenChange: (open: boolean) => void
  presentation: 'dialog' | 'page'
  className: string
  children: ReactNode
}>(function QuizWindowFrame({ open, onOpenChange, presentation, className, children }, ref) {
  if (presentation === 'page') {
    return <section ref={ref} aria-label="随心做题" hidden={!open} data-keyboard-shortcuts-suspended={open ? 'true' : undefined} data-testid="freestyle-quiz-page" className="flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-background p-4 sm:p-6">{children}</section>
  }
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent ref={ref} floatingId="freestyle-scope-quiz" showCloseButton expandOnOpen dismissOnInteractOutside={false} className={className} data-keyboard-shortcuts-suspended="true" data-testid="freestyle-scope-quiz-dialog">
      {children}
    </DialogContent>
  </Dialog>
})
