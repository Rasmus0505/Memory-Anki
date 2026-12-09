import { Suspense } from 'react'
import { AppProviders } from '@/app/providers/AppProviders'
import { lazyWithRetry } from '@/shared/lib/lazyWithRetry'

const DesktopApp = lazyWithRetry(() => import('@/app/DesktopApp'))

function AppFallback() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background text-sm text-muted-foreground">
      正在加载...
    </div>
  )
}

export default function App() {
  return (<AppProviders> <Suspense fallback={<AppFallback />}> <DesktopApp /> </Suspense> </AppProviders>)
}
