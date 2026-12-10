import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  GoalChip,
  TodayCardView,
  getEngineTodayApi,
  getEngineWeeklyApi,
  type EngineTodayCard,
  type EngineWeekly,
} from '@/modules/learning-engine/public'
import { Dialog, DialogContent, DialogTitle } from '@/shared/components/ui/dialog'
import { Sheet, SheetContent, SheetTitle } from '@/shared/components/ui/sheet'
import { toast } from '@/shared/feedback/toast'
import { cue } from '@/shared/fx'
import type { QuizFlowWorkspaceModel } from './useQuizFlowWorkspace'

const REACHED_KEY = 'memory_anki.engine.goal_reached_day.v1'
const WEEKLY_KEY = 'memory_anki.engine.weekly_seen.v1'

function readKey(key: string): string | null {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

function writeKey(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value)
  } catch {
    // 无痕模式：只在本次会话里生效
  }
}

function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

/**
 * 顶栏达标环 + 三个克制的时机（白皮书 4.2、4.3）：
 * 当天第一次达标弹「今日达标」卡（之后点圆环可再看）；每周第一次打开提示周报；刷题中的教练提醒（一轮最多一次）。
 */
export function QuizFlowGoal({ vm, phone = false }: { vm: QuizFlowWorkspaceModel; phone?: boolean }) {
  const goal = vm.snapshot.engineGoal
  const day = vm.session?.today ?? ''
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [card, setCard] = useState<EngineTodayCard | null>(null)
  const announced = useRef(false)

  const showCard = useCallback(() => {
    setCard(null)
    setOpen(true)
    getEngineTodayApi().then(setCard).catch(() => setOpen(false))
  }, [])

  useEffect(() => {
    if (!goal?.reached || !day || announced.current || goal.answers === 0) return
    announced.current = true
    if (readKey(REACHED_KEY) === day) return
    writeKey(REACHED_KEY, day)
    cue('round.complete', { quiet: prefersReducedMotion() })
    showCard()
  }, [day, goal, showCard])

  useWeeklyReminder(Boolean(vm.session), () => navigate('/profile/growth'))
  useCoachNote(vm)

  const body = (
    <TodayCardView
      card={card}
      onContinue={() => setOpen(false)}
      onFinish={() => {
        setOpen(false)
        navigate('/profile/growth')
      }}
    />
  )
  return (
    <>
      <GoalChip goal={goal} onOpen={showCard} />
      {phone ? (
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetContent side="bottom" className="qf-ink-scope rounded-t-3xl border-qf-border bg-qf-bg px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-5 text-qf-ink">
            <SheetTitle className="sr-only">今日达标</SheetTitle>
            {body}
          </SheetContent>
        </Sheet>
      ) : (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent aria-describedby={undefined} className="qf-ink-scope w-[min(26rem,92vw)] border-qf-border bg-qf-bg p-5 text-qf-ink">
            <DialogTitle className="sr-only">今日达标</DialogTitle>
            {body}
          </DialogContent>
        </Dialog>
      )}
    </>
  )
}

/** 每周第一次打开刷题流：一条可点开的周报提醒（本周 vs 上周，加一句教练点评）。 */
function useWeeklyReminder(ready: boolean, openReport: () => void) {
  const asked = useRef(false)
  useEffect(() => {
    if (!ready || asked.current) return
    asked.current = true
    getEngineWeeklyApi()
      .then((weekly) => {
        if (!weekly.last_answers || readKey(WEEKLY_KEY) === weekly.week) return
        writeKey(WEEKLY_KEY, weekly.week)
        toast.message('本周成长报告', {
          description: weeklyLine(weekly),
          duration: 12_000,
          action: { label: '查看', onClick: openReport },
        })
      })
      .catch(() => undefined)
  }, [openReport, ready])
}

function weeklyLine(w: EngineWeekly): string {
  const parts: string[] = []
  if (w.milestones) parts.push(`${w.milestones} 次记忆跨过新里程碑`)
  if (w.new_points) parts.push(`新学 ${w.new_points} 个点`)
  if (w.cured) parts.push(`治好 ${w.cured} 个老毛病`)
  if (w.accuracy != null && w.last_accuracy != null) {
    const diff = Math.round((w.accuracy - w.last_accuracy) * 100)
    parts.push(diff === 0 ? '正确率持平' : `正确率${diff > 0 ? '升' : '降'} ${Math.abs(diff)} 个百分点`)
  }
  const head = parts.slice(0, 3).join('，') || `上周答了 ${w.last_answers} 题`
  return w.notes[0] ? `${head}。${w.notes[0].text}` : `${head}。`
}

/** 教练提醒：服务器判定明显疲劳时给一条（一轮最多一次），这里只负责轻轻说出来。 */
function useCoachNote(vm: QuizFlowWorkspaceModel) {
  const note = vm.snapshot.coachNote
  const shown = useRef<typeof note>(null)
  useEffect(() => {
    if (!note || shown.current === note) return
    shown.current = note
    toast.info(note.text, { description: note.basis, duration: 10_000 })
  }, [note])
}
