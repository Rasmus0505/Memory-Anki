import { forwardRef, type ReactNode } from 'react'
import { Dialog, DialogContent } from '@/shared/components/ui/dialog'
import { cn } from '@/shared/lib/utils'

/** 电脑端刷题流的深色粘土舞台：不跟随浅色主题，和手机牌堆同一套泥色。 */
export const QUIZ_CLAY_STAGE_CLASS = 'dark qf-answer-theme qf-clay-desk'

export const QuizWindowFrame = forwardRef<HTMLDivElement, {
  open: boolean
  onOpenChange: (open: boolean) => void
  presentation: 'dialog' | 'page'
  immersivePwa?: boolean
  /** 电脑端套上深色粘土舞台。 */
  clayStage?: boolean
  className: string
  children: ReactNode
}>(function QuizWindowFrame({ open, onOpenChange, presentation, immersivePwa = false, clayStage = false, className, children }, ref) {
  if (presentation === 'page') {
    return (
      <section
        ref={ref}
        aria-label="刷题流"
        hidden={!open}
        data-keyboard-shortcuts-suspended={open ? 'true' : undefined}
        data-testid="freestyle-quiz-page"
        data-quiz-stage={clayStage ? 'clay' : undefined}
        className={!open ? 'hidden' : immersivePwa
          ? 'flex h-full min-h-0 min-w-0 w-full flex-1 flex-col overflow-hidden p-0'
          : cn(
            'flex h-full min-h-0 min-w-0 w-full flex-1 flex-col overflow-hidden p-4 sm:p-6',
            clayStage ? QUIZ_CLAY_STAGE_CLASS : 'bg-background',
          )}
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
          accessibleTitle="刷题流"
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
    <DialogContent ref={ref} floatingId="freestyle-scope-quiz" showCloseButton expandOnOpen dismissOnInteractOutside={false} className={cn(className, clayStage && QUIZ_CLAY_STAGE_CLASS)} data-quiz-stage={clayStage ? 'clay' : undefined} data-keyboard-shortcuts-suspended="true" data-testid="freestyle-scope-quiz-dialog">
      {children}
    </DialogContent>
  </Dialog>
})
