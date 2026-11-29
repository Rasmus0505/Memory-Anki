import { forwardRef, type ReactNode } from 'react'
import { Dialog, DialogContent } from '@/shared/components/ui/dialog'

export const QuizWindowFrame = forwardRef<HTMLDivElement, {
  open: boolean
  onOpenChange: (open: boolean) => void
  presentation: 'dialog' | 'page'
  immersivePwa?: boolean
  className: string
  children: ReactNode
}>(function QuizWindowFrame({ open, onOpenChange, presentation, immersivePwa = false, className, children }, ref) {
  if (presentation === 'page') {
    return (
      <section
        ref={ref}
        aria-label="随心做题"
        hidden={!open}
        data-keyboard-shortcuts-suspended={open ? 'true' : undefined}
        data-testid="freestyle-quiz-page"
        className={!open ? 'hidden' : immersivePwa
          ? 'flex h-full min-h-0 min-w-0 w-full flex-1 flex-col overflow-hidden p-0'
          : 'flex h-full min-h-0 min-w-0 w-full flex-1 flex-col overflow-hidden bg-background p-4 sm:p-6'}
      >
        {children}
      </section>
    )
  }
  if (immersivePwa) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          ref={ref}
          layout="unstyled"
          floating={false}
          showCloseButton={false}
          dismissOnInteractOutside={false}
          accessibleTitle="随心做题"
          className="fixed inset-0 z-[241] flex h-dvh w-screen flex-col overflow-hidden p-0"
          data-keyboard-shortcuts-suspended="true"
          data-testid="freestyle-scope-quiz-dialog"
        >
          {children}
        </DialogContent>
      </Dialog>
    )
  }
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent ref={ref} floatingId="freestyle-scope-quiz" showCloseButton expandOnOpen dismissOnInteractOutside={false} className={className} data-keyboard-shortcuts-suspended="true" data-testid="freestyle-scope-quiz-dialog">
      {children}
    </DialogContent>
  </Dialog>
})
