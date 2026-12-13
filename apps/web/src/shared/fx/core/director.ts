import { triggerHaptic } from '@/shared/feedback/haptics'
import {
  playWebAudioFeedbackEvent,
  playWebAudioLandingChime,
  playWebAudioLayeredPops,
  type LayeredPopOptions,
} from '@/shared/feedback/mindmap-audio/webAudioFeedback'
import { chargeProgress, findAnchor, stampOn } from './domFlourish'
import { jellyOn } from './jelly'
import { openPlayback, type FxPlayback } from './owner'
import { resolveFxGate, type FxGate } from './policy'

export interface FxCueMap {
  'audio.pops': LayeredPopOptions
  'answer.correct': { paper: HTMLElement }
  'answer.wrong': { paper: HTMLElement }
  'round.complete': { quiet?: boolean }
}

export type FxCueName = keyof FxCueMap

export interface FxCueOptions {
  /** Owner identity; retiring it cancels every pending step of this cue. */
  owner?: string
}

type Recipes = {
  [Name in FxCueName]: (payload: FxCueMap[Name], gate: FxGate, playback: FxPlayback) => void
}

const recipes: Recipes = {
  'audio.pops'(options, gate) {
    if (gate.sound) playWebAudioLayeredPops({ ...options, volume: gate.volume })
  },
  'answer.correct'({ paper }, gate, playback) {
    if (gate.motion) {
      jellyOn(paper, 'pop')
      stampOn(paper, '✓ 答对', 'paper', playback)
      chargeProgress()
    }
    if (gate.sound) playWebAudioLandingChime({ combo: 3, volume: gate.volume })
  },
  'answer.wrong'({ paper }, gate) {
    if (gate.sound) playWebAudioLayeredPops({ role: 'deny', volume: gate.volume })
    if (gate.motion) jellyOn(paper, 'press')
  },
  'round.complete'({ quiet = false }, gate, playback) {
    const motion = gate.motion && !quiet
    playback.at(motion ? 280 : 0, () => {
      if (gate.haptic) triggerHaptic('celebrate')
      if (motion) {
        jellyOn(findAnchor('round-summary'), 'pop')
        playback.at(2300, () => stampOn(document.body, '本轮完成', 'screen', playback))
      }
      if (gate.sound) playWebAudioFeedbackEvent({ event: 'session_complete', volume: gate.volume })
    })
  },
}

export function cue<Name extends FxCueName>(name: Name, payload: FxCueMap[Name], options: FxCueOptions = {}): FxPlayback | null {
  const recipe = recipes[name]
  if (!recipe || typeof window === 'undefined') return null
  const gate = resolveFxGate(name === 'round.complete' ? 'completion' : 'review')
  if (!gate.motion && !gate.sound && !gate.haptic) return null
  const playback = openPlayback(options.owner)
  recipe(payload, gate, playback)
  // Recipes that only perform synchronous work should not leave an idle owner entry.
  playback.finish()
  return playback
}
