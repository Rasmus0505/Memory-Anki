import { playWebAudioLayeredPops } from '@/shared/feedback/mindmap-audio/webAudioFeedback'
import type { LayeredPopOptions } from '@/shared/feedback/mindmap-audio/webAudioFeedback'
import { defineCue } from '../core/director'

declare module '../core/director' {
  interface FxCueMap {
    'audio.pops': LayeredPopOptions
  }
}

defineCue('audio.pops', {
  scene: 'review',
  play({ role, count, grade, step }, stage) {
    if (!stage.gate.sound) return
    playWebAudioLayeredPops({ role, count, grade, step, volume: stage.gate.volume })
  },
})
