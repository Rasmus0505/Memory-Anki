/**
 * 做题手感的声音词汇表：每个作答动作一个声音，全部走统一合成引擎（soundEngine）。
 *
 * 规则：
 * - 音高一律落在 D 大调五声音阶（pentatonicHz 的 degree），连续动作逐级抬升，听起来像在「弹一段旋律」。
 * - 层级：按压/打字 = micro，点选/连线/切题 = action，判定 = result，连击里程碑/彩蛋 = celebrate。
 * - 模式口味：预习更轻、补漏更脆（velocity 系数），真题标准。
 * - 答错只用温木低音，不刺耳、不惩罚。
 */
import { triggerHaptic } from '@/shared/feedback/haptics'
import {
  getReviewFeedbackEffectiveVolume,
  readReviewFeedbackSettings,
} from '@/shared/feedback/reviewFeedbackSettings'
import { SOUND_LAYERS, playLayeredSound, type MixSpec, type SoundPlayer, type SoundTier } from '@/shared/feedback/soundEngine'

export type QuizFeelFlavor = 'real' | 'preview' | 'remediation' | 'plain'

const FLAVOR_VELOCITY: Record<QuizFeelFlavor, number> = {
  preview: 0.8,
  plain: 0.9,
  real: 1,
  remediation: 1.08,
}

function volume(): number {
  if (typeof window === 'undefined') return 0
  const settings = readReviewFeedbackSettings()
  if (!settings.soundEnabled) return 0
  return getReviewFeedbackEffectiveVolume(settings)
}

function play(spec: MixSpec, tier: SoundTier, flavor: QuizFeelFlavor, recipe: (p: SoundPlayer, v: number) => void) {
  const level = volume()
  if (level <= 0) return
  const v = FLAVOR_VELOCITY[flavor]
  try {
    playLayeredSound(spec, tier, level, (p) => recipe(p, v))
  } catch {
    // 声音永远不能打断作答。
  }
}

const clampDeg = (deg: number) => Math.max(-6, Math.min(9, Math.round(deg)))

/** 手指按下：果冻轻压（干声）。 */
export function soundPress(flavor: QuizFeelFlavor) {
  triggerHaptic('tap')
  play(SOUND_LAYERS.touch('bubble'), 'micro', flavor, (p, v) => {
    p.fx.thump(0, 160, 0.22 * v)
    p.n(-4, 0, 0.3 * v, 0.05)
  })
}

/** 点选一项（多选勾选、连线选左侧、排序拾起）：step 越大音越高。 */
export function soundPick(flavor: QuizFeelFlavor, step = 0) {
  triggerHaptic('select')
  const deg = clampDeg(-2 + step)
  play({ layers: [{ timbre: 'bubble' }, { timbre: 'kalimba', vel: 0.55 }] }, 'action', flavor, (p, v) => {
    p.n(deg, 0, 0.42 * v, 0.12)
  })
}

/** 取消一项：同一个音往下滑一级，轻一点。 */
export function soundUnpick(flavor: QuizFeelFlavor, step = 0) {
  triggerHaptic('tap')
  const deg = clampDeg(-3 + step)
  play(SOUND_LAYERS.touch('bubble'), 'micro', flavor, (p, v) => {
    p.n(deg, 0, 0.36 * v, 0.07)
    p.n(deg - 1, 45, 0.26 * v, 0.07)
  })
}

/** 连上一组 / 放进一格 / 填入一个词卡：两音「咔哒」扣合。 */
export function soundSnap(flavor: QuizFeelFlavor, step = 0) {
  triggerHaptic('select')
  const deg = clampDeg(-1 + step)
  play({ layers: [{ timbre: 'kalimba' }, { timbre: 'glass', min: 2, vel: 0.35 }] }, 'action', flavor, (p, v) => {
    p.fx.tok(0, 0.32 * v, 1300)
    p.n(deg, 10, 0.45 * v, 0.14)
    p.n(deg + 2, 70, 0.38 * v, 0.18)
  })
}

/** 提交：向上一推。 */
export function soundSubmit(flavor: QuizFeelFlavor) {
  triggerHaptic('tap')
  play(SOUND_LAYERS.act('bubble'), 'action', flavor, (p, v) => {
    p.fx.whoosh(0, 140, 'up', 0.32 * v)
    p.fx.tok(20, 0.3 * v, 900)
  })
}

/** 判定为对：combo 越高，结尾音越高、越亮。 */
export function soundCorrect(flavor: QuizFeelFlavor, combo = 1) {
  triggerHaptic('success')
  const lift = Math.min(4, Math.max(0, combo - 1))
  play(SOUND_LAYERS.result, 'result', flavor, (p, v) => {
    p.n(0 + Math.floor(lift / 2), 0, 0.5 * v, 0.32)
    p.n(2 + lift, 70, 0.55 * v, 0.42)
    if (combo >= 3) p.n(4 + lift, 140, 0.4 * v, 0.5)
  })
}

/** 判定为错：温木两声往下落，安静、不惩罚。 */
export function soundWrong(flavor: QuizFeelFlavor) {
  play(SOUND_LAYERS.act('marimba'), 'action', flavor, (p, v) => {
    p.fx.thump(0, 120, 0.45 * v)
    p.n(-6, 10, 0.32 * v, 0.12)
    p.n(-8, 80, 0.26 * v, 0.16)
  })
}

/** 逐项揭晓（多选、连线、排序、连判按顺序亮）：对的叮一声逐级抬升，错/漏的轻敲。 */
export function soundVerdictTick(flavor: QuizFeelFlavor, index: number, ok: boolean) {
  if (ok) {
    play(SOUND_LAYERS.touch('glass'), 'micro', flavor, (p, v) => p.n(clampDeg(1 + index), 0, 0.55 * v, 0.16))
  } else {
    play(SOUND_LAYERS.touch('marimba'), 'micro', flavor, (p, v) => p.fx.tok(0, 0.42 * v, 520))
  }
}

/** 正确答案在答错后亮起：一声柔和的提示，告诉你「看这里」。 */
export function soundRevealCorrect(flavor: QuizFeelFlavor) {
  play(SOUND_LAYERS.act('glass'), 'action', flavor, (p, v) => {
    p.n(3, 0, 0.32 * v, 0.4)
    p.n(5, 90, 0.26 * v, 0.5)
  })
}

/** 切题：纸页翻动，方向分前后。 */
export function soundTurn(flavor: QuizFeelFlavor, dir: 'next' | 'prev') {
  triggerHaptic('tap')
  play(SOUND_LAYERS.touch('tick'), 'micro', flavor, (p, v) => {
    p.fx.paper(0, dir === 'next' ? 'fwd' : 'back', 0.55 * v)
    p.fx.whoosh(10, 120, dir === 'next' ? 'up' : 'down', 0.22 * v)
  })
}

/** 标记 / 取消标记。 */
export function soundMark(flavor: QuizFeelFlavor, on: boolean) {
  triggerHaptic(on ? 'select' : 'tap')
  play(SOUND_LAYERS.act('kalimba'), 'action', flavor, (p, v) => {
    if (on) {
      p.n(2, 0, 0.4 * v, 0.12)
      p.n(5, 60, 0.42 * v, 0.2)
    } else {
      p.n(3, 0, 0.3 * v, 0.1)
      p.n(0, 55, 0.26 * v, 0.14)
    }
  })
}

/** 删除本题：一声闷响。 */
export function soundDiscard(flavor: QuizFeelFlavor) {
  triggerHaptic('soft-fail')
  play(SOUND_LAYERS.act('marimba'), 'action', flavor, (p, v) => {
    p.fx.whoosh(0, 160, 'down', 0.3 * v)
    p.fx.thump(60, 110, 0.4 * v)
  })
}

let lastTypeAt = 0
/** 打字：极轻的按键声，节流 40ms，音高随机微抖避免机械感。 */
export function soundType(flavor: QuizFeelFlavor) {
  const now = Date.now()
  if (now - lastTypeAt < 40) return
  lastTypeAt = now
  play(SOUND_LAYERS.touch('tick'), 'micro', flavor, (p, v) => {
    p.fx.click(0, (0.28 + Math.random() * 0.12) * v)
  })
}

/** 简答要点命中：逐个点亮，一个比一个高。 */
export function soundKeywordHit(flavor: QuizFeelFlavor, index: number) {
  triggerHaptic('tap')
  play({ layers: [{ timbre: 'kalimba' }, { timbre: 'glass', min: 2, vel: 0.5 }] }, 'action', flavor, (p, v) => {
    p.n(clampDeg(index), 0, 0.46 * v, 0.22)
  })
}

/** 简答要点漏掉：轻轻一敲。 */
export function soundKeywordMiss(flavor: QuizFeelFlavor) {
  play(SOUND_LAYERS.touch('marimba'), 'micro', flavor, (p, v) => p.fx.tok(0, 0.3 * v, 480))
}

/** 简答自评：记住了 / 有点模糊 / 忘了。 */
export function soundSelfRate(flavor: QuizFeelFlavor, rating: 'remembered' | 'fuzzy' | 'forgot') {
  if (rating === 'remembered') {
    soundCorrect(flavor, 2)
    return
  }
  if (rating === 'fuzzy') {
    triggerHaptic('select')
    play(SOUND_LAYERS.act('kalimba'), 'action', flavor, (p, v) => {
      p.n(0, 0, 0.4 * v, 0.2)
      p.n(1, 80, 0.34 * v, 0.24)
    })
    return
  }
  soundWrong(flavor)
}

/** 限时速答最后 3 秒的心跳。 */
export function soundTimerTick(flavor: QuizFeelFlavor, secondsLeft: number) {
  play(SOUND_LAYERS.touch('tick'), 'micro', flavor, (p, v) => {
    p.fx.tok(0, (0.26 + (3 - secondsLeft) * 0.06) * v, 1500 + (3 - secondsLeft) * 180)
  })
}

/** 限时到点：不扣分，只是一声泄气的下滑。 */
export function soundTimeout(flavor: QuizFeelFlavor) {
  play(SOUND_LAYERS.touch('bubble'), 'micro', flavor, (p, v) => {
    p.fx.whoosh(0, 220, 'down', 0.3 * v)
  })
}

/** 连击里程碑（3 / 5 / 10 / 20…）：level 越高越华丽。 */
export function soundComboMilestone(flavor: QuizFeelFlavor, level: number) {
  triggerHaptic(level >= 3 ? 'celebrate' : 'milestone')
  play(SOUND_LAYERS.celebrate, 'celebrate', flavor, (p, v) => {
    const run = level >= 3 ? [-2, 0, 2, 3, 5, 7] : level >= 2 ? [0, 2, 3, 5] : [0, 2, 4]
    run.forEach((deg, i) => p.n(deg, i * 55, 0.48 * v, 0.4))
    if (level >= 2) p.fx.shimmer(run.length * 55, 0.26 * v)
  })
}

/** 随机彩蛋：金豆叮当落下。 */
export function soundEgg(flavor: QuizFeelFlavor, coins: number) {
  triggerHaptic('celebrate')
  play({ layers: [{ timbre: 'glass' }, { timbre: 'kalimba', vel: 0.6 }] }, 'celebrate', flavor, (p, v) => {
    const n = Math.max(3, Math.min(8, coins))
    for (let i = 0; i < n; i += 1) p.n(5 + ((i * 3) % 5), i * 65, (0.36 + Math.random() * 0.16) * v, 0.22)
    p.fx.shimmer(n * 65, 0.24 * v)
  })
}
