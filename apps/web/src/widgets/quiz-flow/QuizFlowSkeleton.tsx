import { Skeleton } from '@/shared/components/ui/skeleton'

/**
 * 第一次进刷题流时题库要准备好几秒：先把页面的样子摆出来（顶栏、进度线、题卡、底栏），
 * 内容到了原地换上，不再整屏转圈。
 */
export function QuizFlowSkeleton({ phone = false }: { phone?: boolean }) {
  const block = 'bg-qf-glass'
  return (
    <div aria-busy="true" aria-label="正在准备题目" className={phone ? 'flex h-full flex-col gap-3 bg-qf-bg p-3' : 'flex h-full flex-col gap-3 bg-qf-bg px-6 py-3'}>
      <div className="flex items-center gap-2">
        <Skeleton className={`h-11 w-[260px] rounded-2xl ${block}`} />
        <span className="flex-1" />
        <Skeleton className={`size-9 rounded-xl ${block}`} />
      </div>
      <div className="mx-auto flex min-h-0 w-full max-w-[980px] flex-1 flex-col gap-3">
        <Skeleton className={`h-1 w-full rounded-full ${block}`} />
        <div className="flex flex-1 flex-col gap-4 rounded-[22px] border border-qf-border p-6">
          <Skeleton className={`h-4 w-32 ${block}`} />
          <Skeleton className={`h-6 w-3/4 ${block}`} />
          <Skeleton className={`h-6 w-1/2 ${block}`} />
          <div className="mt-2 flex flex-col gap-3">
            {[0, 1, 2, 3].map((index) => <Skeleton key={index} className={`h-12 w-full rounded-2xl ${block}`} />)}
          </div>
        </div>
        <div className="flex items-center justify-end gap-2">
          <Skeleton className={`size-10 rounded-xl ${block}`} />
          <Skeleton className={`size-10 rounded-xl ${block}`} />
          <Skeleton className={`h-11 w-36 rounded-xl ${block}`} />
        </div>
      </div>
    </div>
  )
}
