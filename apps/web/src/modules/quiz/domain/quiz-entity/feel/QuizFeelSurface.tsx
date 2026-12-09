import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { PalaceQuizQuestion, PalaceQuizQuestionDraft } from '@/shared/api/contracts'
import { recordQuizAnswer } from '../model/quizComboStore'
import type { QuizRuntimeState } from '../model/quizRuntime'
import { useQuizFeelConfig } from './QuizFeelContext'
import { celebrateToast, coinShower, floatText, flourish, sparks } from './quizFeelFx'
import { readQuizFeelSettings, useQuizFeelSettings } from './quizFeelSettings'
import { COMBO_MILESTONE_LINES, comboMilestoneLevel, rollQuizEgg } from './quizRewards'
import {
  soundComboMilestone,
  soundCorrect,
  soundEgg,
  soundPick,
  soundPress,
  soundRevealCorrect,
  soundSnap,
  soundSubmit,
  soundTimeout,
  soundTimerTick,
  soundType,
  soundUnpick,
  soundVerdictTick,
  soundWrong,
} from './quizFeelSound'

/**
 * 手感外壳：包住任何一道题的作答区，让「每一个动作都有回应」，而不用每个题型各写一遍。
 *
 * 题型组件只需要在 DOM 上声明状态：
 * - data-feel-item / data-quiz-option-index / .ma-jelly-chip：可点的选项（按下 = 果冻声）
 * - data-feel-picked="true"：当前被选中（点完后变成选中 = 上行音，取消 = 下行音）
 * - data-pair-tone：连线题已配对（新出现 = 扣合声）
 * - data-feel-move：排序的移动按钮
 * - data-quiz-submit / data-jelly-submit / data-feel-submit：提交按钮
 * - data-feel-verdict="ok|bad|miss|answer|idle"：判定后每一项的结果
 * 外壳负责：声音、震动、按压/揭晓动画、连击、彩蛋、限时速答、打字声。
 */

const ITEM_SELECTOR = '[data-feel-item], [data-quiz-option-index], .ma-jelly-chip'
const SUBMIT_SELECTOR = '[data-quiz-submit], [data-jelly-submit], [data-feel-submit]'
const OBJECTIVE_TYPES = new Set(['multiple_choice', 'true_false', 'matching', 'ordering', 'categorization', 'statement_set', 'cloze_choice'])
const FAST_MS = 8000

function nextFrame(run: () => void) {
  if (typeof window === 'undefined') return
  if (typeof window.requestAnimationFrame === 'function') window.requestAnimationFrame(() => run())
  else window.setTimeout(run, 16)
}

function questionKeyOf(question: PalaceQuizQuestion | PalaceQuizQuestionDraft) {
  return 'id' in question && typeof question.id === 'number' ? `q${question.id}` : `d:${question.stem.slice(0, 40)}`
}

export function QuizFeelSurface({
  question,
  state,
  subjective,
  comboScopeKey,
  getDurationMs,
  children,
}: {
  question: PalaceQuizQuestion | PalaceQuizQuestionDraft
  state: QuizRuntimeState | undefined
  /** 当前按主观题作答（简答，或选择题切到主观模式）：不显示倒计时。 */
  subjective: boolean
  comboScopeKey?: string | null
  getDurationMs?: (questionId: number) => number | null
  children: ReactNode
}) {
  const { flavor, result } = useQuizFeelConfig()
  const settings = useQuizFeelSettings()
  const rootRef = useRef<HTMLDivElement | null>(null)
  const questionKey = questionKeyOf(question)
  const resolved = state?.resolved === true
  const correct = state?.correct
  const questionId = 'id' in question && typeof question.id === 'number' ? question.id : null

  /* ------------------------------ 限时速答 ------------------------------ */
  const timedEligible =
    settings.timed && (flavor === 'real' || flavor === 'remediation') && !subjective && OBJECTIVE_TYPES.has(question.question_type)
  const [timerArmed, setTimerArmed] = useState<{ key: string; startedAt: number } | null>(null)
  const beatTimerRef = useRef(false)
  useEffect(() => {
    beatTimerRef.current = false
    if (timedEligible && !resolved) setTimerArmed({ key: questionKey, startedAt: Date.now() })
    else setTimerArmed(null)
    // 只在换题 / 开关切换时重新计时；作答后由 resolved 收起。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [questionKey, timedEligible])

  const verdictTimersRef = useRef<number[]>([])
  useEffect(() => {
    const timers = verdictTimersRef
    return () => {
      timers.current.forEach((id) => window.clearTimeout(id))
      timers.current = []
    }
  }, [])

  const scheduleVerdict = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      verdictTimersRef.current = verdictTimersRef.current.filter((t) => t !== id)
      fn()
    }, ms)
    verdictTimersRef.current.push(id)
  }, [])

  const playVerdict = useCallback(
    (root: HTMLElement, isCorrect: boolean | undefined, inTime: boolean) => {
      const marks = Array.from(root.querySelectorAll<HTMLElement>('[data-feel-verdict]')).filter(
        (el) => el.dataset.feelVerdict !== 'idle',
      )
      const graded = marks.filter((el) => el.dataset.feelVerdict === 'ok' || el.dataset.feelVerdict === 'bad')
      const hints = marks.filter((el) => el.dataset.feelVerdict === 'miss' || el.dataset.feelVerdict === 'answer')
      const stagger = graded.length > 1 ? 85 : 0
      graded.forEach((el, index) => {
        const ok = el.dataset.feelVerdict === 'ok'
        scheduleVerdict(() => {
          flourish(el, ok ? 'pop' : 'dent')
          if (graded.length > 1) soundVerdictTick(flavor, index, ok)
        }, index * stagger)
      })
      const afterItems = graded.length * stagger
      if (hints.length > 0) {
        scheduleVerdict(() => {
          hints.forEach((el) => flourish(el, 'breathe'))
          soundRevealCorrect(flavor)
        }, afterItems + 260)
      }

      if (isCorrect === undefined) return
      const anchor = graded.find((el) => el.dataset.feelVerdict === 'ok') ?? root.querySelector(SUBMIT_SELECTOR) ?? root
      const combo = recordQuizAnswer(comboScopeKey ?? `feel:${flavor}`, isCorrect).combo

      scheduleVerdict(() => {
        if (isCorrect) {
          if (result === 'all' || result === 'correct') soundCorrect(flavor, combo)
          sparks(anchor, 'ok', 8 + Math.min(16, combo * 2))
          floatText(anchor, inTime ? '快！+1' : combo >= 2 ? `连对 ${combo}` : '+1', inTime ? 'gold' : 'ok')
        } else if (result === 'all') {
          soundWrong(flavor)
        }
      }, afterItems)

      if (!isCorrect || !readQuizFeelSettings().rewards) return
      const level = comboMilestoneLevel(combo)
      if (level > 0) {
        scheduleVerdict(() => {
          soundComboMilestone(flavor, level)
          sparks(anchor, 'gold', 14 + level * 6)
          celebrateToast(level >= 3 ? '🔥' : level === 2 ? '✨' : '👏', `连对 ${combo}`, COMBO_MILESTONE_LINES[combo] ?? '')
        }, afterItems + 320)
        return
      }
      const fast = inTime || (questionId != null && (getDurationMs?.(questionId) ?? Infinity) < FAST_MS)
      const egg = rollQuizEgg({ fast })
      if (egg) {
        scheduleVerdict(() => {
          soundEgg(flavor, egg.coins)
          coinShower(anchor, egg.coins)
          if (egg.kind === 'jackpot') sparks(anchor, 'gold', 26)
          celebrateToast(egg.icon, egg.title, egg.sub)
        }, afterItems + 420)
      }
    },
    [comboScopeKey, flavor, getDurationMs, questionId, result, scheduleVerdict],
  )

  /* ----------------------------- 判定瞬间 ------------------------------ */
  const prevResolvedRef = useRef<{ key: string; resolved: boolean }>({ key: questionKey, resolved })
  useEffect(() => {
    const prev = prevResolvedRef.current
    prevResolvedRef.current = { key: questionKey, resolved }
    // 换题、或进来时就已经答过：不放任何东西。
    if (prev.key !== questionKey || prev.resolved || !resolved) return
    const root = rootRef.current
    if (!root) return
    const inTime = timerArmed?.key === questionKey && Date.now() - timerArmed.startedAt <= readQuizFeelSettings().timedSeconds * 1000
    beatTimerRef.current = inTime
    nextFrame(() => playVerdict(root, correct, inTime))
  }, [correct, playVerdict, questionKey, resolved, timerArmed])

  /* ---------------------- 按下 / 点选 / 提交 / 打字 ---------------------- */
  const handlePointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      const target = event.target instanceof Element ? event.target : null
      const item = target?.closest<HTMLElement>(`${ITEM_SELECTOR}, ${SUBMIT_SELECTOR}`)
      if (!item || (item as HTMLButtonElement).disabled || item.closest('[disabled]')) return
      if (item.matches(SUBMIT_SELECTOR)) return
      soundPress(flavor)
    },
    [flavor],
  )

  const handleClick = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      const root = rootRef.current
      const target = event.target instanceof Element ? event.target : null
      if (!root || !target) return
      const submit = target.closest<HTMLElement>(SUBMIT_SELECTOR)
      if (submit) {
        if (!(submit as HTMLButtonElement).disabled) soundSubmit(flavor)
        return
      }
      const move = target.closest<HTMLElement>('[data-feel-move]')
      if (move) {
        const row = move.closest<HTMLElement>(ITEM_SELECTOR)
        soundPick(flavor, Number(move.dataset.feelMove) || 0)
        nextFrame(() => flourish(row, 'squish'))
        return
      }
      const item = target.closest<HTMLElement>(ITEM_SELECTOR)
      if (!item || (item as HTMLButtonElement).disabled) return
      const pickedOf = (el: HTMLElement) => Boolean(el.closest('[data-feel-picked="true"]'))
      const wasPicked = pickedOf(item)
      const isDrop = item.hasAttribute('data-feel-drop')
      const tonesBefore = root.querySelectorAll('[data-pair-tone]').length
      nextFrame(() => {
        // 已经判定（单选点一下就出结果）：交给揭晓流程，不再放点选音。
        if (root.querySelector('[data-feel-verdict]')) return
        const tonesAfter = root.querySelectorAll('[data-pair-tone]').length
        const pickedCount = root.querySelectorAll('[data-feel-picked="true"]').length
        if (tonesAfter > tonesBefore || isDrop) {
          soundSnap(flavor, isDrop ? pickedCount + 1 : tonesAfter)
          flourish(item, 'squish')
          sparks(item, 'pick', 6)
          return
        }
        const isPicked = item.isConnected && pickedOf(item)
        if (isPicked && !wasPicked) {
          soundPick(flavor, pickedCount)
          flourish(item, 'squish')
        } else if (!isPicked && wasPicked) {
          soundUnpick(flavor, pickedCount + 1)
        } else if (tonesAfter < tonesBefore) {
          soundUnpick(flavor, tonesAfter)
        }
      })
    },
    [flavor],
  )

  const handleInput = useCallback(
    (event: React.FormEvent<HTMLDivElement>) => {
      const target = event.target
      if (target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement) soundType(flavor)
    },
    [flavor],
  )

  return (
    <div
      ref={rootRef}
      data-quiz-feel={flavor}
      onPointerDownCapture={handlePointerDown}
      onClickCapture={handleClick}
      onInputCapture={handleInput}
    >
      {timerArmed && timerArmed.key === questionKey ? (
        <QuizFeelTimer
          key={questionKey}
          startedAt={timerArmed.startedAt}
          seconds={settings.timedSeconds}
          flavor={flavor}
          // 交卷那一刻计时条停住（不再消失）：原来答完整行收掉，下面的题目和选项一起往上跳。
          stopped={resolved}
        />
      ) : null}
      {children}
    </div>
  )
}

function QuizFeelTimer({ startedAt, seconds, flavor, stopped = false }: { startedAt: number; seconds: number; flavor: ReturnType<typeof useQuizFeelConfig>['flavor']; stopped?: boolean }) {
  const barRef = useRef<HTMLElement | null>(null)
  const [left, setLeft] = useState(seconds)
  const [used, setUsed] = useState<number | null>(null)
  useEffect(() => {
    if (stopped) {
      // 停表：进度条停在交卷那一刻（不再走），标签换成用时。
      setUsed(Math.max(1, Math.round((Date.now() - startedAt) / 1000)))
      return
    }
    setUsed(null)
    let raf = 0
    let lastWhole = seconds
    const total = seconds * 1000
    const tick = () => {
      const elapsed = Date.now() - startedAt
      const remain = Math.max(0, total - elapsed)
      if (barRef.current) barRef.current.style.transform = `scaleX(${remain / total})`
      const whole = Math.ceil(remain / 1000)
      if (whole !== lastWhole) {
        lastWhole = whole
        setLeft(whole)
        if (whole > 0 && whole <= 3) soundTimerTick(flavor, whole)
        if (whole === 0) soundTimeout(flavor)
      }
      if (remain > 0) raf = window.requestAnimationFrame(tick)
    }
    raf = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(raf)
  }, [flavor, seconds, startedAt, stopped])
  const label = stopped
    ? used == null ? '' : used > seconds ? `用时 ${used}s` : `${used}s 内答完`
    : left > 0 ? `${left}s` : '超时不扣分，慢慢想'
  return (
    <div
      data-feel-timer=""
      data-stopped={stopped ? 'true' : undefined}
      data-urgent={!stopped && left > 0 && left <= 3 ? 'true' : 'false'}
      data-done={left === 0 ? 'true' : 'false'}
      role="timer"
      aria-label={stopped ? `用时 ${used ?? ''} 秒` : `限时速答，还剩 ${left} 秒`}
    >
      <i ref={barRef} />
      <span data-feel-timer-label="">{label}</span>
    </div>
  )
}
