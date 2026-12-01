import { lazy, Suspense, useSyncExternalStore } from 'react'
import { LoaderCircle } from 'lucide-react'
import { QuizFeelProvider } from '@/modules/quiz/public'
import { QuizFlowDesktop } from './QuizFlowDesktop'
// 手机布局带着上下滑舞台（约 370KB），电脑上用不到：按需加载
const QuizFlowPhone = lazy(() => import('./QuizFlowPhone').then((m) => ({ default: m.QuizFlowPhone })))
import { QuizFlowOverlays } from './QuizFlowPieces'
import { useQuizFlowWorkspace } from './useQuizFlowWorkspace'

const PHONE_QUERY = '(max-width: 1023px)'

function subscribe(listener: () => void) {
  const media = window.matchMedia(PHONE_QUERY)
  media.addEventListener('change', listener)
  return () => media.removeEventListener('change', listener)
}

function useIsPhoneLayout() {
  return useSyncExternalStore(subscribe, () => window.matchMedia(PHONE_QUERY).matches, () => false)
}

/** 刷题流：同一份状态，宽屏用电脑布局（右侧章节地图），窄屏用手机布局（上下滑）。 */
export function QuizFlowWorkspace() {
  const vm = useQuizFlowWorkspace()
  const phone = useIsPhoneLayout()
  const { snapshot, session, progress, store } = vm
  if (snapshot.status === 'error') {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 bg-qf-bg text-qf-muted">
        <p>{snapshot.error}</p>
        <button type="button" onClick={() => void store.load()} className="rounded-xl bg-qf-amber px-4 py-2 text-sm font-semibold text-qf-ink-on-accent">重试</button>
      </div>
    )
  }
  if (!session || !progress) {
    return <div className="flex h-full items-center justify-center bg-qf-bg text-qf-muted"><LoaderCircle className="size-5 animate-spin" /></div>
  }
  // 刷题流整页：真题口味的手感（判定音交给顶部进度条），语义色统一换成深色粘土，所有题型都清楚。
  return (
    <QuizFeelProvider flavor="real" result="none">
    <div className="qf-ink-scope contents">
      {phone ? (
        <Suspense fallback={<div className="flex h-full items-center justify-center bg-qf-bg text-qf-muted"><LoaderCircle className="size-5 animate-spin" /></div>}>
          <QuizFlowPhone vm={vm} />
        </Suspense>
      ) : (
        <QuizFlowDesktop vm={vm} />
      )}
      <QuizFlowOverlays vm={vm} />
    </div>
    </QuizFeelProvider>
  )
}
