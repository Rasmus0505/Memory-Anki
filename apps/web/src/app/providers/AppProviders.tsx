import { type PropsWithChildren, useEffect } from 'react'
import { BrowserRouter } from 'react-router-dom'
import { QueryClientProvider } from '@tanstack/react-query'
import { Toaster } from 'sonner'
import { AiGenerateConfirmHost } from '@/modules/settings/public'
import { QuizLauncherProvider } from '@/widgets/quiz-launcher'
import { GlobalErrorBoundary } from '@/app/providers/GlobalErrorBoundary'
import { createAppQueryClient } from '@/shared/api/queryClient'
import { GlobalFeedbackProvider } from '@/shared/feedback/GlobalFeedbackProvider'
import { cleanupExpiredAppLogs, logAppError } from '@/shared/logs/model/appLogs'
import { useMutationQueueAutoSync } from '@/shared/persistence/useMutationQueue'
import { LiveStudyPresenceProvider } from '@/modules/session/public'
import { RouteProgressBar } from '@/shared/components/route-progress/RouteProgressBar'
import { NativeDialogProvider } from '@/shared/components/ui/native-dialog'
import { PageHistoryCoordinator } from '@/shared/page-history/PageHistoryCoordinator'
import { PalaceCatalogQueryInvalidationBridge } from '@/modules/content/public'
import { startQuizPracticeProgressSync } from '@/modules/quiz/public'
import { startFreestyleOverlayWrongStateSync } from '@/modules/practice/public'

const queryClient = createAppQueryClient()

export function AppProviders({ children }: PropsWithChildren) {
  useMutationQueueAutoSync()

  useEffect(() => startQuizPracticeProgressSync(), [])
  useEffect(() => startFreestyleOverlayWrongStateSync(), [])

  useEffect(() => {
    cleanupExpiredAppLogs()

    const handleWindowError = (event: ErrorEvent) => {
      logAppError({
        feature: 'window.onerror',
        stage: 'global_error',
        error: event.error ?? event.message ?? '未知前端错误',
        responseSummary: typeof event.filename === 'string' ? `${event.filename}:${event.lineno}:${event.colno}` : '',
        meta: {
          source: event.filename || '',
          lineno: event.lineno || 0,
          colno: event.colno || 0,
        },
      })
    }

    const handleUnhandledRejection = (event: PromiseRejectionEvent) => {
      logAppError({
        feature: 'unhandledrejection',
        stage: 'global_promise_error',
        error: event.reason,
      })
    }

    window.addEventListener('error', handleWindowError)
    window.addEventListener('unhandledrejection', handleUnhandledRejection)
    return () => {
      window.removeEventListener('error', handleWindowError)
      window.removeEventListener('unhandledrejection', handleUnhandledRejection)
    }
  }, [])

  return (
    <QueryClientProvider client={queryClient}>
      <PalaceCatalogQueryInvalidationBridge />
      <BrowserRouter>
        <PageHistoryCoordinator>
          <LiveStudyPresenceProvider>
            <RouteProgressBar />
            <GlobalErrorBoundary>
              <GlobalFeedbackProvider>
                <QuizLauncherProvider>
                  {children}
                  <NativeDialogProvider />
                  <AiGenerateConfirmHost />
                  <Toaster
                    position={window.matchMedia?.('(max-width: 767px)').matches ? 'top-center' : 'bottom-right'}
                    richColors
                    closeButton={false}
                    gap={10}
                    offset={20}
                    mobileOffset={{ top: 'calc(var(--safe-top) + 12px)', left: 16, right: 16 }}
                  />
                </QuizLauncherProvider>
              </GlobalFeedbackProvider>
            </GlobalErrorBoundary>
          </LiveStudyPresenceProvider>
        </PageHistoryCoordinator>
      </BrowserRouter>
    </QueryClientProvider>
  )
}
